#!/usr/bin/env node
// Checks a character .glb against docs/CHARACTER_PIPELINE_CONTRACT.md using the game's own loader.
//
//   node tools/character_contract/check_character_glb.mjs <file.glb> [more.glb ...] [--role foe|hero] [--json]
//
// Exit code 1 when any file has an error. Warnings do not fail. Nothing is written.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const { parseGLB, GLTFInstance, CLIP_FALLBACK_ALIASES, WEAPON_MESH_MODES, WEAPON_DISARM_MODES } = await import(pathToFileURL(path.join(ROOT, 'public/js/engine/gltf_loader.js')).href);
const { MAX_SKIN_JOINTS } = await import(pathToFileURL(path.join(ROOT, 'public/js/engine/pbr_shaders.js')).href);

export const SHARED_CLIPS_PATH = path.join(ROOT, 'public/assets/models/characters/forge_shared_clips.glb');

const SIDES = ['l', 'r'];
const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];

/** Bones the engine looks up by name (retargeter, sockets, hurtbox, stab targets). Missing one is an error. */
export const CORE_BONES = Object.freeze([
  'root', 'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head',
  ...SIDES.flatMap((s) => [`clavicle_${s}`, `upperarm_${s}`, `lowerarm_${s}`, `hand_${s}`, `thigh_${s}`, `calf_${s}`, `foot_${s}`]),
]);
/** The rest of the 59: fingers, toes, twist helpers. Missing one is a warning (the clips for it are skipped). */
export const SECONDARY_BONES = Object.freeze([
  ...SIDES.flatMap((s) => [
    ...FINGERS.flatMap((f) => [1, 2, 3].map((i) => `${f}_0${i}_${s}`)),
    `lowerarm_twist_01_${s}`, `upperarm_twist_01_${s}`, `ball_${s}`, `thigh_twist_01_${s}`,
  ]),
]);
export const ALL_BONES = Object.freeze([...CORE_BONES, ...SECONDARY_BONES]);

/** Socket node -> the bone it must be parented to. */
export const SOCKETS = Object.freeze({
  WeaponMountR: 'hand_r',
  OffhandMountL: 'hand_l',
  ShieldMountL: 'lowerarm_l',
  HeadMount: 'head',
  ChestMount: 'spine_03',
});

/** Clips every fighter needs, by the name the game asks for first. */
export const REQUIRED_CLIPS = Object.freeze({
  common: [
    'Idle_Combat',
    'Slash_L2R', 'Slash_R2L', 'Slash_U2D', 'Slash_D2U', 'Slash_UL2DR', 'Slash_UR2DL', 'Slash_DL2UR', 'Slash_DR2UL',
    'Block_Impact', 'Hit_React', 'Death_Collapse', 'Intro_Taunt',
  ],
  foe: ['Dizzy_Stun_Open', 'Stepback_Retreat', 'Block_Idle', 'Combo_Finish_Heavy'],
  hero: [
    'Idle_Exploration', 'Walk_Exploration', 'Idle_Store_Portrait', 'Block_Idle', 'Dodge_Left', 'Dodge_Right',
    'Parry_Deflect', 'Shield_Break_Stagger', 'Stab_Thrust', 'Combo_Finish_Heavy', 'Super_Activation', 'Magic_Cast_Rune',
  ],
});

/** The same-family stand-ins main.js playBestClip reaches for before it asks the loader (and so the shared library). */
export function familyFallbacks(name) {
  if (name.includes('Death')) return ['Death_Collapse'];
  if (name.includes('Taunt')) return ['Intro_Taunt', 'Idle_Combat'];
  if (name.includes('Dizzy') || name.includes('Stagger')) return ['Dizzy_Stun_Open', 'Hit_React', 'Idle_Combat'];
  if (name.includes('Hit_React')) return ['Hit_React', 'Idle_Combat'];
  if (name.includes('Block')) return ['Block_Idle', 'Idle_Combat'];
  if (name.includes('Slash') || name.includes('Heavy') || name.includes('Combo')) return ['Slash_L2R', 'Slash_U2D', 'Idle_Combat'];
  return ['Idle_Combat'];
}

/** The four arm twist bones a `skinFixups` rig weights and the engine drives (contract section 4, layout B). */
export const DRIVEN_TWIST_BONES = Object.freeze(SIDES.flatMap((s) => [`upperarm_twist_01_${s}`, `lowerarm_twist_01_${s}`]));
export const TWIST_ZERO_EPS = 1e-5;
/** A driven twist bone must carry at least this much weight somewhere, or the declaration describes a different skin. */
export const TWIST_MIN_DRIVEN_WEIGHT = 0.05;

/**
 * Twist-bone skin weights checked against the rig's declaration (contract section 4).
 *   no skinFixups (layout A): every `*twist*` joint carries zero weight (<= 1e-5).
 *   skinFixups (layout B):    the declaration uses only implemented values, all four arm twist bones are joints of the
 *                             skin and at least one carries real weight (>= TWIST_MIN_DRIVEN_WEIGHT; one that carries
 *                             none is a warning), and no other twist joint (thigh_twist_*) is weighted, because the
 *                             engine drives only the arm bones.
 * @returns {{declared:boolean, maxTwistWeight:number, perBone:Object<string,number>, errors:string[], warnings:string[], ok:boolean}}
 */
export function auditTwistWeights(parsed) {
  const skin = parsed.skins[0] || { joints: [] };
  const perBone = {};
  const slotName = skin.joints.map((j) => parsed.nodes[j]?.name || '');
  slotName.forEach((n) => { if (/twist/i.test(n)) perBone[n] = 0; });
  for (const m of parsed.meshes) for (const p of m.primitives) {
    if (!p.joints || !p.weights) continue;
    for (let i = 0; i < p.joints.length; i++) {
      const n = slotName[p.joints[i]];
      if (n in perBone && p.weights[i] > perBone[n]) perBone[n] = p.weights[i];
    }
  }
  const fix = parsed.skinFixups || null;
  const maxTwistWeight = Math.max(0, ...Object.values(perBone));
  const errors = [], warnings = [];
  if (!fix) {
    if (maxTwistWeight > TWIST_ZERO_EPS) errors.push(`twist bones are weighted (max ${maxTwistWeight.toFixed(4)}) but asset.extras.skinFixups is not declared`);
  } else {
    if (fix.upperarm_twist !== 'counter') errors.push(`skinFixups.upperarm_twist is "${fix.upperarm_twist}", expected "counter"`);
    if (fix.lowerarm_twist !== 'with_wrist') errors.push(`skinFixups.lowerarm_twist is "${fix.lowerarm_twist}", expected "with_wrist"`);
    if (fix.blend && fix.blend !== 'linear') errors.push(`skinFixups.blend is "${fix.blend}", expected "linear"`);
    for (const k of ['upperarm_twist_frac', 'lowerarm_twist_frac']) {
      if (fix[k] != null && !(Number.isFinite(fix[k]) && fix[k] > 0 && fix[k] <= 1)) errors.push(`skinFixups.${k} is ${fix[k]}, expected a number in (0, 1]`);
    }
    const driven = DRIVEN_TWIST_BONES.filter((b) => (perBone[b] ?? 0) >= TWIST_MIN_DRIVEN_WEIGHT);
    if (driven.length === 0) errors.push(`skinFixups is declared but no arm twist bone carries skin weight (max ${maxTwistWeight.toFixed(4)}): the declaration does not describe this skin`);
    for (const b of DRIVEN_TWIST_BONES) {
      if (!(b in perBone)) errors.push(`skinFixups is declared but "${b}" is not a joint of the skin`);
      else if (!driven.includes(b)) warnings.push(`skinFixups is declared but "${b}" carries little or no skin weight (max ${perBone[b].toFixed(4)})`);
    }
    for (const [b, w] of Object.entries(perBone)) {
      if (!DRIVEN_TWIST_BONES.includes(b) && w > TWIST_ZERO_EPS) errors.push(`"${b}" is weighted (max ${w.toFixed(4)}) but the engine only drives the arm twist bones`);
    }
  }
  return { declared: Boolean(fix), maxTwistWeight, perBone, errors, warnings, ok: errors.length === 0 };
}

let _shared = null;
export function loadSharedClips() {
  if (_shared === null) _shared = fs.existsSync(SHARED_CLIPS_PATH) ? parseGLB(fs.readFileSync(SHARED_CLIPS_PATH)) : false;
  return _shared || null;
}

/**
 * @returns {{ok:boolean, errors:string[], warnings:string[], info:object, clips:Object<string,{resolved:string|null,source:'native'|'shared'|'substituted'|'missing'}>}}
 */
export function checkCharacter(parsed, { role = 'foe', sharedParsed = loadSharedClips() } = {}) {
  const errors = [], warnings = [];
  const nodes = parsed.nodes, byName = new Map(nodes.map((n) => [n.name, n]));

  // --- skeleton
  if (parsed.skins.length !== 1) errors.push(`expected exactly 1 skin, found ${parsed.skins.length}`);
  const skin = parsed.skins[0] || { joints: [] };
  const jointNames = skin.joints.map((j) => nodes[j]?.name);
  if (jointNames.length > MAX_SKIN_JOINTS) errors.push(`${jointNames.length} joints; the skinning shader holds ${MAX_SKIN_JOINTS}`);
  for (const b of CORE_BONES) if (!jointNames.includes(b)) errors.push(`missing bone "${b}" in the skin`);
  for (const b of SECONDARY_BONES) if (!jointNames.includes(b)) warnings.push(`missing bone "${b}" (clips keyed to it are ignored)`);
  for (const [child, parent] of [['pelvis', 'root'], ['spine_01', 'pelvis'], ['spine_02', 'spine_01'], ['spine_03', 'spine_02'],
    ...SIDES.flatMap((s) => [[`upperarm_${s}`, `clavicle_${s}`], [`lowerarm_${s}`, `upperarm_${s}`], [`hand_${s}`, `lowerarm_${s}`],
      [`calf_${s}`, `thigh_${s}`], [`foot_${s}`, `calf_${s}`], [`upperarm_twist_01_${s}`, `upperarm_${s}`], [`lowerarm_twist_01_${s}`, `lowerarm_${s}`]])]) {
    const c = byName.get(child);
    if (c && nodes[c.parent]?.name !== parent) errors.push(`"${child}" must be a child of "${parent}" (is under "${nodes[c.parent]?.name ?? 'nothing'}")`);
  }
  for (const n of nodes) {
    const sc = n.scale;
    if (Math.abs(sc[0] - 1) > 1e-3 || Math.abs(sc[1] - 1) > 1e-3 || Math.abs(sc[2] - 1) > 1e-3) warnings.push(`node "${n.name}" has scale ${Array.from(sc).map((v) => +v.toFixed(3))}; bake size into the mesh`);
  }

  // --- mesh
  let verts = 0, skinnedPrims = 0, prims = 0;
  for (const m of parsed.meshes) for (const p of m.primitives) {
    prims++; verts += p.vertexCount;
    if (p.joints && p.weights) skinnedPrims++;
  }
  if (prims === 0) errors.push('no mesh');
  if (skinnedPrims !== prims) errors.push(`${prims - skinnedPrims} of ${prims} primitives have no JOINTS_0 / WEIGHTS_0`);
  const height = parsed.boundsMax[1] - parsed.boundsMin[1];
  if (Math.abs(parsed.boundsMin[1]) > 0.05) errors.push(`feet are at y = ${parsed.boundsMin[1].toFixed(3)} m; the bind pose must stand on y = 0`);
  if (height < 0.8 || height > 6.5) warnings.push(`bind-pose height ${height.toFixed(2)} m is outside 0.8 - 6.5 m (units are metres)`);
  const cx = (parsed.boundsMin[0] + parsed.boundsMax[0]) / 2, cz = (parsed.boundsMin[2] + parsed.boundsMax[2]) / 2;
  if (Math.hypot(cx, cz) > 0.25) warnings.push(`mesh is centred ${Math.hypot(cx, cz).toFixed(2)} m off the origin in XZ`);
  const lh = byName.get('hand_l'), rh = byName.get('hand_r');
  if (lh && rh && parsed.restWorldMatrices) {
    const lx = parsed.restWorldMatrices[lh.index][12], rx = parsed.restWorldMatrices[rh.index][12];
    if (!(lx > rx)) errors.push(`hand_l is at x = ${lx.toFixed(2)}, hand_r at x = ${rx.toFixed(2)}: the character must face +Z (its left hand on +X)`);
  }

  // --- sockets
  const inst = new GLTFInstance(parsed);
  if (sharedParsed) inst.bindSharedAnimations(sharedParsed);
  for (const [sock, parent] of Object.entries(SOCKETS)) {
    const n = byName.get(sock);
    if (!n) { warnings.push(`no "${sock}" node; attachments fall back to "${nodes[inst.resolveBoneNode(sock, 0)]?.name}" with no grip offset`); continue; }
    if (nodes[n.parent]?.name !== parent) errors.push(`"${sock}" must be a child of "${parent}" (is under "${nodes[n.parent]?.name ?? 'nothing'}")`);
    if (skin.joints.includes(n.index)) warnings.push(`"${sock}" is in the skin's joint list; sockets are plain nodes`);
  }

  // --- twist bones
  const diag = inst.getBoneSkinningDiagnostics({ sockets: {} });
  const fix = parsed.skinFixups;
  if (diag.maxTwistSkinWeight > 1e-5 && !fix) errors.push(`skin is weighted to twist bones (max ${diag.maxTwistSkinWeight.toFixed(3)}) but asset.extras.skinFixups is absent, so nothing drives them`);
  if (fix) { const tw = auditTwistWeights(parsed); errors.push(...tw.errors); warnings.push(...tw.warnings); }
  if (!diag.socketBindValid) errors.push('a socket resolves to a degenerate transform');

  // --- weapon declaration (asset.extras.weapons, section 5.3)
  const wraw = parsed.weaponDeclRaw, wd = parsed.weaponDecl;
  if (wraw != null && !wd) errors.push('asset.extras.weapons is present but has no usable segment (slot weapon|offhand, bone, base, tip in metres)');
  if (wraw != null && wd) {
    if (wraw.mesh != null && !WEAPON_MESH_MODES.includes(wraw.mesh)) errors.push(`asset.extras.weapons.mesh is "${wraw.mesh}", expected one of ${WEAPON_MESH_MODES.join(', ')}`);
    if (wraw.disarm != null && !WEAPON_DISARM_MODES.includes(wraw.disarm)) errors.push(`asset.extras.weapons.disarm is "${wraw.disarm}", expected one of ${WEAPON_DISARM_MODES.join(', ')}`);
    if ((wraw.segments || []).length !== wd.segments.length) errors.push(`asset.extras.weapons: ${(wraw.segments || []).length - wd.segments.length} segment(s) unusable (unknown bone, bad slot or zero length)`);
    for (const sg of wd.segments) {
      if (sg.length < 0.1 || sg.length > 4.0) errors.push(`weapon segment ${sg.slot} is ${sg.length.toFixed(2)} m long; expected 0.1 - 4 m`);
      if (Math.hypot(...sg.base) > 0.6) warnings.push(`weapon segment ${sg.slot} starts ${Math.hypot(...sg.base).toFixed(2)} m from ${sg.bone}; the grip should be in the hand`);
    }
    if (!wd.segments.some((sg) => sg.slot === 'weapon')) warnings.push('asset.extras.weapons declares no main-hand ("weapon") segment');
  }
  if (wraw == null && parsed.skinFixups) warnings.push('no asset.extras.weapons: trails and the weapon item follow WeaponMountR +Y, not the weapon the clips were animated with');

  // --- materials
  if (parsed.materials.length === 0) errors.push('no material');
  parsed.materials.forEach((m) => {
    if (m.baseColorTex == null) warnings.push(`material "${m.name}" has no base colour texture`);
    if (m.normalTex == null) warnings.push(`material "${m.name}" has no normal map`);
  });
  for (const img of parsed.images) if (!img.bytes && !img.uri) errors.push('an image has neither embedded bytes nor a uri');

  // --- clips
  // What the game does with a clip request (main.js playBestClip, renderer spawnInstance, loader _resolveAnimationClip):
  //   1. an embedded clip with the requested name plays;
  //   2. otherwise an embedded clip of the same family stands in (a wrong-direction slash, an idle);
  //   3. otherwise the loader's alias chain, then the first embedded clip.
  // The shared library is bound at spawn only to a model that embeds no clip at all, and there step 2 starts
  // substituting as soon as two clips have been fetched from it. So every required clip has to be embedded.
  const clips = {};
  const embedded = new Set(parsed.animations.map((a) => a.name));
  const wanted = [...REQUIRED_CLIPS.common, ...(REQUIRED_CLIPS[role] || [])];
  const fromShared = [];
  for (const name of wanted) {
    let resolved = null, source = 'missing';
    if (embedded.has(name)) { resolved = name; source = 'native'; }
    else if (embedded.size === 0) {
      const clip = sharedParsed ? inst._resolveAnimationClip(name) : null;
      if (clip) { resolved = clip.name; source = 'shared'; fromShared.push(name); }
    } else {
      const sub = (embedded.size > 1 ? familyFallbacks(name).find((fb) => embedded.has(fb)) : null)
        || [name, ...(CLIP_FALLBACK_ALIASES[name] || [])].find((c) => embedded.has(c)) || parsed.animations[0].name;
      resolved = sub; source = 'substituted';
    }
    clips[name] = { resolved, source };
    const clip = source === 'native' ? parsed.animations.find((a) => a.name === name) : null;
    if (source === 'missing') errors.push(`no clip for "${name}"`);
    else if (source === 'substituted') errors.push(`"${name}" is not embedded; the game plays the embedded "${resolved}" in its place`);
    else if (clip && clip.duration < 0.1) errors.push(`clip "${name}" is ${clip.duration.toFixed(3)} s long`);
  }
  if (fromShared.length) errors.push(`no clip is embedded; ${fromShared.length} required clips would come from the shared library, where the second and later requests of a family are answered with the first one fetched (for example every slash direction plays the first slash). Embed the clips`);
  for (const a of parsed.animations) {
    for (const ch of a.channels) {
      if (ch.path === 'scale') { warnings.push(`clip "${a.name}" keys scale on "${ch.targetNodeName}"`); break; }
    }
    const tr = a.channels.filter((ch) => ch.path === 'translation' && ch.targetNodeName !== 'pelvis').map((ch) => ch.targetNodeName);
    if (tr.length) warnings.push(`clip "${a.name}" keys translation on ${[...new Set(tr)].join(', ')}; only pelvis translation is expected (the game moves the actor itself)`);
    if (a.samplers.some((sm) => sm.interpolation === 'CUBICSPLINE')) warnings.push(`clip "${a.name}" uses CUBICSPLINE samplers; export LINEAR`);
  }

  const info = {
    joints: jointNames.length, vertices: verts, heightM: +height.toFixed(3), materials: parsed.materials.map((m) => m.name),
    nativeClips: parsed.animations.map((a) => a.name), skinFixups: fix || null, maxTwistSkinWeight: +diag.maxTwistSkinWeight.toFixed(4),
    sockets: diag.sockets,
    weapons: parsed.weaponDecl ? { mesh: parsed.weaponDecl.mesh, disarm: parsed.weaponDecl.disarm, segments: parsed.weaponDecl.segments.map((sg) => ({ slot: sg.slot, bone: sg.bone, lengthM: +sg.length.toFixed(3), kind: sg.kind })) } : null,
  };
  return { ok: errors.length === 0, errors, warnings, info, clips };
}

export function checkCharacterFile(file, opts = {}) {
  return checkCharacter(parseGLB(fs.readFileSync(file)), opts);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');
  const ri = args.indexOf('--role');
  const role = ri >= 0 ? args[ri + 1] : 'foe';
  const files = args.filter((a, i) => !a.startsWith('--') && !(ri >= 0 && i === ri + 1));
  if (!files.length) { console.error('usage: check_character_glb.mjs <file.glb> [...] [--role foe|hero] [--json]'); process.exit(2); }
  let bad = 0;
  const all = {};
  for (const f of files) {
    let res;
    try { res = checkCharacterFile(f, { role }); } catch (e) { res = { ok: false, errors: [`cannot parse: ${e.message}`], warnings: [], info: {}, clips: {} }; }
    all[f] = res;
    if (!res.ok) bad++;
    if (asJson) continue;
    const native = Object.entries(res.clips).filter(([, c]) => c.source === 'native').length;
    const shared = Object.entries(res.clips).filter(([, c]) => c.source !== 'native');
    console.log(`${res.ok ? 'PASS' : 'FAIL'}  ${f}`);
    if (res.info.joints != null) console.log(`      ${res.info.joints} joints, ${res.info.vertices} vertices, ${res.info.heightM} m tall, twist bones ${res.info.skinFixups ? 'weighted and driven' : 'unweighted'}, ${res.info.nativeClips.length} embedded clips`);
    if (Object.keys(res.clips).length) console.log(`      required clips: ${native} embedded, ${shared.length} not embedded${shared.length ? ` (${shared.map(([k]) => k).join(', ')})` : ''}`);
    for (const e of res.errors) console.log(`      error: ${e}`);
    for (const w of res.warnings) console.log(`      warning: ${w}`);
  }
  if (asJson) console.log(JSON.stringify(all, null, 1));
  process.exit(bad ? 1 : 0);
}
