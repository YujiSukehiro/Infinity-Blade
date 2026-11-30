/**
 * V2 120 Hz White-Hot Core Weapon Slash Ribbons, Long Radial Parry Streaks &
 * 3D Orbiting Golden Dizzy Stars (`vfx_trails.js`)
 * Matched 1:1 to live 2010 UE3 gameplay captures:
 *  - `step_361_shot_4`: Wide white-hot core slash streaks + 3D golden orbiting dizzy stars & halo
 *  - `step_201_shot_4`: Long white radial Parry lance streaks + hot steel sparks
 *  - `#FF5A1F` physical outer glow, `#00D8FF` Infinity Blade cyan, elemental & rainbow overrides
 */

import { Vec3 } from "./math.js";

export function resolveTrailPaletteKey(rawKey) {
  if (!rawKey) return "physical";
  const k = String(rawKey).trim().toLowerCase();
  if (TRAIL_PALETTES[k]) return k;
  if (k.includes("infinity") || k === "cyan" || k === "blue_arc") return "infinity";
  if (k.includes("rainbow") || k.includes("heart")) return "rainbow";
  if (k === "lightning" || k === "electric") return "shock";
  if (k === "lifedrain" || k === "bleed") return "drain";
  return "physical";
}

export const TRAIL_PALETTES = {
  physical: { core: [1.0, 0.97, 0.92], edge: [1.0, 0.42, 0.14], hdrBoost: 3.0 },
  infinity: { core: [0.92, 0.99, 1.0], edge: [0.0, 0.86, 1.0], hdrBoost: 3.4 },
  fire: { core: [1.0, 0.97, 0.82], edge: [1.0, 0.40, 0.08], hdrBoost: 3.2 },
  ice: { core: [0.96, 1.0, 1.0], edge: [0.36, 0.92, 1.0], hdrBoost: 3.1 },
  shock: { core: [0.95, 0.98, 1.0], edge: [0.46, 0.58, 1.0], hdrBoost: 3.3 },
  poison: { core: [0.92, 1.0, 0.82], edge: [0.34, 0.96, 0.20], hdrBoost: 2.9 },
  light: { core: [1.0, 1.0, 0.96], edge: [0.42, 0.94, 0.98], hdrBoost: 3.4 },
  dark: { core: [0.98, 0.56, 0.78], edge: [0.84, 0.10, 0.28], hdrBoost: 3.0 },
  drain: { core: [1.0, 0.58, 0.68], edge: [0.90, 0.08, 0.22], hdrBoost: 2.9 },
  silver_arc: { core: [0.98, 1.0, 1.0], edge: [0.52, 0.84, 1.0], hdrBoost: 3.2 },
  rainbow: { core: [1.0, 0.96, 1.0], edge: [0.35, 0.95, 1.0], hdrBoost: 3.1, rainbow: true },
};

export const RIBBON_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_position;
layout(location = 1) in vec2 a_uv;        // x = across blade [0..1], y = age [0=newest..1=oldest]
layout(location = 2) in vec4 a_color;

uniform mat4 u_viewProj;
out vec2 v_uv;
out vec4 v_color;
void main() {
  v_uv = a_uv;
  v_color = a_color;
  gl_Position = u_viewProj * vec4(a_position, 1.0);
}
`;

export const RIBBON_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
in vec4 v_color;
uniform vec3 u_edgeColor;
out vec4 fragColor;
void main() {
  float ageFade = pow(clamp(1.0 - v_uv.y, 0.0, 1.0), 1.25);
  // Wide white-hot central streak (step_361_shot_4) feathering into glowing elemental edge
  float centerBand = exp(-pow((v_uv.x - 0.68) * 3.4, 2.0));
  float outerGlow = smoothstep(0.0, 0.30, v_uv.x) * (1.0 - smoothstep(0.92, 1.0, v_uv.x) * 0.25);
  vec3 col = mix(u_edgeColor, v_color.rgb, clamp(centerBand * 1.15, 0.0, 1.0));
  col += vec3(1.6, 1.55, 1.45) * centerBand * (1.0 - v_uv.y * 0.55);
  float alpha = v_color.a * ageFade * outerGlow;
  fragColor = vec4(col * alpha, alpha);
}
`;

export const PARTICLE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_pos;
layout(location = 1) in vec3 a_prevPos;
layout(location = 2) in vec4 a_color;
layout(location = 3) in vec2 a_sizeMode; // x = width/size, y = 0 spark | 1 blood | 2 long radial lance | 3 dizzy star
layout(location = 4) in float a_corner;  // 0..3 quad vertex

uniform mat4 u_viewProj;
uniform vec3 u_camRight;
uniform vec3 u_camUp;

out vec2 v_quadUV;
out vec4 v_color;
out float v_mode;

void main() {
  int c = int(a_corner + 0.5);
  vec2 corner = vec2((c == 1 || c == 2) ? 1.0 : -1.0, (c >= 2) ? 1.0 : -1.0);
  v_quadUV = corner;
  v_color = a_color;
  v_mode = a_sizeMode.y;

  vec3 worldPos;
  if (a_sizeMode.y < 0.5 || (a_sizeMode.y > 1.5 && a_sizeMode.y < 2.5)) {
    // Velocity-stretched spark or ultra-long radial Parry lance (step_201_shot_4)
    vec3 streak = a_pos - a_prevPos;
    float slen = length(streak);
    vec3 dir = slen > 0.001 ? (streak / slen) : u_camUp;
    vec3 side = normalize(cross(dir, u_camRight + vec3(0.001, 0.002, 0.0)));
    float widthScale = (a_sizeMode.y > 1.5) ? 0.22 : 0.35;
    worldPos = mix(a_prevPos, a_pos, corner.y * 0.5 + 0.5) + side * (corner.x * a_sizeMode.x * widthScale);
  } else {
    worldPos = a_pos + (u_camRight * corner.x + u_camUp * corner.y) * a_sizeMode.x;
  }
  gl_Position = u_viewProj * vec4(worldPos, 1.0);
}
`;

export const PARTICLE_FS = `#version 300 es
precision highp float;
in vec2 v_quadUV;
in vec4 v_color;
in float v_mode;
out vec4 fragColor;
void main() {
  if (v_mode > 2.5 && v_mode < 3.5) {
    // 5-pointed / 4-pointed radiant golden Dizzy Star glyph (step_361_shot_4)
    float r = length(v_quadUV);
    if (r > 1.0) discard;
    float ang = atan(v_quadUV.y, v_quadUV.x);
    float star5 = 0.48 + 0.42 * cos(ang * 5.0);
    float core = exp(-r * 5.2);
    float shape = smoothstep(star5, star5 - 0.22, r) + core * 0.9;
    float a = clamp(shape * v_color.a, 0.0, 1.0);
    fragColor = vec4(v_color.rgb * (0.85 + core * 1.4) * a, a);
    return;
  }
  if (v_mode > 1.5 && v_mode < 2.5) {
    // Tapered razor-sharp white-blue radial Parry streak (step_201_shot_4)
    float across = abs(v_quadUV.x);
    float along = 1.0 - abs(v_quadUV.y);
    float beam = exp(-across * 4.5) * pow(clamp(along, 0.0, 1.0), 0.65);
    fragColor = vec4(v_color.rgb * beam, v_color.a * beam);
    return;
  }
  float r2 = dot(v_quadUV, v_quadUV);
  if (r2 > 1.0) discard;
  float falloff = pow(1.0 - r2, v_mode < 0.5 ? 2.2 : 1.3);
  fragColor = vec4(v_color.rgb * falloff, v_color.a * falloff);
}
`;

function buildShader(gl, vsSrc, fsSrc) {
  const vs = gl.createShader(gl.VERTEX_SHADER);
  gl.shaderSource(vs, vsSrc);
  gl.compileShader(vs);
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  gl.shaderSource(fs, fsSrc);
  gl.compileShader(fs);
  const p = gl.createProgram();
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  return p;
}

function hsvToRgb(h, s, v) {
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  switch (i % 6) {
    case 0: return [v, t, p];
    case 1: return [q, v, p];
    case 2: return [p, v, t];
    case 3: return [p, q, v];
    case 4: return [t, p, v];
    default: return [v, p, q];
  }
}

export const MAX_RAINWATER_RIPPLES = 10;
export const MAX_BOSS_ENRAGE_WISPS = 24;

export const BOSS_ENRAGE_AURA_PALETTES = {
  RAGE_CRIMSON: {
    id: "RAGE_CRIMSON",
    wispRGB: [3.35, 0.68, 0.22],
    sparkRGB: [3.65, 1.58, 0.30],
    rimEmissiveRGB: [0.86, 0.15, 0.05],
    emitArcs: false,
  },
  HELIO_AEGIS: {
    id: "HELIO_AEGIS",
    wispRGB: [0.52, 2.85, 3.55],
    sparkRGB: [3.48, 2.88, 1.12],
    rimEmissiveRGB: [0.18, 0.72, 0.94],
    emitArcs: false,
  },
  MECH_ARC: {
    id: "MECH_ARC",
    wispRGB: [0.68, 2.18, 3.82],
    sparkRGB: [1.95, 2.88, 3.95],
    rimEmissiveRGB: [0.14, 0.50, 0.98],
    emitArcs: true,
  },
  VOID_VIOLET: {
    id: "VOID_VIOLET",
    wispRGB: [2.48, 0.46, 3.58],
    sparkRGB: [3.08, 0.96, 3.86],
    rimEmissiveRGB: [0.60, 0.12, 0.88],
    emitArcs: false,
  },
};

export function resolveBossEnrageAuraPalette(paletteType = "RAGE_CRIMSON") {
  const raw = String(paletteType || "RAGE_CRIMSON").trim().toUpperCase();
  if (BOSS_ENRAGE_AURA_PALETTES[raw]) return BOSS_ENRAGE_AURA_PALETTES[raw];
  if (raw.includes("HELIO") || raw.includes("AEGIS") || raw.includes("SOLAR") || raw.includes("RAIDRIAR")) {
    return BOSS_ENRAGE_AURA_PALETTES.HELIO_AEGIS;
  }
  if (raw.includes("MECH") || raw.includes("ARC") || raw.includes("SHOCK") || raw.includes("ZERO")) {
    return BOSS_ENRAGE_AURA_PALETTES.MECH_ARC;
  }
  if (raw.includes("VOID") || raw.includes("VIOLET") || raw.includes("DARK") || raw.includes("ARCHARIN")) {
    return BOSS_ENRAGE_AURA_PALETTES.VOID_VIOLET;
  }
  return BOSS_ENRAGE_AURA_PALETTES.RAGE_CRIMSON;
}

export class SlashTrailAndParticleSystem {
  constructor(gl = null) {
    this.gl = gl;
    this.trails = new Map();
    this.particles = [];
    this.shockwaves = [];
    this.rainRipples = [];
    this.spellConstructs = [];
    this.maxParticles = 760;
    this.maxRibbonSegments = 36;
    this._emberSpawnAccum = 0;
    this._moteSpawnAccum = 0;
    this._rainRippleSpawnAccum = 0;
    this._enrageSpawnAccum = 0;
    this._enrageArcAccum = 0;
    this._clashSparkAccum = 0;

    // 3D Orbiting Golden Dizzy Stars state (step_361_shot_4)
    this.dizzyStars = {
      active: false,
      center: Vec3.create(0, 2.05, -2.2),
      radius: 0.34,
      phase: 0,
    };

    if (gl) {
      this._initGL(gl);
    }
  }

  _initGL(gl) {
    this.progRibbon = buildShader(gl, RIBBON_VS, RIBBON_FS);
    this.ribbonVao = gl.createVertexArray();
    this.ribbonVbo = gl.createBuffer();
    this.ribbonData = new Float32Array((this.maxRibbonSegments + 1) * 2 * 9);

    gl.bindVertexArray(this.ribbonVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ribbonVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.ribbonData.byteLength, gl.DYNAMIC_DRAW);
    const rStride = 9 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, rStride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, rStride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, rStride, 20);

    this.progParticle = buildShader(gl, PARTICLE_VS, PARTICLE_FS);
    this.particleVao = gl.createVertexArray();
    this.particleVbo = gl.createBuffer();
    this.particleIbo = gl.createBuffer();
    this.particleVertData = new Float32Array((this.maxParticles + 24) * 4 * 13);
    const idx = new Uint16Array((this.maxParticles + 24) * 6);
    for (let i = 0; i < this.maxParticles + 24; i++) {
      const v = i * 4;
      const o = i * 6;
      idx[o] = v; idx[o + 1] = v + 1; idx[o + 2] = v + 2;
      idx[o + 3] = v; idx[o + 4] = v + 2; idx[o + 5] = v + 3;
    }

    gl.bindVertexArray(this.particleVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.particleVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.particleVertData.byteLength, gl.DYNAMIC_DRAW);
    const pStride = 13 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, pStride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, pStride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, pStride, 24);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 2, gl.FLOAT, false, pStride, 40);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 1, gl.FLOAT, false, pStride, 48);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.particleIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
  }

  setDizzyStars(headWorldPos, active = true, radius = 0.34) {
    this.dizzyStars.active = Boolean(active);
    if (headWorldPos) {
      Vec3.copy(this.dizzyStars.center, headWorldPos);
    }
    this.dizzyStars.radius = radius;
  }

  pushBladeSample(trailId, basePos, tipPos, timeSec, paletteKey = "physical") {
    let trail = this.trails.get(trailId);
    if (!trail) {
      trail = { samples: [], paletteKey };
      this.trails.set(trailId, trail);
    }
    trail.paletteKey = resolveTrailPaletteKey(paletteKey);
    if (Vec3.distance(basePos, tipPos) > 3.0) {
      trail.samples.length = 0;
      return;
    }
    if (trail.samples.length > 0) {
      const prev = trail.samples[trail.samples.length - 1];
      if (
        timeSec - prev.time > 0.12 ||
        timeSec < prev.time ||
        Vec3.distance(prev.tip, tipPos) > 1.05
      ) {
        trail.samples.length = 0;
      }
    }
    trail.samples.push({
      base: Vec3.copy(Vec3.create(), basePos),
      tip: Vec3.copy(Vec3.create(), tipPos),
      time: timeSec,
    });
    if (trail.samples.length >= 3) {
      const prevSample = trail.samples[trail.samples.length - 2];
      const tipStep = Vec3.distance(prevSample.tip, tipPos);
      if (tipStep > 0.075 && this.particles.length < this.maxParticles - 96) {
        const pal = TRAIL_PALETTES[trail.paletteKey] || TRAIL_PALETTES.physical;
        const f = 0.72 + Math.random() * 0.28;
        const sx = basePos[0] + (tipPos[0] - basePos[0]) * f;
        const sy = basePos[1] + (tipPos[1] - basePos[1]) * f;
        const sz = basePos[2] + (tipPos[2] - basePos[2]) * f;
        const dtStep = Math.max(0.012, timeSec - prevSample.time);
        const tvx = ((tipPos[0] - prevSample.tip[0]) / dtStep) * 0.26 + (Math.random() - 0.5) * 1.4;
        const tvy = ((tipPos[1] - prevSample.tip[1]) / dtStep) * 0.22 + (Math.random() - 0.3) * 1.2;
        const tvz = ((tipPos[2] - prevSample.tip[2]) / dtStep) * 0.26 + (Math.random() - 0.5) * 1.4;
        this._emitParticle({
          x: sx, y: sy, z: sz,
          px: sx, py: sy, pz: sz,
          vx: tvx, vy: tvy, vz: tvz,
          floorY: 0.025,
          bounce: 0.42,
          gravity: -6.8,
          drag: 2.2,
          r: (pal.core[0] * 0.45 + pal.edge[0] * 0.55) * 2.9,
          g: (pal.core[1] * 0.45 + pal.edge[1] * 0.55) * 2.9,
          b: (pal.core[2] * 0.45 + pal.edge[2] * 0.55) * 2.9,
          alpha: 0.92,
          size: 0.030 + Math.random() * 0.020,
          isRibbonMote: true,
          mode: 0,
          age: 0,
          maxLife: 0.22 + Math.random() * 0.16,
        });
      }
    }
    if (trail.samples.length > 24) {
      trail.samples.shift();
    }
  }

  clearTrail(trailId) {
    this.trails.delete(trailId);
  }

  _emitParticle(p) {
    if (this.particles.length >= this.maxParticles) {
      this.particles.shift();
    }
    this.particles.push(p);
  }

  spawnClashShockwave(pos = [0, 1.25, 0], { radius = 1.45, color = "#66E6FF", duration = 0.28 } = {}) {
    return this.spawnGroundShockwave(pos, {
      radius,
      color,
      count: 0,
      duration,
      clashPlane: true,
    });
  }

  spawnParrySparks(pos, normal = [0, 0.5, 1], count = 48, opts = {}) {
    const sparkTotal = Math.max(12, Math.round(Number(opts?.minBurstCount) || 0), Math.round(Number(count) || 48));
    const lanceCount = Math.max(12, Math.round(sparkTotal * 0.38));
    const floorY = opts?.groundY != null ? opts.groundY + 0.025 : 0.025;
    const isCyanAccent = opts?.accent === "cyan" || opts?.accent === "infinity";

    for (let i = 0; i < lanceCount; i++) {
      const ang = (i / lanceCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.32;
      const len = 0.26 + Math.random() * 0.20;
      const dx = Math.cos(ang) * len;
      const dy = Math.sin(ang) * len * 0.90;
      const dz = (Math.random() - 0.5) * 0.22;
      const goldLance = !isCyanAccent && i % 3 === 0;
      this._emitParticle({
        x: pos[0] + dx,
        y: pos[1] + dy,
        z: pos[2] + dz,
        px: pos[0] + dx * 0.06,
        py: pos[1] + dy * 0.06,
        pz: pos[2] + dz * 0.06,
        vx: dx * 3.8,
        vy: dy * 3.8,
        vz: dz * 2.2,
        gravity: 0.0,
        drag: 8.2,
        keepAnchorOrigin: true,
        ox: pos[0], oy: pos[1], oz: pos[2],
        r: goldLance ? 3.35 : 2.55,
        g: goldLance ? 2.55 : 2.95,
        b: goldLance ? 1.05 : 3.45,
        alpha: 0.99,
        size: 0.088 + Math.random() * 0.042,
        mode: 2,
        age: 0,
        maxLife: 0.18 + Math.random() * 0.10,
      });
    }

    // 2. Gravity-bouncing hot-forged golden & cyan steel sparks (-9.8 m/s^2 + restitution = 0.45 off y = 0!)
    for (let i = 0; i < sparkTotal; i++) {
      const speed = 4.2 + Math.random() * 6.8;
      const ang = (i / sparkTotal) * Math.PI * 2 + (Math.random() - 0.5) * 0.55;
      const isCyanSpark = isCyanAccent ? (i % 3 !== 0) : (i % 4 === 0);
      const vx = normal[0] * speed * 0.42 + Math.cos(ang) * speed * 0.85 + (Math.random() - 0.5) * 2.2;
      const vy = normal[1] * speed * 0.28 + (Math.random() - 0.38) * speed * 0.92;
      const vz = normal[2] * speed * 0.42 + Math.sin(ang) * speed * 0.85 + (Math.random() - 0.5) * 2.2;
      this._emitParticle({
        x: pos[0], y: pos[1], z: pos[2],
        px: pos[0], py: pos[1], pz: pos[2],
        vx, vy, vz,
        floorY,
        bounce: 0.45,
        bounceCount: 0,
        gravity: -9.8,
        drag: 0.85,
        r: isCyanSpark ? 1.35 : 3.35,
        g: isCyanSpark ? 2.92 : (2.25 + Math.random() * 0.55),
        b: isCyanSpark ? 3.75 : (0.78 + Math.random() * 0.55),
        alpha: 0.98,
        size: 0.038 + Math.random() * 0.026,
        isHotForgedSpark: true,
        mode: 0,
        age: 0,
        maxLife: 0.52 + Math.random() * 0.34,
      });
    }

    if (opts?.clashRing) {
      this.spawnClashShockwave(pos, {
        radius: opts.ringRadius || 1.45,
        color: isCyanAccent ? "#00E5FF" : (opts.ringColor || "#FFD466"),
        duration: opts.ringDuration || 0.28,
      });
    }
  }

  spawnBloodAndArmorHit(pos, slashDir = [1, 0, 0], multiplierTier = 1.0) {
    const sparkCount = Math.round(14 * Math.min(2.0, multiplierTier));
    this.spawnParrySparks(pos, slashDir, sparkCount);
    const bloodCount = Math.round(22 * Math.min(2.2, multiplierTier));
    for (let i = 0; i < bloodCount; i++) {
      const spd = 1.4 + Math.random() * 3.8;
      const isCore = i < 6;
      this._emitParticle({
        x: pos[0] + (Math.random() - 0.5) * 0.12,
        y: pos[1] + (Math.random() - 0.5) * 0.12,
        z: pos[2] + (Math.random() - 0.5) * 0.12,
        px: pos[0], py: pos[1], pz: pos[2],
        vx: slashDir[0] * spd * 0.75 + (Math.random() - 0.5) * 2.2,
        vy: slashDir[1] * spd * 0.55 + Math.random() * 1.6,
        vz: (Math.random() - 0.5) * 2.0,
        gravity: -7.5,
        drag: 3.2,
        r: isCore ? 0.431 : 0.659,
        g: isCore ? 0.031 : 0.078,
        b: isCore ? 0.055 : 0.110,
        alpha: isCore ? 0.88 : 0.92,
        size: isCore ? 0.14 + Math.random() * 0.08 : 0.045 + Math.random() * 0.04,
        mode: 1,
        age: 0,
        maxLife: 0.34 + Math.random() * 0.14,
      });
    }
  }

  spawnShieldShatter(pos) {
    this.spawnShieldShatterBurst(pos, false);
  }

  /**
   * Flings 16 (>= 14) spinning 3D splinter / Aegis shards on `-9.8 m/s^2` gravity bounce arcs
   * plus radial fracture lances & ground shockwave when a 3D shield shatters at `hpRatio === 0.0` (`Cycle 09`).
   */
  spawnShieldShatterBurst(worldPos = [0, 1.15, 0], isEnergy = false) {
    const px = Array.isArray(worldPos) ? (worldPos[0] ?? 0) : (worldPos?.x ?? 0);
    const py = Array.isArray(worldPos) ? (worldPos[1] ?? 1.15) : (worldPos?.y ?? 1.15);
    const pz = Array.isArray(worldPos) ? (worldPos[2] ?? 0) : (worldPos?.z ?? 0);
    const baseGroundY = py > 0.35 && py < 4.5 ? 0.0 : Math.max(0.0, py - 1.15);
    const floorY = baseGroundY + 0.03;
    const energy = Boolean(isEnergy);

    // 1. 16 Spinning 3D Splinter / Aegis Shards (`mode: 5`) with gravity bounce!
    const shardCount = 16;
    for (let i = 0; i < shardCount; i++) {
      const ang = (i / shardCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.28;
      const hSpd = 1.65 + Math.random() * 2.85;
      const vy = 2.15 + Math.random() * 2.75;
      const isSteelPlate = i % 2 === 0;
      const sr = energy ? (isSteelPlate ? 0.45 : 0.95) : (isSteelPlate ? 2.25 : 2.15);
      const sg = energy ? (isSteelPlate ? 2.95 : 3.25) : (isSteelPlate ? 2.18 : 1.42);
      const sb = energy ? (isSteelPlate ? 3.65 : 3.85) : (isSteelPlate ? 2.08 : 0.72);
      this._emitParticle({
        x: px + Math.cos(ang) * 0.10,
        y: py + (Math.random() - 0.4) * 0.16,
        z: pz + Math.sin(ang) * 0.10,
        px, py, pz,
        vx: Math.cos(ang) * hSpd,
        vy,
        vz: Math.sin(ang) * hSpd + 0.45,
        floorY,
        bounce: 0.44,
        gravity: -9.8,
        drag: 0.65,
        spinPhase: Math.random() * Math.PI * 2,
        spinSpeed: (i % 2 === 0 ? 1 : -1) * (11.5 + Math.random() * 8.5),
        r: sr,
        g: sg,
        b: sb,
        alpha: 0.98,
        size: 0.068 + Math.random() * 0.036,
        isShieldShard: true,
        shardEnergy: energy,
        mode: 5,
        age: 0,
        maxLife: 0.82 + Math.random() * 0.36,
      });
    }

    // 2. 18 Radial Fracture Lance Streaks (`mode: 2`)
    for (let i = 0; i < 18; i++) {
      const ang = (i / 18) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const len = 0.26 + Math.random() * 0.20;
      const dx = Math.cos(ang) * len;
      const dy = Math.sin(ang) * len * 0.90;
      const dz = (Math.random() - 0.5) * 0.24;
      this._emitParticle({
        x: px + dx, y: py + dy, z: pz + dz,
        px, py, pz,
        vx: dx * 5.2, vy: dy * 4.8, vz: dz * 3.8,
        keepAnchorOrigin: true,
        ox: px, oy: py, oz: pz,
        gravity: 0.0,
        drag: 6.8,
        r: energy ? 0.85 : 3.35,
        g: energy ? 3.05 : 2.15,
        b: energy ? 3.75 : 0.95,
        alpha: 0.98,
        size: 0.092 + Math.random() * 0.038,
        mode: 2,
        age: 0,
        maxLife: 0.24 + Math.random() * 0.12,
      });
    }

    this.spawnGroundShockwave([px, baseGroundY, pz], {
      radius: 1.52,
      color: energy ? "#00E5FF" : "#FF8C38",
      count: 16,
      groundY: baseGroundY,
      duration: 0.40,
    });
  }

  /**
   * Showers white-hot tangential steel sparks (`mode: 2` + `mode: 0`) and rising incandescent embers (`mode: 4`)
   * from the locked blade crosspoint during `SWORD_CLASH_QTE` (`Cycle 09`).
   */
  spawnClashGrindSparks(worldMidpoint = [0, 1.25, 0], clashBalance = 0.5, dt = 0.016) {
    const mx = Array.isArray(worldMidpoint) ? (worldMidpoint[0] ?? 0) : (worldMidpoint?.x ?? 0);
    const my = Array.isArray(worldMidpoint) ? (worldMidpoint[1] ?? 1.25) : (worldMidpoint?.y ?? 1.25);
    const mz = Array.isArray(worldMidpoint) ? (worldMidpoint[2] ?? 0) : (worldMidpoint?.z ?? 0);
    const bal = Math.max(0.0, Math.min(1.0, Number.isFinite(clashBalance) ? clashBalance : 0.5));
    const stepDt = Math.max(0.004, Math.min(0.12, Number.isFinite(dt) && dt > 0 ? dt : 0.016));
    const floorY = (my > 0.35 && my < 4.5 ? 0.0 : Math.max(0.0, my - 1.25)) + 0.03;

    this._clashSparkAccum += stepDt;
    const interval = 0.014;
    let bursts = 0;
    while (this._clashSparkAccum >= interval && bursts < 5) {
      this._clashSparkAccum -= interval;
      bursts++;
    }
    if (bursts === 0 && stepDt >= 0.008) {
      bursts = 1;
      this._clashSparkAccum = 0;
    }

    // Color shifts from molten crimson-orange (Titan pressing, bal < 0.45) -> white-gold -> cyan-gold (Siris surging, bal > 0.55)
    const winAdv = Math.max(0.0, (bal - 0.5) * 2.0);
    const loseStrain = Math.max(0.0, (0.5 - bal) * 2.0);
    const baseR = 3.40 + 0.35 * loseStrain - 0.55 * winAdv;
    const baseG = 2.65 - 0.85 * loseStrain + 0.45 * winAdv;
    const baseB = 1.45 - 0.85 * loseStrain + 1.85 * winAdv;

    for (let b = 0; b < bursts; b++) {
      // 1. Two opposing tangential X-blade shear lance sparks (`±45deg` / `±135deg` grind plane)
      for (let s = 0; s < 2; s++) {
        const baseAng = (s === 0 ? 0.72 : -2.42) + (Math.random() - 0.5) * 0.95;
        const len = 0.16 + Math.random() * 0.18;
        const tx = Math.cos(baseAng) * len;
        const ty = Math.sin(baseAng) * len;
        const tz = (Math.random() - 0.5) * 0.14;
        this._emitParticle({
          x: mx + tx, y: my + ty, z: mz + tz,
          px: mx, py: my, pz: mz,
          vx: tx * 16.5,
          vy: ty * 15.0 + 0.6,
          vz: tz * 8.5,
          keepAnchorOrigin: true,
          ox: mx, oy: my, oz: mz,
          gravity: 0.0,
          drag: 8.2,
          r: baseR,
          g: baseG,
          b: baseB,
          alpha: 0.98,
          size: 0.068 + Math.random() * 0.032,
          isClashSpark: true,
          clashBalance: bal,
          mode: 2,
          age: 0,
          maxLife: 0.11 + Math.random() * 0.09,
        });
      }

      // 2. Ballistic bouncing white-hot steel grind sparks (`-9.8g` floor bounce)
      for (let k = 0; k < 2; k++) {
        const side = k === 0 ? 1 : -1;
        const spd = 2.4 + Math.random() * 3.4;
        const elev = (Math.random() - 0.22) * 1.15;
        this._emitParticle({
          x: mx + (Math.random() - 0.5) * 0.06,
          y: my + (Math.random() - 0.5) * 0.06,
          z: mz + (Math.random() - 0.5) * 0.06,
          px: mx, py: my, pz: mz,
          vx: side * Math.cos(elev) * spd,
          vy: Math.sin(elev) * spd + 1.15,
          vz: (Math.random() - 0.5) * 1.85,
          floorY,
          bounce: 0.42,
          gravity: -9.8,
          drag: 1.4,
          r: baseR,
          g: baseG * 0.95,
          b: baseB * 0.85,
          alpha: 0.96,
          size: 0.030 + Math.random() * 0.022,
          isClashSpark: true,
          mode: 0,
          age: 0,
          maxLife: 0.36 + Math.random() * 0.24,
        });
      }

      // 3. Buoyant rising forge-ember from superheated blade lock
      this._emitParticle({
        x: mx + (Math.random() - 0.5) * 0.10,
        y: my + 0.04,
        z: mz + (Math.random() - 0.5) * 0.10,
        px: mx, py: my, pz: mz,
        vx: (Math.random() - 0.5) * 0.45,
        vy: 1.15 + Math.random() * 1.10,
        vz: (Math.random() - 0.5) * 0.45,
        gravity: 0.35,
        drag: 0.55,
        swirlPhase: Math.random() * Math.PI * 2,
        swirlFreq: 3.6 + Math.random() * 2.0,
        swirlAmp: 0.25,
        r: 3.35,
        g: 1.65 + Math.random() * 0.65,
        b: 0.32 + winAdv * 1.25,
        alpha: 0.88,
        size: 0.024 + Math.random() * 0.018,
        bellFade: true,
        isClashEmber: true,
        mode: 4,
        age: 0,
        maxLife: 0.55 + Math.random() * 0.35,
      });
    }
  }

  spawnElementalBurst(pos, element = "fire") {
    this.spawnElementalHitBurst(pos, element, false);
  }

  /**
   * Spawns 6-element on-hit weapon strike bursts (`Cycle 13` — `FIRE`, `ICE`, `SHOCK`, `POISON`/`VENOM`, `LIGHT`, `DARK`),
   * or a muted slate-steel deflection puff & dull ricochet sparks when `isResisted === true`!
   */
  spawnElementalHitBurst(worldPos = [0, 1.25, 0], elementType = "FIRE", isResisted = false) {
    const px = Array.isArray(worldPos) ? (worldPos[0] ?? 0) : (worldPos?.x ?? 0);
    const py = Array.isArray(worldPos) ? (worldPos[1] ?? 1.25) : (worldPos?.y ?? 1.25);
    const pz = Array.isArray(worldPos) ? (worldPos[2] ?? 0) : (worldPos?.z ?? 0);
    const baseGroundY = py > 0.35 && py < 4.5 ? 0.0 : Math.max(0.0, py - 1.25);
    const floorY = baseGroundY + 0.03;

    const raw = String(elementType || "FIRE").trim().toUpperCase();
    let normElem = "FIRE";
    if (raw.includes("ICE") || raw.includes("FROST") || raw.includes("CRYO") || raw.includes("COLD") || raw.includes("WATER")) {
      normElem = "ICE";
    } else if (raw.includes("SHOCK") || raw.includes("LIGHTN") || raw.includes("ELEC") || raw.includes("VOLT")) {
      normElem = "SHOCK";
    } else if (raw.includes("POISON") || raw.includes("VENOM") || raw.includes("ACID") || raw.includes("TOXIC") || raw.includes("BIO")) {
      normElem = "POISON";
    } else if (raw.includes("LIGHT") || raw.includes("HOLY") || raw.includes("SOLAR") || raw.includes("SUN") || raw.includes("RADIANT")) {
      normElem = "LIGHT";
    } else if (raw.includes("DARK") || raw.includes("VOID") || raw.includes("SHADOW") || raw.includes("SPECTRUM") || raw.includes("DRAIN")) {
      normElem = "DARK";
    }

    const resisted = Boolean(isResisted);
    let spawnedCount = 0;
    const emitTagged = (p) => {
      p.isElementalHit = true;
      p.elementType = normElem;
      p.isResisted = resisted;
      this._emitParticle(p);
      spawnedCount++;
    };

    if (resisted) {
      // Muted slate-steel deflection puff + short dull ricochet sparks (`0` elemental flare or shockwave!)
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
        const spd = 0.65 + Math.random() * 1.15;
        emitTagged({
          x: px + (Math.random() - 0.5) * 0.08,
          y: py + (Math.random() - 0.5) * 0.08,
          z: pz + (Math.random() - 0.5) * 0.08,
          px, py, pz,
          vx: Math.cos(ang) * spd,
          vy: 0.35 + Math.random() * 0.85,
          vz: Math.sin(ang) * spd,
          gravity: 0.45,
          drag: 3.4,
          r: 0.52, g: 0.56, b: 0.63,
          alpha: 0.58,
          size: 0.068 + Math.random() * 0.036,
          bellFade: true,
          isResistedPuff: true,
          mode: 4,
          age: 0,
          maxLife: 0.26 + Math.random() * 0.14,
        });
      }
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2 + 0.25;
        const spd = 1.6 + Math.random() * 1.8;
        emitTagged({
          x: px, y: py, z: pz,
          px, py, pz,
          vx: Math.cos(ang) * spd,
          vy: 0.6 + Math.random() * 1.2,
          vz: Math.sin(ang) * spd,
          gravity: -7.5,
          drag: 2.6,
          r: 0.86, g: 0.91, b: 0.98,
          alpha: 0.64,
          size: 0.024 + Math.random() * 0.014,
          isResistedPuff: true,
          mode: 0,
          age: 0,
          maxLife: 0.16 + Math.random() * 0.10,
        });
      }
      return { elementType: normElem, isResisted: true, spawnedCount };
    }

    if (normElem === "FIRE") {
      // Molten embers (`mode: 4` buoyant swirl + `mode: 0` bouncing cinders + `mode: 2` heat lances)
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
        const spd = 2.2 + Math.random() * 3.8;
        emitTagged({
          x: px, y: py, z: pz,
          px, py, pz,
          vx: Math.cos(ang) * spd,
          vy: 1.4 + Math.random() * 2.8,
          vz: Math.sin(ang) * spd,
          floorY,
          bounce: 0.38,
          gravity: -7.6,
          drag: 1.6,
          r: 3.45, g: 1.38 + Math.random() * 0.85, b: 0.20,
          alpha: 0.96,
          size: 0.040 + Math.random() * 0.026,
          mode: 0,
          age: 0,
          maxLife: 0.34 + Math.random() * 0.22,
        });
      }
      for (let i = 0; i < 12; i++) {
        emitTagged({
          x: px + (Math.random() - 0.5) * 0.14,
          y: py + (Math.random() - 0.3) * 0.12,
          z: pz + (Math.random() - 0.5) * 0.14,
          px, py, pz,
          vx: (Math.random() - 0.5) * 1.2,
          vy: 1.5 + Math.random() * 1.8,
          vz: (Math.random() - 0.5) * 1.2,
          gravity: 1.65,
          drag: 1.2,
          swirlPhase: i * 0.6,
          swirlFreq: 4.8,
          swirlAmp: 0.32,
          r: 3.30, g: 1.65 + Math.random() * 0.55, b: 0.26,
          alpha: 0.92,
          size: 0.048 + Math.random() * 0.028,
          bellFade: true,
          mode: 4,
          age: 0,
          maxLife: 0.42 + Math.random() * 0.24,
        });
      }
    } else if (normElem === "ICE") {
      // Spinning diamond frost shards (`mode: 5`) + radial frost crystal lances (`mode: 2`)
      for (let i = 0; i < 14; i++) {
        const ang = (i / 14) * Math.PI * 2 + (Math.random() - 0.5) * 0.24;
        const spd = 1.8 + Math.random() * 2.8;
        emitTagged({
          x: px, y: py, z: pz,
          px, py, pz,
          vx: Math.cos(ang) * spd,
          vy: 1.8 + Math.random() * 2.2,
          vz: Math.sin(ang) * spd,
          floorY,
          bounce: 0.42,
          gravity: -9.2,
          drag: 0.85,
          spinPhase: i * 0.45,
          spinSpeed: (i % 2 === 0 ? 1 : -1) * 13.5,
          r: 1.05, g: 2.75, b: 3.55,
          alpha: 0.97,
          size: 0.056 + Math.random() * 0.026,
          mode: 5,
          age: 0,
          maxLife: 0.46 + Math.random() * 0.22,
        });
      }
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2;
        const len = 0.22 + Math.random() * 0.16;
        const dx = Math.cos(ang) * len;
        const dy = Math.sin(ang) * len * 0.88;
        emitTagged({
          x: px + dx, y: py + dy, z: pz,
          px, py, pz,
          vx: dx * 4.5, vy: dy * 4.2, vz: (Math.random() - 0.5) * 1.4,
          keepAnchorOrigin: true,
          ox: px, oy: py, oz: pz,
          gravity: 0.0,
          drag: 6.2,
          r: 1.25, g: 2.95, b: 3.65,
          alpha: 0.96,
          size: 0.082 + Math.random() * 0.028,
          mode: 2,
          age: 0,
          maxLife: 0.22 + Math.random() * 0.12,
        });
      }
    } else if (normElem === "SHOCK") {
      // Electric arc lances (`mode: 2` + mini 3D zig-zag `lightning_arc` construct)
      if (this.spellConstructs.length >= 10) this.spellConstructs.shift();
      this.spellConstructs.push({
        kind: "lightning_arc",
        spellId: "shock_hit",
        from: [px - 0.28, py + 0.26, pz + 0.12],
        to: [px + 0.28, py - 0.22, pz - 0.10],
        seed: Math.random() * 6.28,
        jitterAmp: 0.22,
        r: 1.95, g: 2.65, b: 3.75,
        age: 0,
        maxLife: 0.20,
      });
      for (let i = 0; i < 18; i++) {
        const ang = (i / 18) * Math.PI * 2 + (Math.random() - 0.5) * 0.42;
        const len = 0.24 + Math.random() * 0.22;
        const dx = Math.cos(ang) * len;
        const dy = Math.sin(ang) * len;
        const dz = (Math.random() - 0.5) * 0.24;
        emitTagged({
          x: px + dx, y: py + dy, z: pz + dz,
          px, py, pz,
          vx: dx * 8.5, vy: dy * 8.5, vz: dz * 6.0,
          keepAnchorOrigin: true,
          ox: px, oy: py, oz: pz,
          gravity: 0.0,
          drag: 8.0,
          r: i % 2 === 0 ? 1.85 : 2.35,
          g: i % 2 === 0 ? 2.55 : 1.95,
          b: 3.80,
          alpha: 0.98,
          size: 0.076 + Math.random() * 0.034,
          mode: 2,
          age: 0,
          maxLife: 0.14 + Math.random() * 0.10,
        });
      }
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + 0.35;
        const spd = 2.6 + Math.random() * 3.2;
        emitTagged({
          x: px, y: py, z: pz,
          px, py, pz,
          vx: Math.cos(ang) * spd,
          vy: 1.4 + Math.random() * 2.2,
          vz: Math.sin(ang) * spd,
          floorY,
          bounce: 0.48,
          gravity: -9.5,
          drag: 1.5,
          r: 2.15, g: 2.65, b: 3.85,
          alpha: 0.96,
          size: 0.034 + Math.random() * 0.020,
          mode: 0,
          age: 0,
          maxLife: 0.24 + Math.random() * 0.16,
        });
      }
    } else if (normElem === "POISON") {
      // Emerald acid droplets (`mode: 1` / `mode: 0` heavy splash) + toxic miasma vapor (`mode: 4`)
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
        const spd = 1.6 + Math.random() * 3.1;
        emitTagged({
          x: px, y: py, z: pz,
          px, py, pz,
          vx: Math.cos(ang) * spd,
          vy: 1.2 + Math.random() * 2.4,
          vz: Math.sin(ang) * spd,
          floorY,
          bounce: 0.22,
          gravity: -8.8,
          drag: 1.8,
          r: 0.58 + Math.random() * 0.45,
          g: 3.25,
          b: 0.52,
          alpha: 0.94,
          size: 0.048 + Math.random() * 0.032,
          mode: i % 2 === 0 ? 1 : 0,
          age: 0,
          maxLife: 0.36 + Math.random() * 0.20,
        });
      }
      for (let i = 0; i < 10; i++) {
        emitTagged({
          x: px + (Math.random() - 0.5) * 0.16,
          y: py + (Math.random() - 0.5) * 0.14,
          z: pz + (Math.random() - 0.5) * 0.16,
          px, py, pz,
          vx: (Math.random() - 0.5) * 1.1,
          vy: 0.65 + Math.random() * 0.95,
          vz: (Math.random() - 0.5) * 1.1,
          gravity: 0.55,
          drag: 2.4,
          r: 0.65, g: 2.75, b: 0.68,
          alpha: 0.78,
          size: 0.095 + Math.random() * 0.048,
          bellFade: true,
          mode: 4,
          age: 0,
          maxLife: 0.44 + Math.random() * 0.22,
        });
      }
    } else if (normElem === "LIGHT") {
      // Solar gold flare (`mode: 2` sunbeam corona + ascending golden motes `mode: 4`)
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2;
        const len = 0.25 + (i % 2) * 0.14;
        const dx = Math.cos(ang) * len;
        const dy = Math.sin(ang) * len;
        emitTagged({
          x: px + dx, y: py + dy, z: pz,
          px, py, pz,
          vx: dx * 4.8, vy: dy * 4.8, vz: (Math.random() - 0.5) * 1.2,
          keepAnchorOrigin: true,
          ox: px, oy: py, oz: pz,
          gravity: 0.0,
          drag: 6.5,
          r: 3.65, g: 3.30, b: 1.85,
          alpha: 0.98,
          size: 0.088 + (i % 2) * 0.028,
          mode: 2,
          age: 0,
          maxLife: 0.22 + Math.random() * 0.12,
        });
      }
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2 + 0.15;
        emitTagged({
          x: px + Math.cos(ang) * 0.12,
          y: py + (Math.random() - 0.4) * 0.12,
          z: pz + Math.sin(ang) * 0.12,
          px, py, pz,
          vx: Math.cos(ang) * 1.4,
          vy: 1.35 + Math.random() * 1.65,
          vz: Math.sin(ang) * 1.4,
          gravity: 1.15,
          drag: 1.5,
          r: 3.55, g: 3.15, b: 1.55,
          alpha: 0.94,
          size: 0.046 + Math.random() * 0.024,
          bellFade: true,
          mode: 4,
          age: 0,
          maxLife: 0.38 + Math.random() * 0.20,
        });
      }
    } else {
      // `DARK`: Violet-void imploding/whirling sparks (`mode: 4` & `mode: 5` amethyst shards)
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2;
        const r0 = 0.34 + Math.random() * 0.22;
        const sx = px + Math.cos(ang) * r0;
        const sy = py + Math.sin(ang) * r0 * 0.85;
        const sz = pz + (Math.random() - 0.5) * 0.24;
        emitTagged({
          x: sx, y: sy, z: sz,
          px: sx, py: sy, pz: sz,
          vx: (px - sx) * 4.2 - Math.sin(ang) * 1.6,
          vy: (py - sy) * 4.2 + Math.cos(ang) * 1.2,
          vz: (pz - sz) * 3.6,
          gravity: 0.0,
          drag: 2.2,
          r: 2.65, g: 0.72, b: 3.45,
          alpha: 0.95,
          size: 0.054 + Math.random() * 0.028,
          bellFade: true,
          mode: i % 3 === 0 ? 5 : 4,
          spinPhase: i * 0.5,
          spinSpeed: 12.5,
          age: 0,
          maxLife: 0.32 + Math.random() * 0.16,
        });
      }
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2 + 0.3;
        const len = 0.22 + Math.random() * 0.16;
        emitTagged({
          x: px + Math.cos(ang) * len,
          y: py + Math.sin(ang) * len,
          z: pz,
          px, py, pz,
          vx: Math.cos(ang) * 3.6,
          vy: Math.sin(ang) * 3.6,
          vz: (Math.random() - 0.5) * 1.5,
          keepAnchorOrigin: true,
          ox: px, oy: py, oz: pz,
          gravity: 0.0,
          drag: 6.4,
          r: 2.85, g: 0.95, b: 3.65,
          alpha: 0.96,
          size: 0.072 + Math.random() * 0.026,
          mode: 2,
          age: 0,
          maxLife: 0.20 + Math.random() * 0.12,
        });
      }
    }

    return { elementType: normElem, isResisted: false, spawnedCount };
  }

  /**
   * Spawns bespoke 3D choreography for all 8 canonical IB1 Magic Spells:
   *   - `fire`:   blazing meteor spiral (`casterPos -> targetPos`) + molten cinder explosion
   *   - `ice`:    360° crystalline frost-shard lance ring + faceted ice diamonds
   *   - `shock`:  3D zig-zagging arc-lightning bolts (`casterPos -> targetPos`) + ground sparks
   *   - `poison`: billowing toxic emerald/chartreuse miasma clouds + venom droplets
   *   - `light`:  vertical solar pillar beam + elevated & ground gold halos
   *   - `dark`:   purple-obsidian 3D void singularity implosion
   *   - `heal`:   rising emerald-gold intertwined double-helix around Siris (`casterPos`)
   *   - `shield`: 3D hexagonal Aegis ward dome flash + orbiting ward prisms around Siris (`casterPos`)
   */
  spawnSpellCastEffect(spellId = "fire", casterPos = [0, 1.1, 1.15], targetPos = [0, 1.25, -1.10]) {
    const raw = String(spellId || "fire").toLowerCase().replace(/^(magic_cast_|spell_|magic_)/, "");
    const id = ["fire", "ice", "shock", "poison", "light", "dark", "heal", "shield"].includes(raw)
      ? raw
      : raw.includes("lightn") || raw.includes("elec")
        ? "shock"
        : raw.includes("frost") || raw.includes("water")
          ? "ice"
          : raw.includes("holy")
            ? "light"
            : raw.includes("void") || raw.includes("drain")
              ? "dark"
              : raw.includes("ward")
                ? "shield"
                : "fire";

    const cx = casterPos?.[0] ?? 0;
    const cy = casterPos?.[1] ?? 1.1;
    const cz = casterPos?.[2] ?? 1.15;
    const tx = targetPos?.[0] ?? 0;
    const ty = targetPos?.[1] ?? 1.25;
    const tz = targetPos?.[2] ?? -1.10;
    const cFloorY = cy > 0.35 && cy < 4.5 ? 0.0 : cy;
    const tFloorY = ty > 0.35 && ty < 4.5 ? 0.0 : ty;

    const pushConstruct = (c) => {
      if (this.spellConstructs.length >= 10) this.spellConstructs.shift();
      this.spellConstructs.push(c);
    };

    if (id === "fire") {
      pushConstruct({
        kind: "meteor_core",
        spellId: "fire",
        from: [cx, cy + 0.45, cz],
        to: [tx, ty, tz],
        r: 3.3, g: 1.35, b: 0.22,
        age: 0,
        maxLife: 0.38,
      });
      // Spiraling meteor trail from caster -> target + explosive cinder burst
      for (let i = 0; i < 16; i++) {
        const u = i / 15;
        const ang = u * Math.PI * 4.5;
        const rad = (1.0 - u) * 0.38 + 0.06;
        const sx = cx + (tx - cx) * u + Math.cos(ang) * rad;
        const sy = cy + 0.4 * (1 - u) + (ty - cy) * u + Math.sin(ang) * rad * 0.7;
        const sz = cz + (tz - cz) * u;
        this._emitParticle({
          x: sx, y: sy, z: sz,
          px: sx, py: sy, pz: sz,
          vx: (tx - cx) * 2.2 - Math.sin(ang) * 1.4,
          vy: (ty - cy) * 1.8 + 0.65,
          vz: (tz - cz) * 2.2 + Math.cos(ang) * 1.4,
          gravity: 1.4,
          drag: 3.2,
          r: 3.3, g: 1.55 + Math.random() * 0.65, b: 0.25,
          alpha: 0.95,
          size: 0.075 + (1 - u) * 0.045,
          bellFade: true,
          spellId: "fire",
          mode: 4,
          age: 0,
          maxLife: 0.34 + Math.random() * 0.18,
        });
      }
      for (let i = 0; i < 26; i++) {
        const ang = (i / 26) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
        const spd = 2.6 + Math.random() * 4.8;
        this._emitParticle({
          x: tx, y: ty, z: tz,
          px: tx, py: ty, pz: tz,
          vx: Math.cos(ang) * spd,
          vy: 1.4 + Math.random() * 3.8,
          vz: Math.sin(ang) * spd,
          floorY: tFloorY + 0.03,
          bounce: 0.38,
          gravity: -7.8,
          drag: 1.6,
          r: 3.4, g: 1.35 + Math.random() * 0.9, b: 0.22,
          alpha: 0.98,
          size: 0.048 + Math.random() * 0.032,
          spellId: "fire",
          mode: i % 3 === 0 ? 5 : 0,
          spinPhase: i * 0.5,
          spinSpeed: 11.0,
          age: 0,
          maxLife: 0.48 + Math.random() * 0.28,
        });
      }
      this.spawnGroundShockwave([tx, tFloorY, tz], { radius: 1.75, color: "#FF5A1F", count: 16, groundY: tFloorY, duration: 0.42 });
      return;
    }

    if (id === "ice") {
      pushConstruct({
        kind: "frost_crown",
        spellId: "ice",
        pos: [tx, tFloorY + 0.45, tz],
        r: 0.65, g: 2.40, b: 3.35,
        age: 0,
        maxLife: 0.52,
      });
      // 18 Crystalline Frost-Shard Lances erupting in a 360deg glacial ring around Titan
      for (let i = 0; i < 18; i++) {
        const ang = (i / 18) * Math.PI * 2;
        const r0 = 0.58 + (i % 2) * 0.18;
        const ox = tx + Math.cos(ang) * r0;
        const oy = tFloorY + 0.08;
        const oz = tz + Math.sin(ang) * r0;
        const dx = Math.cos(ang) * 0.26;
        const dy = 0.42 + (i % 3) * 0.12;
        const dz = Math.sin(ang) * 0.26;
        this._emitParticle({
          x: ox + dx, y: oy + dy, z: oz + dz,
          px: ox, py: oy, pz: oz,
          vx: dx * 2.8, vy: dy * 2.6, vz: dz * 2.8,
          keepAnchorOrigin: true,
          ox, oy, oz,
          gravity: 0.0,
          drag: 5.5,
          r: 0.85, g: 2.55, b: 3.45,
          alpha: 0.98,
          size: 0.11 + (i % 2) * 0.03,
          spellId: "ice",
          mode: 2,
          age: 0,
          maxLife: 0.42 + Math.random() * 0.16,
        });
      }
      for (let i = 0; i < 14; i++) {
        const ang = (i / 14) * Math.PI * 2 + 0.2;
        this._emitParticle({
          x: tx, y: ty, z: tz,
          px: tx, py: ty, pz: tz,
          vx: Math.cos(ang) * (1.5 + Math.random() * 1.8),
          vy: 2.2 + Math.random() * 2.0,
          vz: Math.sin(ang) * (1.5 + Math.random() * 1.8),
          floorY: tFloorY + 0.03,
          bounce: 0.40,
          gravity: -9.8,
          drag: 0.9,
          spinPhase: i,
          spinSpeed: 12.0,
          r: 1.15, g: 2.75, b: 3.45,
          alpha: 0.96,
          size: 0.055 + Math.random() * 0.022,
          spellId: "ice",
          mode: 5,
          age: 0,
          maxLife: 0.56 + Math.random() * 0.24,
        });
      }
      this.spawnGroundShockwave([tx, tFloorY, tz], { radius: 1.68, color: "#55DCFF", count: 16, groundY: tFloorY, duration: 0.44 });
      return;
    }

    if (id === "shock") {
      // 3 Zig-Zagging 3D Arc-Lightning Bolts bridging casterPos -> targetPos!
      for (let b = 0; b < 3; b++) {
        pushConstruct({
          kind: "lightning_arc",
          spellId: "shock",
          from: [cx, cy + 0.15, cz],
          to: [tx, ty + (b - 1) * 0.16, tz],
          seed: b * 2.17 + 0.5,
          jitterAmp: b === 0 ? 0.24 : 0.34,
          r: b === 0 ? 2.2 : 0.95,
          g: 2.75,
          b: 3.55,
          age: 0,
          maxLife: 0.36 + b * 0.04,
        });
      }
      // High-voltage electric lances at impact + ground arc sparks
      for (let i = 0; i < 18; i++) {
        const ang = (i / 18) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
        const len = 0.28 + Math.random() * 0.22;
        const dx = Math.cos(ang) * len;
        const dy = Math.sin(ang) * len;
        const dz = (Math.random() - 0.5) * 0.28;
        this._emitParticle({
          x: tx + dx, y: ty + dy, z: tz + dz,
          px: tx, py: ty, pz: tz,
          vx: dx * 4.5, vy: dy * 4.5, vz: dz * 3.5,
          keepAnchorOrigin: true,
          ox: tx, oy: ty, oz: tz,
          gravity: 0.0,
          drag: 7.5,
          r: 1.55, g: 2.85, b: 3.6,
          alpha: 0.99,
          size: 0.09 + Math.random() * 0.04,
          spellId: "shock",
          mode: 2,
          age: 0,
          maxLife: 0.24 + Math.random() * 0.14,
        });
      }
      this.spawnGroundShockwave([tx, tFloorY, tz], { radius: 1.65, color: "#44CCFF", count: 22, groundY: tFloorY, duration: 0.38 });
      return;
    }

    if (id === "poison") {
      // Billowing toxic emerald-chartreuse miasma clouds + venom droplets
      for (let i = 0; i < 26; i++) {
        const ang = (i / 26) * Math.PI * 2 + Math.random() * 0.3;
        const rad = 0.12 + Math.random() * 0.52;
        const acidTone = i % 2 === 0;
        this._emitParticle({
          x: tx + Math.cos(ang) * rad,
          y: tFloorY + 0.35 + Math.random() * 1.15,
          z: tz + Math.sin(ang) * rad,
          px: tx, py: ty, pz: tz,
          vx: Math.cos(ang) * (0.45 + Math.random() * 0.75),
          vy: 0.48 + Math.random() * 0.95,
          vz: Math.sin(ang) * (0.45 + Math.random() * 0.75),
          gravity: 0.18,
          drag: 1.35,
          swirlPhase: ang,
          swirlFreq: 2.6 + Math.random() * 1.8,
          swirlAmp: 0.48 + Math.random() * 0.32,
          r: acidTone ? 1.15 : 0.32,
          g: acidTone ? 3.15 : 2.65,
          b: acidTone ? 0.22 : 0.55,
          alpha: 0.88,
          size: 0.115 + Math.random() * 0.075,
          bellFade: true,
          spellId: "poison",
          mode: 4,
          age: 0,
          maxLife: 0.82 + Math.random() * 0.48,
        });
      }
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2;
        const spd = 1.4 + Math.random() * 1.8;
        this._emitParticle({
          x: tx, y: ty, z: tz,
          px: tx, py: ty, pz: tz,
          vx: Math.cos(ang) * spd,
          vy: 2.0 + Math.random() * 1.8,
          vz: Math.sin(ang) * spd,
          floorY: tFloorY + 0.03,
          bounce: 0.32,
          gravity: -9.8,
          drag: 1.1,
          spinPhase: i,
          spinSpeed: 8.0,
          r: 0.95, g: 3.10, b: 0.25,
          alpha: 0.95,
          size: 0.048 + Math.random() * 0.020,
          spellId: "poison",
          mode: 5,
          age: 0,
          maxLife: 0.62 + Math.random() * 0.25,
        });
      }
      this.spawnGroundShockwave([tx, tFloorY, tz], { radius: 1.55, color: "#76FF03", count: 14, groundY: tFloorY, duration: 0.46 });
      return;
    }

    if (id === "light") {
      // Vertical 3D Solar Pillar Beam + Elevated Crown Halo + Ascending Golden Motes
      pushConstruct({
        kind: "solar_pillar",
        spellId: "light",
        pos: [tx, tFloorY, tz],
        r: 3.25, g: 2.85, b: 1.45,
        age: 0,
        maxLife: 0.56,
      });
      if (this.shockwaves.length >= 6) this.shockwaves.shift();
      this.shockwaves.push({
        x: tx,
        y: ty + 0.72,
        z: tz,
        maxRadius: 1.28,
        r: 3.15, g: 2.65, b: 1.15,
        age: 0,
        maxLife: 0.50,
      });
      for (let i = 0; i < 24; i++) {
        const ang = (i / 24) * Math.PI * 2;
        const rad = 0.15 + Math.random() * 0.55;
        this._emitParticle({
          x: tx + Math.cos(ang) * rad,
          y: tFloorY + 0.12 + Math.random() * 2.2,
          z: tz + Math.sin(ang) * rad,
          px: tx + Math.cos(ang) * rad,
          py: tFloorY + 0.05,
          pz: tz + Math.sin(ang) * rad,
          vx: Math.cos(ang) * 0.35,
          vy: 2.6 + Math.random() * 2.8,
          vz: Math.sin(ang) * 0.35,
          gravity: 2.4,
          drag: 1.2,
          r: 3.4, g: 3.05, b: 1.75,
          alpha: 0.96,
          size: 0.052 + Math.random() * 0.036,
          bellFade: true,
          spellId: "light",
          mode: i % 2 === 0 ? 0 : 4,
          age: 0,
          maxLife: 0.52 + Math.random() * 0.28,
        });
      }
      this.spawnGroundShockwave([tx, tFloorY, tz], { radius: 1.75, color: "#FFE066", count: 18, groundY: tFloorY, duration: 0.46 });
      return;
    }

    if (id === "dark") {
      // Purple-Obsidian 3D Void Singularity Implosion (shell particles suck INWARD into targetPos!)
      pushConstruct({
        kind: "void_sphere",
        spellId: "dark",
        pos: [tx, ty, tz],
        r: 2.15, g: 0.42, b: 3.35,
        age: 0,
        maxLife: 0.48,
      });
      for (let i = 0; i < 28; i++) {
        const phi = Math.acos(1.0 - (2.0 * (i + 0.5)) / 28);
        const theta = Math.PI * (1.0 + Math.sqrt(5.0)) * i;
        const rShell = 1.35 + (i % 3) * 0.18;
        const dx = Math.sin(phi) * Math.cos(theta);
        const dy = Math.cos(phi) * 0.82;
        const dz = Math.sin(phi) * Math.sin(theta);
        const sx = tx + dx * rShell;
        const sy = Math.max(tFloorY + 0.08, ty + dy * rShell);
        const sz = tz + dz * rShell;
        const inSpd = 3.8 + (i % 4) * 0.45;
        this._emitParticle({
          x: sx, y: sy, z: sz,
          px: sx + dx * 0.18, py: sy + dy * 0.18, pz: sz + dz * 0.18,
          vx: -dx * inSpd,
          vy: (ty - sy) * 2.85,
          vz: -dz * inSpd,
          gravity: 0.0,
          drag: 0.35,
          r: i % 3 === 0 ? 0.55 : 2.35,
          g: i % 3 === 0 ? 0.18 : 0.45,
          b: 3.45,
          alpha: 0.96,
          size: 0.068 + (i % 2) * 0.032,
          bellFade: true,
          spellId: "dark",
          isImploding: true,
          mode: i % 2 === 0 ? 0 : 4,
          age: 0,
          maxLife: 0.38 + (i % 3) * 0.05,
        });
      }
      this.spawnGroundShockwave([tx, tFloorY, tz], { radius: 1.58, color: "#B042FF", count: 16, groundY: tFloorY, duration: 0.44 });
      return;
    }

    if (id === "heal") {
      // Rising Intertwined Emerald & Champagne-Gold Double-Helix around Siris (casterPos)!
      for (let i = 0; i < 30; i++) {
        const strand = i % 2; // 0 = emerald, 1 = gold
        const hIdx = Math.floor(i / 2);
        const baseAng = (hIdx / 15) * Math.PI * 2.4 + (strand === 1 ? Math.PI : 0.0);
        const rad = 0.56;
        const y0 = cFloorY + 0.08 + (hIdx / 15) * 0.85;
        const hx = cx + Math.cos(baseAng) * rad;
        const hz = cz + Math.sin(baseAng) * rad;
        this._emitParticle({
          x: hx, y: y0, z: hz,
          px: hx, py: y0, pz: hz,
          vx: 0.0,
          vy: 1.85 + (hIdx / 15) * 0.45,
          vz: 0.0,
          gravity: 0.25,
          drag: 0.25,
          helixCenterX: cx,
          helixCenterZ: cz,
          helixRadius: rad,
          helixAngle: baseAng,
          helixOmega: 6.4,
          r: strand === 0 ? 0.28 : 3.05,
          g: strand === 0 ? 3.20 : 2.45,
          b: strand === 0 ? 1.25 : 0.68,
          alpha: 0.96,
          size: 0.058 + (strand === 0 ? 0.015 : 0.008),
          bellFade: true,
          spellId: "heal",
          helixStrand: strand,
          mode: strand === 0 ? 4 : 5,
          spinPhase: baseAng,
          spinSpeed: 9.0,
          age: 0,
          maxLife: 0.72 + (1 - hIdx / 15) * 0.25,
        });
      }
      this.spawnGroundShockwave([cx, cFloorY, cz], { radius: 1.28, color: "#28F088", count: 12, groundY: cFloorY, duration: 0.44 });
      return;
    }

    // `shield`: 3D Hexagonal Aegis Ward Dome Flash + Orbiting Cyan-Silver Ward Prisms around Siris (`casterPos`)!
    pushConstruct({
      kind: "hex_ward",
      spellId: "shield",
      pos: [cx, cFloorY + 0.92, cz],
      r: 0.35, g: 2.75, b: 3.45,
      age: 0,
      maxLife: 0.62,
    });
    for (let i = 0; i < 20; i++) {
      const ang = (i / 20) * Math.PI * 2;
      const rad = 0.72;
      const y0 = cFloorY + 0.28 + (i % 5) * 0.32;
      const wx = cx + Math.cos(ang) * rad;
      const wz = cz + Math.sin(ang) * rad;
      this._emitParticle({
        x: wx, y: y0, z: wz,
        px: wx, py: y0, pz: wz,
        vx: 0.0,
        vy: 0.45,
        vz: 0.0,
        gravity: 0.0,
        drag: 0.5,
        helixCenterX: cx,
        helixCenterZ: cz,
        helixRadius: rad,
        helixAngle: ang,
        helixOmega: 4.8,
        spinPhase: ang,
        spinSpeed: 10.5,
        r: i % 3 === 0 ? 2.6 : 0.38,
        g: 2.85,
        b: 3.45,
        alpha: 0.96,
        size: 0.056,
        bellFade: true,
        spellId: "shield",
        mode: 5,
        age: 0,
        maxLife: 0.60,
      });
    }
    this.spawnGroundShockwave([cx, cFloorY, cz], { radius: 1.38, color: "#00E5FF", count: 14, groundY: cFloorY, duration: 0.44 });
  }

  /**
   * Spawns an expanding radial ground shockwave ring + skimming stone-spark & dust burst on `y = 0.03m`
   * for `Combo_Finish_Mega/Ultra`, `Super_Strike`, and Giant heavy slams.
   */
  spawnGroundShockwave(pos = [0, 0, 0], { radius = 1.85, color = null, count = 32, groundY = null, duration = 0.42, clashPlane = false } = {}) {
    const px = pos?.[0] ?? 0;
    const rawY = pos?.[1] ?? 0;
    const pz = pos?.[2] ?? 0;
    const isClashPlane = Boolean(clashPlane);
    const floorY = groundY != null ? groundY : (rawY > 0.45 && rawY < 4.5 ? 0.0 : rawY);
    const yRing = isClashPlane ? rawY : floorY + 0.03;
    const maxR = Math.max(0.4, Number(radius) || 1.85);
    const rawCount = Number(count);
    const nTotal = Number.isFinite(rawCount) && rawCount <= 0
      ? 0
      : Math.max(8, Math.min(96, Math.round(rawCount || 32)));

    let cr = 2.35, cg = 1.72, cb = 0.82;
    if (Array.isArray(color) && color.length >= 3) {
      const cMax = Math.max(color[0], color[1], color[2], 0.001);
      const scale = cMax <= 1.05 ? 2.4 : 1.0;
      cr = color[0] * scale;
      cg = color[1] * scale;
      cb = color[2] * scale;
    } else if (typeof color === "string") {
      if (color.startsWith("#") && (color.length === 7 || color.length === 4)) {
        const hex = color.length === 4
          ? `#${color[1]}${color[1]}${color[2]}${color[2]}${color[3]}${color[3]}`
          : color;
        cr = (parseInt(hex.slice(1, 3), 16) / 255) * 2.5;
        cg = (parseInt(hex.slice(3, 5), 16) / 255) * 2.5;
        cb = (parseInt(hex.slice(5, 7), 16) / 255) * 2.5;
      } else {
        const pal = TRAIL_PALETTES[resolveTrailPaletteKey(color)] || TRAIL_PALETTES.physical;
        cr = pal.edge[0] * 2.4;
        cg = pal.edge[1] * 2.4;
        cb = pal.edge[2] * 2.4;
      }
    }

    if (this.shockwaves.length >= 10) {
      this.shockwaves.shift();
    }
    const waveEntry = {
      x: px,
      y: yRing,
      z: pz,
      maxRadius: maxR,
      r: cr,
      g: cg,
      b: cb,
      clashPlane: isClashPlane,
      age: 0,
      maxLife: Math.max(0.16, duration),
    };
    this.shockwaves.push(waveEntry);
    if (nTotal <= 0) return waveEntry;

    const sparkCount = Math.ceil(nTotal * 0.58);
    const dustCount = nTotal - sparkCount;

    // 1. Low-skimming radial stone/steel sparks hugging y = 0.03m
    for (let i = 0; i < sparkCount; i++) {
      const ang = (i / sparkCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.22;
      const spd = (maxR * 2.8) * (0.75 + Math.random() * 0.55);
      const r0 = 0.14 + Math.random() * 0.10;
      const sx = px + Math.cos(ang) * r0;
      const sz = pz + Math.sin(ang) * r0;
      this._emitParticle({
        x: sx, y: yRing + 0.01, z: sz,
        px: px, py: yRing, pz: pz,
        vx: Math.cos(ang) * spd,
        vy: 0.35 + Math.random() * 0.85,
        vz: Math.sin(ang) * spd,
        floorY: yRing,
        gravity: -4.2,
        drag: 3.8,
        r: cr * 1.15,
        g: cg * 1.10,
        b: cb * 0.95,
        alpha: 0.96,
        size: 0.038 + Math.random() * 0.026,
        mode: 0,
        age: 0,
        maxLife: 0.24 + Math.random() * 0.16,
      });
    }

    // 2. Expanding radial stone-dust / shock-glow puffs on y = 0.03m
    for (let i = 0; i < dustCount; i++) {
      const ang = (i / Math.max(1, dustCount)) * Math.PI * 2 + (Math.random() - 0.5) * 0.30;
      const spd = (maxR * 1.9) * (0.70 + Math.random() * 0.45);
      const sx = px + Math.cos(ang) * 0.18;
      const sz = pz + Math.sin(ang) * 0.18;
      this._emitParticle({
        x: sx, y: yRing + 0.02, z: sz,
        px: sx, py: yRing + 0.02, pz: sz,
        vx: Math.cos(ang) * spd,
        vy: 0.22 + Math.random() * 0.42,
        vz: Math.sin(ang) * spd,
        floorY: yRing,
        gravity: -0.6,
        drag: 3.4,
        r: cr * 0.65 + 0.42,
        g: cg * 0.65 + 0.38,
        b: cb * 0.65 + 0.32,
        alpha: 0.72,
        size: 0.085 + Math.random() * 0.055,
        bellFade: true,
        mode: 4,
        age: 0,
        maxLife: 0.30 + Math.random() * 0.16,
      });
    }
  }

  /**
   * Spawns a 3D interactive loot fountain (`kind`: `'gold'` | `'chest'` | `'potion'` | `'key'`)
   * launching gleaming spinning gold coins / faceted gems on `-9.8 m/s^2` ballistic bounce arcs
   * or buoyant swirling emerald healing motes when opening chests & collecting world pickups!
   */
  spawnLootFountain(pos = [0, 0, 0], kind = "gold", options = {}) {
    const px = Array.isArray(pos) ? (pos[0] ?? 0) : (pos?.x ?? 0);
    const rawY = Array.isArray(pos) ? (pos[1] ?? 0) : (pos?.y ?? 0);
    const pz = Array.isArray(pos) ? (pos[2] ?? 0) : (pos?.z ?? 0);
    const floorY = (options.groundY != null ? options.groundY : rawY) + 0.03;
    const rawKind = String(kind || "gold").toLowerCase();
    const normKind = rawKind.includes("chest") || rawKind.includes("ornate") || rawKind.includes("wooden")
      ? "chest"
      : rawKind.includes("potion") || rawKind.includes("vial") || rawKind.includes("heal")
        ? "potion"
        : rawKind.includes("key")
          ? "key"
          : "gold";
    const sy = rawY + (normKind === "chest" ? 0.44 : 0.24);

    if (normKind === "potion") {
      // Buoyant swirling emerald healing motes + crystalline -9.8g elixir droplets
      for (let i = 0; i < 18; i++) {
        const ang = (i / 18) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
        const rad = 0.06 + Math.random() * 0.18;
        const brightMint = i % 3 === 0;
        this._emitParticle({
          x: px + Math.cos(ang) * rad,
          y: sy + Math.random() * 0.16,
          z: pz + Math.sin(ang) * rad,
          px: px + Math.cos(ang) * rad,
          py: sy,
          pz: pz + Math.sin(ang) * rad,
          vx: Math.cos(ang) * (0.35 + Math.random() * 0.55),
          vy: 1.35 + Math.random() * 1.65,
          vz: Math.sin(ang) * (0.35 + Math.random() * 0.55),
          gravity: 0.32,
          drag: 0.85,
          swirlPhase: ang,
          swirlFreq: 3.8 + Math.random() * 2.4,
          swirlAmp: 0.42 + Math.random() * 0.28,
          r: brightMint ? 0.85 : 0.24,
          g: brightMint ? 3.20 : 2.85,
          b: brightMint ? 1.75 : 1.05,
          alpha: 0.94,
          size: 0.036 + Math.random() * 0.028,
          bellFade: true,
          lootKind: "potion",
          mode: 4,
          age: 0,
          maxLife: 0.78 + Math.random() * 0.45,
        });
      }
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + Math.random() * 0.3;
        const hSpd = 0.85 + Math.random() * 0.95;
        this._emitParticle({
          x: px, y: sy, z: pz,
          px: px, py: sy, pz: pz,
          vx: Math.cos(ang) * hSpd,
          vy: 2.5 + Math.random() * 1.4,
          vz: Math.sin(ang) * hSpd,
          floorY,
          bounce: 0.34,
          gravity: -9.8,
          drag: 0.75,
          spinPhase: Math.random() * Math.PI * 2,
          spinSpeed: 8.5 + Math.random() * 6.0,
          r: 0.45, g: 3.05, b: 1.35,
          alpha: 0.96,
          size: 0.042 + Math.random() * 0.018,
          lootKind: "potion",
          mode: 5,
          age: 0,
          maxLife: 0.72 + Math.random() * 0.28,
        });
      }
      this.spawnGroundShockwave([px, floorY - 0.03, pz], {
        radius: 0.95,
        color: "#22EE88",
        count: 8,
        groundY: floorY - 0.03,
        duration: 0.36,
      });
      return;
    }

    const coinCount = normKind === "chest" ? 22 : normKind === "key" ? 14 : 16;
    const gemCount = normKind === "chest" ? 8 : normKind === "key" ? 8 : 0;
    const sparkCount = normKind === "chest" ? 10 : 8;

    // 1. Spinning 24k Gold Coins on `-9.8 m/s^2` ballistic bounce arcs!
    for (let i = 0; i < coinCount; i++) {
      const ang = (i / coinCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.32;
      const hSpd = (normKind === "chest" ? 1.25 : 0.95) + Math.random() * 1.35;
      const vy = (normKind === "chest" ? 3.55 : 2.95) + Math.random() * 1.85;
      this._emitParticle({
        x: px + Math.cos(ang) * 0.08,
        y: sy,
        z: pz + Math.sin(ang) * 0.08,
        px, py: sy, pz,
        vx: Math.cos(ang) * hSpd,
        vy,
        vz: Math.sin(ang) * hSpd,
        floorY,
        bounce: 0.44,
        gravity: -9.8,
        drag: 0.65,
        spinPhase: Math.random() * Math.PI * 2,
        spinSpeed: 10.0 + Math.random() * 8.0,
        r: 2.95,
        g: 2.22 + Math.random() * 0.35,
        b: 0.52 + Math.random() * 0.25,
        alpha: 0.98,
        size: 0.052 + Math.random() * 0.024,
        lootKind: normKind,
        mode: 5,
        age: 0,
        maxLife: 0.82 + Math.random() * 0.36,
      });
    }

    // 2. Faceted Aegis-Cyan / Ruby / Emerald Gems (Chests & Skeleton Keys)
    const gemPalettes = normKind === "key"
      ? [[0.35, 2.65, 3.25], [2.95, 2.35, 0.72]]
      : [[0.35, 2.65, 3.25], [3.10, 0.55, 0.95], [0.45, 2.95, 1.25]];
    for (let i = 0; i < gemCount; i++) {
      const ang = (i / gemCount) * Math.PI * 2 + 0.25;
      const hSpd = 1.05 + Math.random() * 1.25;
      const gp = gemPalettes[i % gemPalettes.length];
      this._emitParticle({
        x: px, y: sy + 0.05, z: pz,
        px, py: sy, pz,
        vx: Math.cos(ang) * hSpd,
        vy: 3.85 + Math.random() * 1.75,
        vz: Math.sin(ang) * hSpd,
        floorY,
        bounce: 0.48,
        gravity: -9.8,
        drag: 0.58,
        spinPhase: Math.random() * Math.PI * 2,
        spinSpeed: 12.0 + Math.random() * 7.0,
        r: gp[0], g: gp[1], b: gp[2],
        alpha: 0.99,
        size: 0.058 + Math.random() * 0.022,
        lootKind: normKind,
        mode: 5,
        age: 0,
        maxLife: 0.88 + Math.random() * 0.34,
      });
    }

    // 3. Celebratory Golden / Cyan Glint Sparks
    for (let i = 0; i < sparkCount; i++) {
      const ang = (i / sparkCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.28;
      const spd = 2.2 + Math.random() * 2.4;
      const isKey = normKind === "key";
      this._emitParticle({
        x: px, y: sy + 0.06, z: pz,
        px, py: sy + 0.06, pz,
        vx: Math.cos(ang) * spd,
        vy: 2.6 + Math.random() * 2.2,
        vz: Math.sin(ang) * spd,
        floorY,
        gravity: -9.8,
        drag: 1.6,
        r: isKey ? 1.25 : 3.0,
        g: isKey ? 2.75 : 2.45,
        b: isKey ? 3.25 : 1.05,
        alpha: 0.95,
        size: 0.036 + Math.random() * 0.020,
        lootKind: normKind,
        mode: 0,
        age: 0,
        maxLife: 0.42 + Math.random() * 0.24,
      });
    }

    this.spawnGroundShockwave([px, floorY - 0.03, pz], {
      radius: normKind === "chest" ? 1.35 : 1.05,
      color: normKind === "key" ? "#00D8FF" : "#FFD24C",
      count: normKind === "chest" ? 12 : 8,
      groundY: floorY - 0.03,
      duration: 0.38,
    });
  }

  /**
   * Emits buoyant rising glowing brazier/sconce embers around active flickering zone `pointLights` (`gold_02`).
   */
  updateAmbientEmbers(dt, pointLights) {
    if (!Array.isArray(pointLights) || pointLights.length === 0 || dt <= 0) return;
    let activeEmbers = 0;
    for (let i = 0; i < this.particles.length; i++) {
      if (this.particles[i].isEmber) activeEmbers++;
    }
    if (activeEmbers >= 36) return;

    this._emberSpawnAccum += dt;
    const interval = 0.11;
    while (this._emberSpawnAccum >= interval && activeEmbers < 36) {
      this._emberSpawnAccum -= interval;
      for (let i = 0; i < pointLights.length; i++) {
        const pl = pointLights[i];
        if (!pl || !pl.pos) continue;
        const col = pl.color || [2.4, 1.35, 0.52];
        const isWarmTorchOrBrazier = Boolean(pl.flicker) || col[0] > col[2] * 1.35;
        if (!isWarmTorchOrBrazier || activeEmbers >= 36) continue;

        const ang = Math.random() * Math.PI * 2;
        const rad = Math.random() * 0.24;
        const ex = pl.pos[0] + Math.cos(ang) * rad;
        const ey = pl.pos[1] - 0.12 + Math.random() * 0.22;
        const ez = pl.pos[2] + Math.sin(ang) * rad;
        this._emitParticle({
          x: ex, y: ey, z: ez,
          px: ex, py: ey, pz: ez,
          vx: (Math.random() - 0.5) * 0.22,
          vy: 0.62 + Math.random() * 0.78,
          vz: (Math.random() - 0.5) * 0.22,
          gravity: 0.28,
          drag: 0.45,
          swirlPhase: Math.random() * Math.PI * 2,
          swirlFreq: 2.8 + Math.random() * 2.2,
          swirlAmp: 0.32 + Math.random() * 0.24,
          r: 3.1,
          g: 1.38 + Math.random() * 0.85,
          b: 0.24 + Math.random() * 0.26,
          alpha: 0.90,
          size: 0.022 + Math.random() * 0.022,
          bellFade: true,
          isEmber: true,
          mode: 4,
          age: 0,
          maxLife: 1.35 + Math.random() * 0.85,
        });
        activeEmbers++;
      }
    }
  }

  /**
   * Emits subtle drifting atmospheric particles capped strictly at `<= 28` active motes (`Cycle 08`):
   *   - `ZONE_C*` (Throne Sanctuary): lazy golden sunbeam pollen motes
   *   - `ZONE_B*` (Vaulted Great Hall): cool silver-blue clerestory dust motes
   *   - `ZONE_D*` (Subterranean Dungeon / Rebirth): drifting slate & ember ash flecks
   */
  updateAtmosphericMotes(dt, zoneId) {
    if (!(dt > 0) || !zoneId) return;
    const zUpper = String(zoneId).toUpperCase();
    if (zUpper.includes("STORE")) return;

    let moteProfile = null;
    if (zUpper.includes("ZONE_C")) {
      moteProfile = "sunbeam_pollen";
    } else if (zUpper.includes("ZONE_B")) {
      moteProfile = "hall_dust";
    } else if (zUpper.includes("ZONE_D")) {
      moteProfile = "dungeon_ash";
    } else {
      return;
    }

    const MAX_ATMOSPHERIC_MOTES = 28;
    let activeMotes = 0;
    for (let i = 0; i < this.particles.length; i++) {
      if (this.particles[i].isAtmosphericMote) activeMotes++;
    }
    if (activeMotes >= MAX_ATMOSPHERIC_MOTES) return;

    this._moteSpawnAccum += dt;
    const interval = 0.11;
    while (this._moteSpawnAccum >= interval && activeMotes < MAX_ATMOSPHERIC_MOTES) {
      this._moteSpawnAccum -= interval;

      const mx = (Math.random() - 0.5) * 7.6;
      const my = 0.65 + Math.random() * 3.25;
      const mz = -4.2 + Math.random() * 6.6;

      let r = 2.35, g = 1.92, b = 0.96;
      let vx = 0.06 + (Math.random() - 0.5) * 0.08;
      let vy = -0.05 + Math.random() * 0.09;
      let vz = (Math.random() - 0.5) * 0.08;
      let swirlFreq = 0.85 + Math.random() * 0.55;
      let swirlAmp = 0.14 + Math.random() * 0.10;
      let alpha = 0.48;
      let size = 0.022 + Math.random() * 0.016;
      let maxLife = 2.8 + Math.random() * 1.6;

      if (moteProfile === "hall_dust") {
        r = 1.32 + Math.random() * 0.20;
        g = 1.60 + Math.random() * 0.22;
        b = 2.05 + Math.random() * 0.25;
        vx = (Math.random() - 0.5) * 0.07;
        vy = -0.04 + Math.random() * 0.08;
        swirlFreq = 0.72 + Math.random() * 0.48;
        swirlAmp = 0.11 + Math.random() * 0.08;
        alpha = 0.42;
        size = 0.020 + Math.random() * 0.014;
        maxLife = 3.0 + Math.random() * 1.6;
      } else if (moteProfile === "dungeon_ash") {
        const warmFleck = activeMotes % 4 === 0;
        r = warmFleck ? 1.85 : 1.16;
        g = warmFleck ? 1.18 : 1.24;
        b = warmFleck ? 0.72 : 1.34;
        vx = (Math.random() - 0.5) * 0.12;
        vy = 0.06 + Math.random() * 0.14;
        vz = (Math.random() - 0.5) * 0.12;
        swirlFreq = 1.15 + Math.random() * 0.65;
        swirlAmp = 0.18 + Math.random() * 0.12;
        alpha = 0.46;
        size = 0.020 + Math.random() * 0.015;
        maxLife = 2.6 + Math.random() * 1.4;
      }

      this._emitParticle({
        x: mx, y: my, z: mz,
        px: mx, py: my, pz: mz,
        vx, vy, vz,
        gravity: 0.0,
        drag: 0.18,
        swirlPhase: Math.random() * Math.PI * 2,
        swirlFreq,
        swirlAmp,
        r, g, b,
        alpha,
        size,
        bellFade: true,
        isAtmosphericMote: true,
        moteKind: moteProfile,
        mode: 4,
        age: 0,
        maxLife,
      });
      activeMotes++;
    }
  }

  /**
   * Cycle 16: Spawns subtle concentric silver-cyan rainwater puddle drop-ripples at `y = 0.015m`
   * across wet exterior flagstones in `ZONE_A` Bridges/Courtyards, strictly capped at `<= 10` (`MAX_RAINWATER_RIPPLES`).
   */
  updateRainwaterRipples(dt, zoneId = "ZONE_A") {
    if (!(dt > 0)) return 0;
    const zStr = String(zoneId || "").toUpperCase();
    const isExteriorWetStone = zStr === "ZONE_A" || zStr.startsWith("ZONE_A_");
    if (!isExteriorWetStone) {
      this._rainRippleSpawnAccum = 0;
      return 0;
    }

    // ~6.5 raindrops/sec across wet exterior flagstones while strictly respecting MAX_RAINWATER_RIPPLES (10)
    this._rainRippleSpawnAccum = Math.min(4.0, (this._rainRippleSpawnAccum || 0) + dt * 6.5);
    let spawned = 0;
    while (this._rainRippleSpawnAccum >= 1.0) {
      this._rainRippleSpawnAccum -= 1.0;
      if (this.rainRipples.length >= MAX_RAINWATER_RIPPLES) {
        break;
      }
      const rx = (Math.random() - 0.5) * 5.2;
      const rz = -1.2 + (Math.random() - 0.5) * 8.4;
      const maxRadius = 0.16 + Math.random() * 0.18;
      const maxLife = 0.72 + Math.random() * 0.42;
      this.rainRipples.push({
        x: rx,
        y: 0.015,
        z: rz,
        maxRadius,
        r: 0.82,
        g: 1.05,
        b: 1.24,
        opacity: 0.34 + Math.random() * 0.08,
        age: 0.0,
        maxLife,
      });
      // Subtle upward micro-droplet crown glint at puddle impact point
      this._emitParticle({
        x: rx,
        y: 0.025,
        z: rz,
        px: rx,
        py: 0.015,
        pz: rz,
        vx: (Math.random() - 0.5) * 0.22,
        vy: 0.52 + Math.random() * 0.34,
        vz: (Math.random() - 0.5) * 0.22,
        floorY: 0.015,
        gravity: -4.8,
        drag: 1.6,
        r: 0.92,
        g: 1.15,
        b: 1.36,
        alpha: 0.48,
        size: 0.022,
        isRainSplash: true,
        mode: 0,
        age: 0.0,
        maxLife: 0.20,
      });
      spawned++;
    }
    return spawned;
  }

  /**
   * Cycle 17: Spawns rising 3D Deathless Boss Enrage Aura wisps, secondary sparks & optional Mech overdrive
   * electric arcs (`RAGE_CRIMSON` | `HELIO_AEGIS` | `MECH_ARC` | `VOID_VIOLET`), capped at `<= 24` active aura wisps.
   */
  updateBossEnrageAura(dt, worldPos = [0, 0, -1.2], intensity = 0.0, paletteType = "RAGE_CRIMSON", actorScale = 1.0) {
    const clampedInt = Math.max(0.0, Math.min(1.5, Number.isFinite(intensity) ? intensity : 0.0));
    if (!(dt > 0) || clampedInt <= 0.001) {
      this._enrageSpawnAccum = 0;
      this._enrageArcAccum = 0;
      return { spawned: 0, palette: resolveBossEnrageAuraPalette(paletteType).id };
    }

    const pal = resolveBossEnrageAuraPalette(paletteType);
    const px = Array.isArray(worldPos) ? (worldPos[0] ?? 0) : (worldPos?.x ?? 0);
    const py = Array.isArray(worldPos) ? (worldPos[1] ?? 0) : (worldPos?.y ?? 0);
    const pz = Array.isArray(worldPos) ? (worldPos[2] ?? -1.2) : (worldPos?.z ?? -1.2);
    const sc = Math.max(0.75, Math.min(2.2, Number(actorScale) || 1.0));

    let activeAuraCount = 0;
    for (let i = 0; i < this.particles.length; i++) {
      if (this.particles[i].isEnrageAura) activeAuraCount++;
    }

    const rate = (18.0 + 18.0 * clampedInt);
    this._enrageSpawnAccum = Math.min(6.0, (this._enrageSpawnAccum || 0) + dt * rate);
    let spawned = 0;

    while (this._enrageSpawnAccum >= 1.0) {
      this._enrageSpawnAccum -= 1.0;
      if (activeAuraCount >= MAX_BOSS_ENRAGE_WISPS) break;

      const ang = Math.random() * Math.PI * 2;
      const rad = (0.30 + Math.random() * 0.28) * sc;
      const yOff = (0.18 + Math.random() * 1.38) * sc;
      const isAccentSpark = (activeAuraCount + spawned) % 3 === 0;
      const col = isAccentSpark ? pal.sparkRGB : pal.wispRGB;

      this._emitParticle({
        x: px + Math.cos(ang) * rad,
        y: py + yOff,
        z: pz + Math.sin(ang) * rad,
        px: px + Math.cos(ang) * rad,
        py: py + yOff,
        pz: pz + Math.sin(ang) * rad,
        vx: -Math.sin(ang) * 0.35 + (Math.random() - 0.5) * 0.25,
        vy: (1.15 + Math.random() * 1.25) * (0.75 + 0.35 * clampedInt),
        vz: Math.cos(ang) * 0.35 + (Math.random() - 0.5) * 0.25,
        gravity: 0.45,
        drag: 0.95,
        swirlPhase: ang,
        swirlFreq: 4.2 + Math.random() * 2.2,
        swirlAmp: 0.34 * sc,
        spinPhase: ang,
        spinSpeed: (spawned % 2 === 0 ? 1 : -1) * 9.5,
        r: col[0] * (0.82 + 0.28 * clampedInt),
        g: col[1] * (0.82 + 0.28 * clampedInt),
        b: col[2] * (0.82 + 0.28 * clampedInt),
        alpha: Math.min(0.95, 0.58 + 0.34 * clampedInt),
        size: (isAccentSpark ? 0.046 : 0.068 + Math.random() * 0.032) * Math.sqrt(sc),
        bellFade: true,
        isEnrageAura: true,
        auraPalette: pal.id,
        mode: isAccentSpark ? 5 : 4,
        age: 0.0,
        maxLife: 0.46 + Math.random() * 0.28,
      });
      activeAuraCount++;
      spawned++;
    }

    if (pal.emitArcs) {
      this._enrageArcAccum = (this._enrageArcAccum || 0) + dt * (3.2 + 2.4 * clampedInt);
      if (this._enrageArcAccum >= 1.0) {
        this._enrageArcAccum = 0.0;
        if (this.spellConstructs.length >= 10) this.spellConstructs.shift();
        const a0 = Math.random() * Math.PI * 2;
        const a1 = a0 + 1.6 + Math.random() * 1.4;
        const rArc = 0.46 * sc;
        this.spellConstructs.push({
          kind: "lightning_arc",
          spellId: "mech_enrage_arc",
          from: [px + Math.cos(a0) * rArc, py + (0.65 + Math.random() * 0.85) * sc, pz + Math.sin(a0) * rArc],
          to: [px + Math.cos(a1) * rArc, py + (0.85 + Math.random() * 0.85) * sc, pz + Math.sin(a1) * rArc],
          seed: Math.random() * 6.28,
          jitterAmp: 0.18 * sc,
          r: pal.sparkRGB[0],
          g: pal.sparkRGB[1],
          b: pal.sparkRGB[2],
          age: 0.0,
          maxLife: 0.18,
        });
      }
    }

    return { spawned, palette: pal.id };
  }

  update(dt, nowSec) {
    this.dizzyStars.phase += dt * 4.2;

    // 0.19s slash trail persistence (expires cleanly < 0.25s while keeping wide combo streaks visible)
    const maxHistory = 0.19;
    for (const [id, trail] of this.trails.entries()) {
      while (trail.samples.length > 0 && nowSec - trail.samples[0].time > maxHistory) {
        trail.samples.shift();
      }
      if (trail.samples.length === 0) {
        this.trails.delete(id);
      }
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.age += dt;
      if (sw.age >= sw.maxLife) {
        this.shockwaves.splice(i, 1);
      }
    }

    for (let i = this.rainRipples.length - 1; i >= 0; i--) {
      const rp = this.rainRipples[i];
      rp.age += dt;
      if (rp.age >= rp.maxLife) {
        this.rainRipples.splice(i, 1);
      }
    }

    for (let i = this.spellConstructs.length - 1; i >= 0; i--) {
      const sc = this.spellConstructs[i];
      sc.age += dt;
      if (sc.age >= sc.maxLife) {
        this.spellConstructs.splice(i, 1);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      if (p.keepAnchorOrigin) {
        p.px = p.ox; p.py = p.oy; p.pz = p.oz;
      } else {
        p.px = p.x; p.py = p.y; p.pz = p.z;
      }
      const damp = Math.max(0.0, 1.0 - p.drag * dt);
      p.vx *= damp;
      p.vy = p.vy * damp + p.gravity * dt;
      p.vz *= damp;
      if (p.swirlFreq) {
        p.swirlPhase += p.swirlFreq * dt;
        p.x += Math.cos(p.swirlPhase) * p.swirlAmp * dt;
        p.z += Math.sin(p.swirlPhase * 0.87) * p.swirlAmp * dt;
      }
      if (p.helixRadius) {
        p.helixAngle = (p.helixAngle || 0) + (p.helixOmega || 5.0) * dt;
        p.x = p.helixCenterX + Math.cos(p.helixAngle) * p.helixRadius;
        p.z = p.helixCenterZ + Math.sin(p.helixAngle) * p.helixRadius;
      }
      if (p.spinSpeed) {
        p.spinPhase = (p.spinPhase || 0) + p.spinSpeed * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.floorY != null && p.y < p.floorY) {
        p.y = p.floorY;
        if (p.vy < 0) {
          if (p.bounce && Math.abs(p.vy) > 0.22) {
            p.vy = -p.vy * p.bounce;
            p.vx *= 0.80;
            p.vz *= 0.80;
            p.bounceCount = (p.bounceCount || 0) + 1;
          } else {
            p.vy = 0;
          }
        }
      }
    }
  }

  buildSubdividedRibbonPoints(samples, targetSegments = 18) {
    if (samples.length < 2) return [];
    const out = [];
    const n = samples.length;
    const bOut = Vec3.create();
    const tOut = Vec3.create();

    for (let s = 0; s <= targetSegments; s++) {
      const u = (s / targetSegments) * (n - 1);
      const i1 = Math.min(n - 2, Math.floor(u));
      const frac = u - i1;
      const i0 = Math.max(0, i1 - 1);
      const i2 = Math.min(n - 1, i1 + 1);
      const i3 = Math.min(n - 1, i1 + 2);

      Vec3.catmullRom(bOut, samples[i0].base, samples[i1].base, samples[i2].base, samples[i3].base, frac);
      Vec3.catmullRom(tOut, samples[i0].tip, samples[i1].tip, samples[i2].tip, samples[i3].tip, frac);
      const age = 1.0 - s / targetSegments;
      out.push({
        base: [bOut[0], bOut[1], bOut[2]],
        tip: [tOut[0], tOut[1], tOut[2]],
        age,
      });
    }
    return out;
  }

  render(viewProjMat, camRight, camUp, nowSec = 0) {
    const gl = this.gl;
    if (!gl) return;

    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);

    // 1. Additive Wide White-Core Sword Trail Ribbons
    if (this.trails.size > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(this.progRibbon);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.progRibbon, "u_viewProj"), false, viewProjMat);
      const uEdge = gl.getUniformLocation(this.progRibbon, "u_edgeColor");
      gl.bindVertexArray(this.ribbonVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ribbonVbo);

      for (const trail of this.trails.values()) {
        if (trail.samples.length < 2) continue;
        const pts = this.buildSubdividedRibbonPoints(trail.samples, 18);
        const pal = TRAIL_PALETTES[trail.paletteKey] || TRAIL_PALETTES.physical;
        gl.uniform3f(uEdge, pal.edge[0] * pal.hdrBoost, pal.edge[1] * pal.hdrBoost, pal.edge[2] * pal.hdrBoost);

        let ptr = 0;
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          let cr = pal.core[0] * pal.hdrBoost;
          let cg = pal.core[1] * pal.hdrBoost;
          let cb = pal.core[2] * pal.hdrBoost;
          if (pal.rainbow) {
            const rgb = hsvToRgb((p.age * 1.2 + nowSec * 1.5) % 1.0, 0.72, pal.hdrBoost);
            cr = rgb[0]; cg = rgb[1]; cb = rgb[2];
          }

          this.ribbonData[ptr++] = p.base[0];
          this.ribbonData[ptr++] = p.base[1];
          this.ribbonData[ptr++] = p.base[2];
          this.ribbonData[ptr++] = 0.0;
          this.ribbonData[ptr++] = p.age;
          this.ribbonData[ptr++] = cr;
          this.ribbonData[ptr++] = cg;
          this.ribbonData[ptr++] = cb;
          this.ribbonData[ptr++] = 0.92;

          this.ribbonData[ptr++] = p.tip[0];
          this.ribbonData[ptr++] = p.tip[1];
          this.ribbonData[ptr++] = p.tip[2];
          this.ribbonData[ptr++] = 1.0;
          this.ribbonData[ptr++] = p.age;
          this.ribbonData[ptr++] = cr;
          this.ribbonData[ptr++] = cg;
          this.ribbonData[ptr++] = cb;
          this.ribbonData[ptr++] = 0.96;
        }
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.ribbonData.subarray(0, ptr));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, pts.length * 2);
      }
    }

    // 2. Build ephemeral 3D Orbiting Golden Dizzy Stars + Halo segments when active (step_361_shot_4)
    const dizzyItems = [];
    if (this.dizzyStars.active) {
      const cx = this.dizzyStars.center[0];
      const cy = this.dizzyStars.center[1];
      const cz = this.dizzyStars.center[2];
      const rad = this.dizzyStars.radius;
      const tilt = 0.24;

      // Tilted elliptical golden halo segments (12 segments)
      const haloSegs = 12;
      for (let s = 0; s < haloSegs; s++) {
        const a0 = (s / haloSegs) * Math.PI * 2 + this.dizzyStars.phase * 0.4;
        const a1 = ((s + 1) / haloSegs) * Math.PI * 2 + this.dizzyStars.phase * 0.4;
        dizzyItems.push({
          x: cx + Math.cos(a1) * rad,
          y: cy + Math.sin(a1) * rad * tilt,
          z: cz + Math.sin(a1) * rad,
          px: cx + Math.cos(a0) * rad,
          py: cy + Math.sin(a0) * rad * tilt,
          pz: cz + Math.sin(a0) * rad,
          r: 2.2, g: 1.75, b: 0.45, alpha: 0.78,
          size: 0.042, mode: 2, age: 0, maxLife: 1,
        });
      }
      // 5 orbiting golden 5-pointed stars
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 + this.dizzyStars.phase;
        const pulse = 0.095 + 0.025 * Math.sin(this.dizzyStars.phase * 2.0 + k);
        const sx = cx + Math.cos(a) * rad;
        const sy = cy + Math.sin(a) * rad * tilt + 0.02 * Math.cos(a * 2.0);
        const sz = cz + Math.sin(a) * rad;
        dizzyItems.push({
          x: sx, y: sy, z: sz,
          px: sx, py: sy, pz: sz,
          r: 3.1, g: 2.55, b: 0.85, alpha: 0.98,
          size: pulse, mode: 3, age: 0, maxLife: 1,
        });
      }
    }

    // 3. Render Particles + Radial Parry Streaks + 3D Dizzy Stars
    if (this.particles.length > 0 || dizzyItems.length > 0) {
      gl.useProgram(this.progParticle);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.progParticle, "u_viewProj"), false, viewProjMat);
      gl.uniform3fv(gl.getUniformLocation(this.progParticle, "u_camRight"), camRight);
      gl.uniform3fv(gl.getUniformLocation(this.progParticle, "u_camUp"), camUp);
      gl.bindVertexArray(this.particleVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.particleVbo);

      for (const pass of [
        { blend: "alpha", match: (m) => m === 1 },
        { blend: "add", match: (m) => m !== 1 },
      ]) {
        let count = 0;
        let ptr = 0;
        const emitQuad = (p, lifeLeft) => {
          const a = p.alpha * lifeLeft;
          for (let c = 0; c < 4; c++) {
            this.particleVertData[ptr++] = p.x;
            this.particleVertData[ptr++] = p.y;
            this.particleVertData[ptr++] = p.z;
            this.particleVertData[ptr++] = p.px;
            this.particleVertData[ptr++] = p.py;
            this.particleVertData[ptr++] = p.pz;
            this.particleVertData[ptr++] = p.r;
            this.particleVertData[ptr++] = p.g;
            this.particleVertData[ptr++] = p.b;
            this.particleVertData[ptr++] = a;
            this.particleVertData[ptr++] = p.size;
            this.particleVertData[ptr++] = p.mode;
            this.particleVertData[ptr++] = c;
          }
          count++;
        };

        for (let i = 0; i < this.particles.length; i++) {
          const p = this.particles[i];
          if (pass.match(p.mode)) emitQuad(p, 1.0 - p.age / p.maxLife);
        }
        for (let i = 0; i < dizzyItems.length; i++) {
          const d = dizzyItems[i];
          if (pass.match(d.mode)) emitQuad(d, 1.0);
        }

        if (count === 0) continue;
        gl.enable(gl.BLEND);
        if (pass.blend === "add") gl.blendFunc(gl.ONE, gl.ONE);
        else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

        gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.particleVertData.subarray(0, ptr));
        gl.drawElements(gl.TRIANGLES, count * 6, gl.UNSIGNED_SHORT, 0);
      }
    }

    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
  }
}
