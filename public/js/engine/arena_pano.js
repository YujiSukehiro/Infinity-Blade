// Projected-panorama arenas.
//
// An arena under assets/arenas/<id>/ (built by tools/ebbsworn/gen_arena.py, copied by tools/ebbsworn_arenas/sync_arenas.py)
// is one panorama re-projected from its capture point onto real depth geometry:
//   env.json   capture point, forward window matrix, layer file names, mesh.bin layout, safe camera volume, duel
//              placement, key/fill/rim/point lights, fog
//   mesh.bin   f32 positions and u32 indices for the base mesh (opaque range + matte-edge range), the occluders
//              (ropes, masts...) and the far shell
//   *_cube*.webp  3x2 cube atlases (px nx py / ny pz nz): the front layer and the in-painted "behind" layer
//   *_hi*.webp    high-resolution gnomonic window of the forward view for both layers
//   ibl.jpg       small equirect for image-based lighting of the characters
// index.json also carries, per arena, floor slots for the world props (props.slots, see assignPanoPropSlots).
// Texturing is purely projective: the vertex shader emits (position - capturePoint) and a 3x3-projected window
// coordinate, the fragment shader does one cube lookup and one divide. Alpha is stored offset so RGB survives
// pre-multiplying decoders: front A = 0.25 + 0.75 * solid, behind A = 1 - 0.75 * occluder.
//
// The game keeps its own duel space (hero and foe on the node's combat anchors, over-the-shoulder camera). The arena
// is placed around that space with a rigid yaw + translation, the camera is clamped to the arena's safe volume, and
// the character lights, fog and image-based lighting come from env.json instead of the zone palette.
// public/assets/arenas/index.json maps climb nodes to arena ids; a node with no entry keeps its old GLB arena.
import * as THREE from "../../vendor/three/build/three.module.js";

export const PANO_ARENA_ROOT = "assets/arenas";
export const PANO_ARENA_INDEX_URL = `${PANO_ARENA_ROOT}/index.json`;
export const PANO_LAYOUTS = Object.freeze(["shoulder", "duel"]);
// Where the game's neutral duel camera sits relative to the hero (camera_rails.js NEUTRAL_STANDOFF): metres to the
// hero's right and behind. Used only to decide where in the arena the duel stands.
export const SHOULDER_CAMERA_RIGHT_M = 0.66;
export const SHOULDER_CAMERA_BACK_M = 0.26;
const SAFE_MARGIN_M = 0.25;
const D2R = Math.PI / 180;

// ---- shaders (ported from build/ebbsworn_arenas/viewer.js PANO_VS / PANO_FS) -------------------------------------------
export const PANO_VS = /* glsl */ `
  varying vec3 vDir; varying vec3 vWin;
  uniform vec3 uPanoPos; uniform mat3 uWinMat;
  void main() {
    vDir = position - uPanoPos;          // cube lookup direction in the arena's own frame: linear in position
    vWin = uWinMat * vDir;               // forward-window homogeneous coordinate: also linear, one divide per pixel
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
// One fragment shader, four variants (MODE):
//   0 base, fully opaque triangles : colour = front layer
//   1 base, matte-edge triangles   : colour = front layer, or the "behind" layer under an occluder; alpha = far matte
//   2 occluders                    : colour = front layer; alpha = occluder matte (stored in the behind layer's alpha)
//   3 far shell                    : colour = behind layer
// The plates are finished pictures, not lit surfaces. The viewer's display grade (highlight shoulder, contrast, teal
// shadows) is applied here, and with INV_AGX the result is run backwards through the game's AgX output transform, so
// after the composer's OutputPass the plate shows as graded while characters keep the normal AgX response.
export const PANO_FS = /* glsl */ `
  precision highp float;
  varying vec3 vDir; varying vec3 vWin;
  uniform samplerCube tCube, tCubeB;
  uniform sampler2D tHi, tHiB;
  uniform float uTime, uHdrK, uGlow, uExposure, uToneExposure, uPlateGain;
  uniform mat3 uAgxA, uAgxB, uAgxC;
  vec3 agxF(vec3 x) { vec3 x2 = x * x; vec3 x4 = x2 * x2;
    return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232; }
  vec3 agxDF(vec3 x) { vec3 x2 = x * x; vec3 x4 = x2 * x2;
    return 93.0 * x4 * x - 200.7 * x4 + 127.84 * x2 * x - 20.604 * x2 + 0.8596 * x + 0.1191; }
  vec3 invAgx(vec3 d) {                  // display-linear colour -> the scene-linear colour AgX maps onto it
    vec3 y = uAgxB * pow(max(uAgxA * d, vec3(0.0)), vec3(1.0 / 2.2));
    y = clamp(y, vec3(-0.00232), vec3(0.99858));
    vec3 x = clamp(0.22 + 0.62 * y, 0.0, 1.0);
    for (int i = 0; i < 3; i++) x = clamp(x - (agxF(x) - y) / max(agxDF(x), vec3(0.05)), 0.0, 1.0);
    return clamp(uAgxC * exp2(x * 16.499999 - 12.47393) / uToneExposure, 0.0, 24.0);   // out-of-gamut plate colours must not go negative
  }
  void main() {
    vec2 w = vWin.xy / max(vWin.z, 1e-4) * 0.5 + 0.5;
    vec2 e = smoothstep(vec2(0.0), vec2(0.03, 0.045), w) * smoothstep(vec2(1.0), vec2(0.97, 0.955), w);
    float inWin = e.x * e.y * step(1e-3, vWin.z);
  #if MODE != 3
    vec4 f = textureCube(tCube, vDir);
    if (inWin > 0.0) f = mix(f, texture2D(tHi, w), inWin);
    f.a = clamp((f.a - 0.25) / 0.75, 0.0, 1.0);
  #endif
  #if MODE != 0
    vec4 b = textureCube(tCubeB, vDir);
    if (inWin > 0.0) b = mix(b, texture2D(tHiB, w), inWin);
    b.a = clamp((1.0 - b.a) / 0.75, 0.0, 1.0);
  #endif
  #if MODE == 0
    vec4 c = vec4(f.rgb, 1.0);
  #elif MODE == 1
    vec4 c = vec4(mix(f.rgb, b.rgb, b.a), f.a);
    if (c.a < 0.02) discard;
  #elif MODE == 2
    vec4 c = vec4(f.rgb, b.a);
    if (c.a < 0.06) discard;
  #else
    vec4 c = vec4(b.rgb, 1.0);
  #endif
    vec3 col = c.rgb;
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    // lamps / the Light: gentle flicker
    float warm = clamp((col.r - max(col.g * 0.92, col.b) * 1.25) * 3.5, 0.0, 1.0) * smoothstep(0.35, 0.8, col.r);
    float fl = 0.90 + 0.10 * sin(uTime * 9.0 + vDir.x * 3.0) * sin(uTime * 6.1 + vDir.y * 5.0);
    float glow = mix(1.0, fl * (1.0 + uGlow), warm);
  #if INV_AGX == 1
    col *= 1.0 + uHdrK * luma * luma;                                // the viewer's display grade...
    col = 1.0 - exp(-col * uExposure);
    float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(col, col * col * (3.0 - 2.0 * col), 0.32);
    col *= mix(vec3(0.93, 1.0, 1.04), vec3(1.0), smoothstep(0.1, 0.6, l));
    col = invAgx(clamp(col * uPlateGain, 0.0, 1.0)) * glow;          // ...undone for AgX; lamps pushed up so they bloom
  #else
    col *= glow * uPlateGain;
  #endif
    gl_FragColor = vec4(col, c.a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

// ---- pure helpers (also exercised by tests/test_arena_pano.mjs) --------------------------------------------------------

/** Typed-array views of mesh.bin as laid out by env.mesh. Throws when the buffer does not match. */
export function parsePanoMesh(env, buffer) {
  const M = env?.mesh;
  if (!M) throw new Error("env.mesh missing");
  const need = (k, bytesPer) => {
    const r = M[k];
    if (!r || !Number.isInteger(r.offset) || !Number.isInteger(r.count) || r.offset % 4 !== 0 || r.offset + r.count * bytesPer > buffer.byteLength) {
      throw new Error(`mesh.bin: range ${k} is missing or outside the file`);
    }
    return r;
  };
  const f32 = (k) => { const r = need(k, 4); if (r.count % 3) throw new Error(`mesh.bin: ${k} is not xyz triples`); return new Float32Array(buffer, r.offset, r.count); };
  const u32 = (k) => { const r = need(k, 4); if (r.count % 3) throw new Error(`mesh.bin: ${k} is not triangles`); return new Uint32Array(buffer, r.offset, r.count); };
  const out = {
    fgPos: f32("fgPos"), occPos: f32("occPos"), shellPos: f32("shellPos"),
    fgOpaqueIdx: u32("fgOpaqueIdx"), fgEdgeIdx: u32("fgEdgeIdx"), occIdx: u32("occIdx"), shellIdx: u32("shellIdx"),
    occOpaqueCount: Math.min(M.occIdx.count, Math.max(0, M.occIdx.opaqueCount ?? 0)),
  };
  const check = (idx, pos, name) => {
    const n = pos.length / 3;
    for (let i = 0; i < idx.length; i++) if (idx[i] >= n) throw new Error(`mesh.bin: ${name} index ${idx[i]} >= ${n} vertices`);
  };
  check(out.fgOpaqueIdx, out.fgPos, "fgOpaqueIdx"); check(out.fgEdgeIdx, out.fgPos, "fgEdgeIdx");
  check(out.occIdx, out.occPos, "occIdx"); check(out.shellIdx, out.shellPos, "shellIdx");
  return out;
}

/** Camera far plane that keeps the whole far shell on screen from anywhere in the safe volume (never below the game's 280 m). */
export function panoFarPlane(env, shellPos) {
  const c = env.capturePoint || [0, 0, 0];
  let maxR = 0;
  for (let i = 0; i < shellPos.length; i += 3) maxR = Math.max(maxR, Math.hypot(shellPos[i] - c[0], shellPos[i + 1] - c[1], shellPos[i + 2] - c[2]));
  const sv = env.safeCameraVolume;
  const reach = sv ? Math.hypot(Math.max(Math.abs(sv.min[0] - c[0]), Math.abs(sv.max[0] - c[0])), Math.max(Math.abs(sv.min[1] - c[1]), Math.abs(sv.max[1] - c[1])), Math.max(Math.abs(sv.min[2] - c[2]), Math.abs(sv.max[2] - c[2]))) : 0;
  return Math.max(280, Math.ceil((Math.max(maxR, env.farM ?? 0) + reach) * 1.1));
}

/** Which arena id (if any) index.json assigns to a node. */
export function resolvePanoArenaId(index, nodeId) {
  const id = index?.nodes?.[nodeId];
  return typeof id === "string" && index?.arenas?.[id] ? id : null;
}

const heading = (x, z) => Math.atan2(x, z);                 // angle a with (x, z) = (sin a, cos a)
function hDir(from, to, fallback) {
  const dx = to[0] - from[0], dz = to[2] - from[2], n = Math.hypot(dx, dz);
  return n > 1e-6 ? [dx / n, dz / n] : fallback;
}
export function lightDirection(azDeg, elDeg) {              // env.json convention: az 0 = forward (-Z), el up
  const a = azDeg * D2R, e = elDeg * D2R;
  return [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)];
}

/**
 * Fight-camera framing for an arena, from its own measurements (env.metric, env.duel, env.safeCameraVolume):
 *   back    how far behind the hero the camera stands: 0.35 x duel radius + 0.35 (1.4 m on a 3 m circle, 1.05 m on
 *           a 2 m one), never further than the authored camera's distance to the duel centre allows (centre distance
 *           - half the fighter separation), and short enough that, with the camera home clamped into the safe
 *           volume, both fighters stay inside the duel circle
 *   right   shoulder offset solved so the hero sits FRAMING_HERO_FOE_DEG to the left of the foe on screen: she reads
 *           as a figure on the left third and never covers the foe's swing (all 8 parry directions stay visible)
 *   eye     over the shoulder: the measured eye height (metric.eyeFromCues, else the authored camera height) raised
 *           to at least 1.5 m + 0.15, kept inside the safe volume's height
 *   fov     a little wider when the camera cannot back off (tight arenas)
 * The old fixed shoulder camera (0.66 m right, 0.26 m back, 1.38 m up) is what produced a hero filling the left third.
 */
export const FRAMING_HERO_FOE_DEG = 17;
export function computePanoDuelFraming(env, { sep = 2.05 } = {}) {
  const duel = env?.duel || {}, C = duel.center || [0, 0, -4.5], cam = duel.camera || { pos: [0, 1.5, 0.3], lookAt: C, fovDeg: 52 };
  const m = env?.metric || {};
  const R = Number.isFinite(duel.radius) ? duel.radius : 3.0;
  const centreDist = Math.hypot(cam.pos[0] - C[0], cam.pos[2] - C[2]);
  const eyeM = Number.isFinite(m.eyeFromCues) ? m.eyeFromCues : (cam.pos[1] ?? 1.5);
  const sv = env?.safeCameraVolume;
  const fA = hDir(cam.pos, cam.lookAt || C, [0, -1]);
  let hiBack = Infinity;   // furthest the camera home can sit behind the duel centre inside the safe volume
  if (sv) {
    const corners = [];
    for (const x of [sv.min[0], sv.max[0]]) for (const z of [sv.min[2], sv.max[2]]) corners.push(-((x - C[0]) * fA[0] + (z - C[2]) * fA[1]));
    hiBack = Math.max(...corners) - SAFE_MARGIN_M;
  }
  let back = Math.min(0.35 * R + 0.35, Math.max(0.85, centreDist - sep / 2));
  for (let i = 0; i < 40; i++) {
    const camBack = Math.min(hiBack, back + sep / 2);
    if (Math.abs(camBack - (back + sep / 2)) + sep / 2 <= 0.95 * R || back <= 0.85) break;
    back -= 0.05;
  }
  back = Math.max(0.85, Math.min(1.5, back));
  const want = FRAMING_HERO_FOE_DEG * D2R;
  let right = 0.45;
  for (; right < 0.95; right += 0.01) if (Math.atan(right / back) - Math.atan(right / (back + sep)) >= want) break;
  const yTop = sv ? sv.max[1] - 0.1 : 2.0;
  const eyeY = Math.min(yTop, Math.min(1.8, Math.max(1.55, Math.max(eyeM, 1.5) + 0.15)));
  const fovDeg = back < 1.1 ? 58 : back < 1.3 ? 55 : 53.5;
  return { backM: +back.toFixed(3), rightM: +right.toFixed(3), eyeY: +eyeY.toFixed(3), fovDeg, eyeM: +eyeM.toFixed(3), radiusM: R, centreDistM: +centreDist.toFixed(3) };
}

/**
 * Rigid placement of an arena around the game's duel: yaw about +Y, then translation.
 *   shoulder (default): the arena's own camera direction is laid along the hero -> foe axis, and the game's
 *     over-the-shoulder camera home is put as close to the duel circle as the safe camera volume allows.
 *   duel: env.duel.hero / env.duel.enemy are laid onto the game's hero / foe axis (side-on, as authored);
 *     the camera then has to be driven from env.duel.camera (see makeCameraHook).
 * Returns { layout, yaw, tx, tz, homeEyeGame, homeEyeArena } with toGame / toArena for points.
 */
export function computePanoPlacement(env, { playerPos, foePos, layout = "shoulder" } = {}) {
  const P = playerPos || [0, 0, 0.85], F = foePos || [0, 0, -1.2];
  const fG = hDir(P, F, [0, -1]);                                   // game forward: hero -> foe
  const rG = [-fG[1], fG[0]];                                       // hero's right
  const mid = [(P[0] + F[0]) / 2, (P[2] + F[2]) / 2];
  const sep = Math.hypot(F[0] - P[0], F[2] - P[2]);
  const duel = env.duel, C = duel.center, cam = duel.camera;
  const framing = layout === "duel" ? null : computePanoDuelFraming(env, { sep });
  const camRight = framing ? framing.rightM : SHOULDER_CAMERA_RIGHT_M, camBack = framing ? framing.backM : SHOULDER_CAMERA_BACK_M;
  const homeEyeGame = [P[0] + rG[0] * camRight - fG[0] * camBack, 0,
    P[2] + rG[1] * camRight - fG[1] * camBack];
  let yaw, anchorA, anchorG;
  if (layout === "duel") {
    const fA = hDir(duel.hero, duel.enemy, [1, 0]);
    yaw = heading(fG[0], fG[1]) - heading(fA[0], fA[1]);
    anchorA = [C[0], C[2]]; anchorG = mid;
  } else {
    const fA = hDir(cam.pos, cam.lookAt, [0, -1]);
    const rA = [-fA[1], fA[0]];
    yaw = heading(fG[0], fG[1]) - heading(fA[0], fA[1]);
    const back = camBack + sep / 2;
    const sv = env.safeCameraVolume;
    const clampAxis = (v, lo, hi) => (hi - lo > 2 * SAFE_MARGIN_M ? Math.min(hi - SAFE_MARGIN_M, Math.max(lo + SAFE_MARGIN_M, v)) : (lo + hi) / 2);
    anchorA = [clampAxis(C[0] - fA[0] * back + rA[0] * camRight, sv.min[0], sv.max[0]),
      clampAxis(C[2] - fA[1] * back + rA[1] * camRight, sv.min[2], sv.max[2])];
    anchorG = [homeEyeGame[0], homeEyeGame[2]];
  }
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const tx = anchorG[0] - (anchorA[0] * c + anchorA[1] * s);
  const tz = anchorG[1] - (-anchorA[0] * s + anchorA[1] * c);
  const toGame = (p, out = [0, 0, 0]) => { const x = p[0], z = p[2]; out[0] = x * c + z * s + tx; out[1] = p[1]; out[2] = -x * s + z * c + tz; return out; };
  const toArena = (p, out = [0, 0, 0]) => { const x = p[0] - tx, z = p[2] - tz; out[0] = x * c - z * s; out[1] = p[1]; out[2] = x * s + z * c; return out; };
  const dirToGame = (d, out = [0, 0, 0]) => { const x = d[0], z = d[2]; out[0] = x * c + z * s; out[1] = d[1]; out[2] = -x * s + z * c; return out; };
  return { layout: layout === "duel" ? "duel" : "shoulder", yaw, tx, tz, homeEyeGame, homeEyeArena: toArena(homeEyeGame), toGame, toArena, dirToGame, framing };
}

/** Clamp an arena-space point into env.safeCameraVolume in place. Returns true when it moved. */
export function clampToSafeVolume(env, p) {
  const sv = env.safeCameraVolume;
  let moved = false;
  for (let i = 0; i < 3; i++) {
    const v = Math.min(sv.max[i], Math.max(sv.min[i], p[i]));
    if (v !== p[i]) { p[i] = v; moved = true; }
  }
  return moved;
}

/**
 * Per-frame camera hook for CameraChoreographer (called with its eye / target just before the view matrix is built).
 * shoulder: the game's camera moves are kept and the eye is clamped to the safe volume.
 * duel: the eye is env.duel.camera plus a damped copy of the game camera's offset from its home, clamped.
 */
export function makeCameraHook(env, placement) {
  const a = [0, 0, 0], g = [0, 0, 0];
  if (placement.layout !== "duel") {
    return (eye) => {
      placement.toArena(eye, a);
      if (clampToSafeVolume(env, a)) { placement.toGame(a, g); eye[0] = g[0]; eye[1] = g[1]; eye[2] = g[2]; }
    };
  }
  const dc = env.duel.camera, home = placement.homeEyeGame;
  return (eye, target) => {
    const ox = (eye[0] - home[0]) * 0.35, oz = (eye[2] - home[2]) * 0.35, oy = (eye[1] - 1.38) * 0.35;
    a[0] = dc.pos[0]; a[1] = dc.pos[1] + oy; a[2] = dc.pos[2];
    placement.toGame(a, g); g[0] += ox; g[2] += oz;
    placement.toArena(g, a); clampToSafeVolume(env, a);
    const sx = a[0] - dc.pos[0];
    placement.toGame(a, g); eye[0] = g[0]; eye[1] = g[1]; eye[2] = g[2];
    a[0] = dc.lookAt[0] + sx * 0.25; a[1] = dc.lookAt[1]; a[2] = dc.lookAt[2];
    placement.toGame(a, g); target[0] = g[0]; target[1] = g[1]; target[2] = g[2];
  };
}

/**
 * World props (chest, gold, potions, keys) on the arena's walkable floor. `slots` are arena-frame floor points from
 * index.json (arenas.<id>.props.slots, written by tools/ebbsworn_arenas/sync_arenas.py from the arena's own mesh, best
 * first): [x, y, z, large]. Each prop takes the first unused slot that is
 *   - large enough when it can be (a prop with `large` takes a slot flagged large if one is free, else any slot),
 *   - at least `lineClearM` from the hero -> foe segment (extended 0.6 m past both fighters), so it is off the duel line,
 *   - at least `sepM` from every prop already placed.
 * Large props are placed first. Returns one game-space [x, y, z] (or null when no slot is left) per prop, in order.
 */
export function assignPanoPropSlots(slots, placement, { playerPos, foePos, props = [], lineClearM = 0.85, sepM = 0.9 } = {}) {
  const out = props.map(() => null);
  if (!Array.isArray(slots) || !slots.length || !placement) return out;
  const P = playerPos || [0, 0, 0.85], F = foePos || [0, 0, -1.2];
  const ax = F[0] - P[0], az = F[2] - P[2], len = Math.hypot(ax, az) || 1, ux = ax / len, uz = az / len;
  const lineDist = (x, z) => {
    const t = Math.min(len + 0.6, Math.max(-0.6, (x - P[0]) * ux + (z - P[2]) * uz));
    return Math.hypot(x - (P[0] + ux * t), z - (P[2] + uz * t));
  };
  const game = slots.filter((s) => Array.isArray(s) && s.length >= 3 && s.slice(0, 3).every(Number.isFinite))
    .map((s) => ({ pos: placement.toGame([s[0], s[1], s[2]]), large: Boolean(s[3]), used: false }))
    .filter((s) => lineDist(s.pos[0], s.pos[2]) >= lineClearM);
  const placed = [];
  const order = props.map((p, i) => i).sort((a, b) => Number(Boolean(props[b]?.large)) - Number(Boolean(props[a]?.large)));
  for (const i of order) {
    const free = (s) => !s.used && placed.every((q) => Math.hypot(q[0] - s.pos[0], q[2] - s.pos[2]) >= sepM);
    const slot = (props[i]?.large && game.find((s) => s.large && free(s))) || game.find(free);
    if (!slot) continue;
    slot.used = true;
    out[i] = [slot.pos[0], slot.pos[1], slot.pos[2]];
    placed.push(out[i]);
  }
  return out;
}

// AgX exactly as three.js applies it (tonemapping_pars_fragment), in JS, plus its inverse: the reference for the
// shader's invAgx and for the test that the round trip is the identity.
const m3 = (c0, c1, c2) => new THREE.Matrix3().set(c0[0], c1[0], c2[0], c0[1], c1[1], c2[1], c0[2], c1[2], c2[2]);   // from GLSL columns
const SRGB_TO_REC2020 = m3([0.6274, 0.0691, 0.0164], [0.3293, 0.9195, 0.0880], [0.0433, 0.0113, 0.8956]);
const REC2020_TO_SRGB = m3([1.6605, -0.1246, -0.0182], [-0.5876, 1.1329, -0.1006], [-0.0728, -0.0083, 1.1187]);
const AGX_INSET = m3([0.856627153315983, 0.137318972929847, 0.11189821299995], [0.0951212405381588, 0.761241990602591, 0.0767994186031903], [0.0482516061458583, 0.101439036467562, 0.811302368396859]);
const AGX_OUTSET = m3([1.1271005818144368, -0.1413297634984383, -0.14132976349843826], [-0.11060664309660323, 1.157823702216272, -0.11060664309660294], [-0.016493938717834573, -0.016493938717834257, 1.2519364065950405]);
const AGX_MIN_EV = -12.47393, AGX_MAX_EV = 4.026069;
const agxF = (x) => { const x2 = x * x, x4 = x2 * x2; return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232; };
const agxDF = (x) => { const x2 = x * x, x4 = x2 * x2; return 93 * x4 * x - 200.7 * x4 + 127.84 * x2 * x - 20.604 * x2 + 0.8596 * x + 0.1191; };
/** uAgxA / uAgxB / uAgxC for the shader. */
export function agxInverseMatrices() {
  return {
    A: REC2020_TO_SRGB.clone().invert(),
    B: AGX_OUTSET.clone().invert(),
    C: SRGB_TO_REC2020.clone().invert().multiply(AGX_INSET.clone().invert()),
  };
}
const _v = new THREE.Vector3();
export function agxToneMap(rgb, exposure = 1) {
  _v.set(rgb[0] * exposure, rgb[1] * exposure, rgb[2] * exposure).applyMatrix3(SRGB_TO_REC2020).applyMatrix3(AGX_INSET);
  const t = [_v.x, _v.y, _v.z].map((v) => agxF(Math.min(1, Math.max(0, (Math.log2(Math.max(v, 1e-10)) - AGX_MIN_EV) / (AGX_MAX_EV - AGX_MIN_EV)))));
  _v.set(t[0], t[1], t[2]).applyMatrix3(AGX_OUTSET);
  _v.set(Math.max(0, _v.x) ** 2.2, Math.max(0, _v.y) ** 2.2, Math.max(0, _v.z) ** 2.2).applyMatrix3(REC2020_TO_SRGB);
  return [_v.x, _v.y, _v.z].map((v) => Math.min(1, Math.max(0, v)));
}
export function agxInverse(rgb, exposure = 1, iterations = 3) {
  const M = agxInverseMatrices();
  _v.set(rgb[0], rgb[1], rgb[2]).applyMatrix3(M.A);
  _v.set(Math.max(0, _v.x) ** (1 / 2.2), Math.max(0, _v.y) ** (1 / 2.2), Math.max(0, _v.z) ** (1 / 2.2)).applyMatrix3(M.B);
  const x = [_v.x, _v.y, _v.z].map((yy) => {
    const y = Math.min(0.99858, Math.max(-0.00232, yy));
    let xx = Math.min(1, Math.max(0, 0.22 + 0.62 * y));
    for (let i = 0; i < iterations; i++) xx = Math.min(1, Math.max(0, xx - (agxF(xx) - y) / Math.max(agxDF(xx), 0.05)));
    return 2 ** (xx * 16.499999 + AGX_MIN_EV);
  });
  _v.set(x[0], x[1], x[2]).applyMatrix3(M.C);
  return [_v.x / exposure, _v.y / exposure, _v.z / exposure];
}

// ---- index ---------------------------------------------------------------------------------------------------------------
let _indexPromise = null;
/** assets/arenas/index.json, fetched once. Resolves to null when there is none (every node keeps its GLB). */
export function loadPanoArenaIndex(fetchImpl = globalThis.fetch) {
  if (_indexPromise) return _indexPromise;
  if (typeof fetchImpl !== "function") return Promise.resolve(null);
  _indexPromise = Promise.resolve()
    .then(() => fetchImpl(PANO_ARENA_INDEX_URL))
    .then((r) => (r && r.ok ? r.json() : null))
    .then((j) => (j && typeof j === "object" && j.nodes && j.arenas ? j : null))
    .catch(() => null);
  return _indexPromise;
}
export function _resetPanoArenaIndexForTests() { _indexPromise = null; }

// ---- GPU side --------------------------------------------------------------------------------------------------------------
function loadImage(url) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error(`failed to load ${url}`));
    im.src = url;
  });
}
async function loadCubeAtlas(url, maxFace) {
  // 3x2 atlas (px nx py / ny pz nz) -> CubeTexture; faces are cut (and capped) through small canvases
  const im = await loadImage(url), n = im.width / 3, size = Math.max(1, Math.min(n, maxFace));
  const faces = [];
  for (let i = 0; i < 6; i++) {
    const cv = document.createElement("canvas"); cv.width = cv.height = size;
    cv.getContext("2d").drawImage(im, (i % 3) * n, Math.floor(i / 3) * n, n, n, 0, 0, size, size);
    faces.push(cv);
  }
  const t = new THREE.CubeTexture(faces);
  t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.premultiplyAlpha = false; t.needsUpdate = true;
  return t;
}
async function loadWindow(url, aniso, maxTex) {
  const t = await new THREE.TextureLoader().loadAsync(url);
  if (Math.max(t.image.width, t.image.height) > maxTex) { t.dispose(); throw new Error(`${url} exceeds MAX_TEXTURE_SIZE ${maxTex}`); }
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = aniso; t.premultiplyAlpha = false;
  return t;
}
function requireEnv(env, id) {
  const ok = env && Array.isArray(env.capturePoint) && Array.isArray(env.window?.matrix) && env.window.matrix.length === 9 && env.layers && env.mesh &&
    env.safeCameraVolume?.min && env.safeCameraVolume?.max && env.duel?.camera?.pos && env.duel?.camera?.lookAt && env.duel?.center && env.light?.key && env.fog?.color;
  if (!ok) throw new Error(`arena ${id}: env.json is missing required fields`);
  return env;
}

/**
 * Load one arena and build its four meshes (shell, base with opaque + edge groups, occluders with opaque + edge groups).
 * `renderer` is the THREE.WebGLRenderer, `pmrem` a PMREMGenerator on it. Returns a PanoArena (not yet in a scene).
 */
export async function loadPanoArena(id, { renderer, pmrem, mobile = false, toneExposure = 0.9, invAgx = true, root = PANO_ARENA_ROOT } = {}) {
  const base = `${root}/${id}/`;
  const env = requireEnv(await (await fetch(`${base}env.json`)).json(), id);
  const gl = renderer.getContext();
  const maxCube = gl.getParameter(gl.MAX_CUBE_MAP_TEXTURE_SIZE), maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  const aniso = Math.min(mobile ? 2 : 4, renderer.capabilities.getMaxAnisotropy());
  const L = env.layers, sfx = mobile ? "_m" : "", lay = (k) => base + (L[k + sfx] || L[k]);
  const face = Math.min(mobile ? 512 : 1024, maxCube);
  const settled = await Promise.allSettled([
    loadCubeAtlas(lay("fgCube"), face), loadCubeAtlas(lay("bgCube"), face), loadWindow(lay("fgHi"), aniso, maxTex), loadWindow(lay("bgHi"), aniso, maxTex),
    new THREE.TextureLoader().loadAsync(base + L.ibl), fetch(base + env.mesh.file).then((r) => { if (!r.ok) throw new Error(`failed to load ${env.mesh.file}`); return r.arrayBuffer(); }),
  ]);
  const failed = settled.find((r) => r.status === "rejected");
  if (failed) { for (const r of settled.slice(0, 5)) r.value?.dispose?.(); throw failed.reason; }
  const [fgCube, bgCube, fgHi, bgHi, iblTex, meshBuf] = settled.map((r) => r.value);
  let M;
  try { M = parsePanoMesh(env, meshBuf); } catch (err) { for (const t of [fgCube, bgCube, fgHi, bgHi, iblTex]) t.dispose(); throw err; }

  const agx = agxInverseMatrices();
  const shared = { uTime: { value: 0 }, uHdrK: { value: 1.6 }, uGlow: { value: 1.2 }, uExposure: { value: env.light.exposure ?? 1.0 },
    uToneExposure: { value: toneExposure }, uPlateGain: { value: 1.0 }, uAgxA: { value: agx.A }, uAgxB: { value: agx.B }, uAgxC: { value: agx.C } };
  const mats = [0, 1, 2, 3].map((mode) => new THREE.ShaderMaterial({
    name: `pano_arena_mode${mode}`, vertexShader: PANO_VS, fragmentShader: PANO_FS, side: THREE.DoubleSide, defines: { MODE: mode, INV_AGX: invAgx ? 1 : 0 },
    uniforms: { ...shared, uPanoPos: { value: new THREE.Vector3(...env.capturePoint) }, uWinMat: { value: new THREE.Matrix3().set(...env.window.matrix) },
      tCube: { value: fgCube }, tHi: { value: fgHi }, tCubeB: { value: bgCube }, tHiB: { value: bgHi } },
    transparent: mode === 1 || mode === 2, depthWrite: mode !== 3, depthTest: true, fog: false, toneMapped: false,
  }));
  const group = new THREE.Group(); group.name = `pano_arena_${id}`;
  const fgGeo = new THREE.BufferGeometry(); fgGeo.setAttribute("position", new THREE.BufferAttribute(M.fgPos, 3));
  const nV = M.fgPos.length / 3, opq = M.fgOpaqueIdx, edg = M.fgEdgeIdx;
  const idx = new (nV > 65535 ? Uint32Array : Uint16Array)(opq.length + edg.length); idx.set(opq, 0); idx.set(edg, opq.length);
  fgGeo.setIndex(new THREE.BufferAttribute(idx, 1));
  fgGeo.addGroup(0, opq.length, 0); fgGeo.addGroup(opq.length, edg.length, 1);
  const fg = new THREE.Mesh(fgGeo, [mats[0], mats[1]]); fg.name = "pano_base"; fg.frustumCulled = false; fg.renderOrder = -8;
  const shGeo = new THREE.BufferGeometry(); shGeo.setAttribute("position", new THREE.BufferAttribute(M.shellPos, 3));
  shGeo.setIndex(new THREE.BufferAttribute(M.shellPos.length / 3 > 65535 ? M.shellIdx : new Uint16Array(M.shellIdx), 1));
  const shell = new THREE.Mesh(shGeo, mats[3]); shell.name = "pano_shell"; shell.frustumCulled = false; shell.renderOrder = -10;
  group.add(shell, fg);
  const geos = [fgGeo, shGeo];
  if (M.occIdx.length > 0) {
    const occGeo = new THREE.BufferGeometry(); occGeo.setAttribute("position", new THREE.BufferAttribute(M.occPos, 3));
    occGeo.setIndex(new THREE.BufferAttribute(M.occPos.length / 3 > 65535 ? M.occIdx : new Uint16Array(M.occIdx), 1));
    occGeo.addGroup(0, M.occOpaqueCount, 0); occGeo.addGroup(M.occOpaqueCount, M.occIdx.length - M.occOpaqueCount, 1);
    const occ = new THREE.Mesh(occGeo, [mats[0], mats[2]]); occ.name = "pano_occluders"; occ.frustumCulled = false; occ.renderOrder = -7;
    group.add(occ); geos.push(occGeo);
  }
  group.traverse((o) => { o.castShadow = false; o.receiveShadow = false; o.matrixAutoUpdate = o === group; });

  iblTex.mapping = THREE.EquirectangularReflectionMapping; iblTex.colorSpace = THREE.SRGBColorSpace;
  const envRT = pmrem.fromEquirectangular(iblTex);
  pmrem._sourceTarget?.dispose?.(); pmrem._sourceTarget = null;
  iblTex.dispose();

  const pointLights = (env.light.pointLights || []).slice(0, 2).map((d) => {
    const p = new THREE.PointLight(0xffffff, d.intensity, d.range, 2);
    p.position.set(...d.pos); p.color.setRGB(...d.color); p.userData.base = d.intensity; p.castShadow = false;
    group.add(p); return p;
  });
  const catcher = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ color: 0x020507, opacity: env.light.key.shadowOpacity ?? 0.4 }));
  catcher.name = "pano_shadow_catcher"; catcher.rotation.x = -Math.PI / 2; catcher.receiveShadow = true; catcher.renderOrder = -6;

  return new PanoArena({ id, env, group, catcher, mats, shared, geos, textures: [fgCube, bgCube, fgHi, bgHi], envRT, pointLights,
    tris: (opq.length + edg.length + M.occIdx.length + M.shellIdx.length) / 3, farPlane: panoFarPlane(env, M.shellPos) });
}

export class PanoArena {
  constructor(parts) {
    Object.assign(this, parts);
    this.placement = null; this.cameraHook = null; this.disposed = false;
    this.fogColor = new THREE.Color().setRGB(...this.env.fog.color, THREE.SRGBColorSpace);
    this._center = [0, 0, 0]; this._key = [0, 1, 0]; this._rim = [0, 1, 0];
    this.charLightGain = 1.0;
  }
  /** Put the arena around the game's duel (see computePanoPlacement). */
  place({ playerPos, foePos, layout } = {}) {
    const env = this.env, pl = computePanoPlacement(env, { playerPos, foePos, layout });
    this.placement = pl;
    this._playerPos = playerPos || [0, 0, 0.85]; this._foePos = foePos || [0, 0, -1.2];
    this.group.position.set(pl.tx, 0, pl.tz); this.group.rotation.set(0, pl.yaw, 0); this.group.updateMatrix(); this.group.updateMatrixWorld(true);
    this.cameraHook = makeCameraHook(env, pl);
    const P = playerPos || [0, 0, 0.85], F = foePos || [0, 0, -1.2];
    const sep = Math.hypot(F[0] - P[0], F[2] - P[2]);
    this._center = [(P[0] + F[0]) / 2, 0, (P[2] + F[2]) / 2];
    this.shadowHalfExtent = Math.max(3.2, sep / 2 + 2.2);
    this.catcher.scale.set(this.shadowHalfExtent * 2.4, this.shadowHalfExtent * 2.4, 1);
    this.catcher.position.set(this._center[0], 0.006, this._center[2]);
    const K = env.light.key, R = env.light.rim;
    pl.dirToGame(lightDirection(K.azDeg, K.elDeg), this._key);
    if (R) pl.dirToGame(lightDirection(R.azDeg, R.elDeg), this._rim);
    return pl;
  }
  /** Game-space floor positions for world props (see assignPanoPropSlots); null entries keep their node anchor. */
  propPositions(props) {
    return assignPanoPropSlots(this.propSlots || [], this.placement, { playerPos: this._playerPos, foePos: this._foePos, props });
  }
  /**
   * Per-frame: overrides what the zone palette just set on the renderer's lights, fog, background and environment.
   * `r` is the Renderer (renderer_pbr.js).
   */
  applyFrame(r, { visible = true, timeSec = 0 } = {}) {
    this.group.visible = visible; this.catcher.visible = visible && r.shadowsEnabled !== false;
    if (!visible) return;
    const env = this.env, scene = r.threeScene, C = this._center, k = this.charLightGain;
    this.shared.uTime.value = timeSec;
    scene.background = this.fogColor;
    scene.environment = this.envRT.texture;
    scene.environmentRotation?.set(0, this.placement.yaw, 0);
    scene.environmentIntensity = (env.light.envIntensity ?? 1.5) * k;
    scene.fog.color.copy(this.fogColor); scene.fog.density = env.fog.density ?? 0.01;
    const K = env.light.key, kd = this._key, sun = r.sunLight;
    sun.color.setRGB(K.color[0], K.color[1], K.color[2]); sun.intensity = K.intensity * k;
    sun.position.set(C[0] + kd[0] * 18, kd[1] * 18, C[2] + kd[2] * 18); sun.target.position.set(C[0], 0, C[2]); sun.target.updateMatrixWorld();
    if (r._shadowHalfExtent !== this.shadowHalfExtent) {
      r._shadowHalfExtent = this.shadowHalfExtent;
      const sc = sun.shadow.camera, h = this.shadowHalfExtent;
      sc.left = -h; sc.right = h; sc.top = h; sc.bottom = -h; sc.updateProjectionMatrix();
    }
    const LF = env.light.fill, hemi = r.hemiLight;
    if (LF) { hemi.color.setRGB(...LF.skyColor); hemi.groundColor.setRGB(...LF.groundColor); hemi.intensity = LF.intensity * k; } else hemi.intensity = 0;
    r.studioFillLight.intensity = 0;
    const LR = env.light.rim, rim = r.rimDirLight;
    if (LR) {
      const rd = this._rim;
      rim.color.setRGB(...LR.color); rim.intensity = LR.intensity * k;
      rim.position.set(C[0] + rd[0] * 12, rd[1] * 12, C[2] + rd[2] * 12); rim.target.position.set(C[0], 1.2, C[2]); rim.target.updateMatrixWorld();
    } else rim.intensity = 0;
    for (const pl of r.threePointLights || []) pl.intensity = 0;          // the old arena's torches are not in this picture
    const flick = 0.9 + 0.1 * Math.sin(timeSec * 9) * Math.sin(timeSec * 6.1);
    for (const p of this.pointLights) p.intensity = p.userData.base * flick * k;
    const cam = r.threeCamera, far = this.farPlane;
    let dirty = false;
    if (cam.far !== far) { cam.far = far; dirty = true; }
    if (this.placement.layout === "duel" && cam.aspect >= 1 && Number.isFinite(env.duel.camera.fovDeg) && cam.fov !== env.duel.camera.fovDeg) { cam.fov = env.duel.camera.fovDeg; dirty = true; }
    if (dirty) cam.updateProjectionMatrix();
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.group.parent?.remove(this.group); this.catcher.parent?.remove(this.catcher);
    for (const g of this.geos) g.dispose();
    for (const t of this.textures) t.dispose();
    for (const m of this.mats) m.dispose();
    this.catcher.geometry.dispose(); this.catcher.material.dispose();
    this.envRT.dispose();
  }
}
