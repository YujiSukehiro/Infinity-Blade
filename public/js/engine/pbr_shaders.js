/**
 * V2 WebGL2 (`#version 300 es`) Shaders & Canonical IB1 UE3 Zone Palettes (`pbr_shaders.js`)
 * V2 Upgrades Matched to Live 2010 UE3 Footage:
 *  - Multi-layer turbulent UE3 Storm-Cloud + Sun-Break Skybox w/ distant mountain ridges,
 *    Citadel silhouettes, sun disc & horizontal anamorphic lens-flare (`SKYBOX_FS`)
 *  - High-contrast moody UE3 Lightmass palettes + Ground/Crevice AO + Dual Actor Foot
 *    Contact Shadows (`u_actorFootPos[2]`) + 4 Flickering Sconce/Vat Point Lights
 *  - 24-bone GPU Linear-Blend Skinning + 2048x2048 9-tap PCF Shadows + Fresnel Rim-Light
 */

export const MAX_SKIN_JOINTS = 128;
export const MAX_POINT_LIGHTS = 4;

export const ZONE_PALETTES = {
  ZONE_A: {
    id: "ZONE_A",
    name: "Exterior Approach & Courtyard",
    sunDir: [-0.54, 0.48, 0.69],
    sunColor: [1.0 * 2.35, 0.92 * 2.35, 0.76 * 2.35],
    shadowSkyColor: [0.095, 0.145, 0.195],
    rimColor: [0.76, 0.90, 1.02],
    fogColor: [0.34, 0.39, 0.44],
    fogDensity: 0.0085,
    bloomThreshold: 1.48,
    bloomIntensity: 0.14,
    godRays: false,
    godRayColor: [1.0, 0.93, 0.74, 0.24],
    skyZenith: [0.09, 0.16, 0.25],
    skyHorizon: [0.46, 0.50, 0.54],
    cloudCover: 0.62,
    pointLights: [
      { pos: [-2.4, 2.5, -5.2], color: [2.4, 1.35, 0.52], flicker: true },
      { pos: [2.4, 2.5, -5.2], color: [2.4, 1.35, 0.52], flicker: true },
    ],
  },
  ZONE_B: {
    id: "ZONE_B",
    name: "Great Hall, Stairways & Atrium",
    sunDir: [-0.42, 0.66, 0.62],
    sunColor: [1.0 * 2.05, 0.89 * 2.05, 0.70 * 2.05],
    shadowSkyColor: [0.075, 0.120, 0.165],
    rimColor: [0.72, 0.86, 1.0],
    fogColor: [0.14, 0.19, 0.24],
    fogDensity: 0.012,
    bloomThreshold: 1.46,
    bloomIntensity: 0.14,
    godRays: false,
    godRayColor: [1.0, 0.93, 0.74, 0.32],
    skyZenith: [0.06, 0.11, 0.18],
    skyHorizon: [0.30, 0.35, 0.40],
    cloudCover: 0.72,
    pointLights: [
      { pos: [-3.2, 2.4, -1.5], color: [2.8, 1.55, 0.58], flicker: true },
      { pos: [3.2, 2.4, -1.5], color: [2.8, 1.55, 0.58], flicker: true },
    ],
  },
  ZONE_C: {
    id: "ZONE_C",
    name: "Pinnacle Throne Room",
    sunDir: [-0.22, 0.84, 0.49],
    sunColor: [1.0 * 2.50, 0.95 * 2.50, 0.84 * 2.50],
    shadowSkyColor: [0.105, 0.155, 0.215],
    rimColor: [0.85, 0.96, 1.08],
    fogColor: [0.18, 0.24, 0.31],
    fogDensity: 0.007,
    bloomThreshold: 1.48,
    bloomIntensity: 0.16,
    godRays: false,
    godRayColor: [1.0, 0.96, 0.86, 0.28],
    skyZenith: [0.11, 0.20, 0.32],
    skyHorizon: [0.54, 0.58, 0.64],
    cloudCover: 0.54,
    pointLights: [
      { pos: [-3.0, 2.2, -3.5], color: [2.2, 1.85, 1.35], flicker: true },
      { pos: [3.0, 2.2, -3.5], color: [2.2, 1.85, 1.35], flicker: true },
    ],
  },
  ZONE_C_HOLOGRAM: {
    id: "ZONE_C_HOLOGRAM",
    name: "Throne Room — Global Beacons Hologram",
    sunDir: [0.0, 0.92, 0.38],
    sunColor: [0.29 * 1.55, 0.78 * 1.55, 1.0 * 1.55],
    shadowSkyColor: [0.035, 0.105, 0.185],
    rimColor: [0.30, 0.88, 1.18],
    fogColor: [0.03, 0.09, 0.17],
    fogDensity: 0.014,
    bloomThreshold: 1.42,
    bloomIntensity: 0.18,
    godRays: false,
    godRayColor: [0, 0, 0, 0],
    skyZenith: [0.02, 0.06, 0.12],
    skyHorizon: [0.05, 0.16, 0.28],
    cloudCover: 0.80,
    pointLights: [
      { pos: [0.0, 1.9, 0.0], color: [0.9, 2.8, 4.2], flicker: false },
    ],
  },
  ZONE_D_DUNGEON: {
    id: "ZONE_D_DUNGEON",
    name: "Subterranean Dungeon & Soul Cells",
    sunDir: [0.36, 0.64, 0.68],
    sunColor: [1.0 * 1.65, 0.58 * 1.65, 0.26 * 1.65],
    shadowSkyColor: [0.045, 0.072, 0.105],
    rimColor: [0.46, 0.76, 0.90],
    fogColor: [0.065, 0.135, 0.165],
    fogDensity: 0.022,
    bloomThreshold: 1.46,
    bloomIntensity: 0.15,
    godRays: false,
    godRayColor: [0, 0, 0, 0],
    skyZenith: [0.02, 0.04, 0.06],
    skyHorizon: [0.07, 0.12, 0.15],
    cloudCover: 0.92,
    pointLights: [
      { pos: [-2.6, 2.0, -1.8], color: [3.4, 1.65, 0.48], flicker: true },
      { pos: [2.6, 2.0, -1.8], color: [3.4, 1.65, 0.48], flicker: true },
    ],
  },
  ZONE_D_REBIRTH: {
    id: "ZONE_D_REBIRTH",
    name: "Sci-Fi Rebirth Chamber (NODE_18)",
    sunDir: [0.14, 0.88, 0.45],
    sunColor: [0.82 * 2.15, 0.94 * 2.15, 1.0 * 2.15],
    shadowSkyColor: [0.032, 0.055, 0.082],
    rimColor: [0.48, 0.92, 1.15],
    fogColor: [0.028, 0.058, 0.085],
    fogDensity: 0.015,
    bloomThreshold: 1.50,
    bloomIntensity: 0.16,
    godRays: false,
    godRayColor: [0, 0, 0, 0],
    skyZenith: [0.012, 0.024, 0.042],
    skyHorizon: [0.028, 0.075, 0.115],
    cloudCover: 0.95,
    pointLights: [
      // Overhead industrial spotlight + left/right glowing green cloning vats (step_234_shot_1)
      { pos: [0.8, 3.8, -1.2], color: [3.2, 3.6, 4.0], flicker: false },
      { pos: [-3.4, 1.8, -2.4], color: [1.1, 3.4, 0.85], flicker: false },
      { pos: [3.4, 1.8, -2.4], color: [1.1, 3.4, 0.85], flicker: false },
    ],
  },
  ZONE_STORE_STORM: {
    id: "ZONE_STORE_STORM",
    name: "Full-Bleed 3D Inventory Storm Portrait (step_315_shot_2)",
    sunDir: [-0.46, 0.58, 0.67],
    sunColor: [0.95 * 2.35, 0.96 * 2.35, 1.0 * 2.35],
    shadowSkyColor: [0.09, 0.14, 0.20],
    rimColor: [0.78, 0.92, 1.08],
    fogColor: [0.20, 0.27, 0.35],
    fogDensity: 0.004,
    bloomThreshold: 1.52,
    bloomIntensity: 0.12,
    godRays: false,
    godRayColor: [0, 0, 0, 0],
    skyZenith: [0.10, 0.17, 0.26],
    skyHorizon: [0.34, 0.42, 0.50],
    cloudCover: 0.76,
    pointLights: [
      { pos: [1.4, 1.9, 1.8], color: [1.8, 1.95, 2.2], flicker: false },
    ],
  },
};

export function paletteForNodeId(nodeId) {
  if (!nodeId) return ZONE_PALETTES.ZONE_A;
  if (nodeId === "STORE_PORTRAIT") return ZONE_PALETTES.ZONE_STORE_STORM;
  if (nodeId === "NODE_08") return ZONE_PALETTES.ZONE_A;
  if (nodeId === "NODE_14B") return ZONE_PALETTES.ZONE_B;
  if (nodeId === "NODE_18") return ZONE_PALETTES.ZONE_D_REBIRTH;
  if (nodeId >= "NODE_12" && nodeId <= "NODE_17") return ZONE_PALETTES.ZONE_D_DUNGEON;
  if (nodeId === "NODE_00" || nodeId === "NODE_10" || nodeId === "NODE_11") return ZONE_PALETTES.ZONE_C;
  if (nodeId >= "NODE_06" && nodeId <= "NODE_09") return ZONE_PALETTES.ZONE_B;
  return ZONE_PALETTES.ZONE_A;
}

export const SHADOW_DEPTH_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 a_position;
layout(location = 4) in uvec4 a_joints;
layout(location = 5) in vec4 a_weights;

uniform mat4 u_lightViewProj;
uniform mat4 u_model;
uniform bool u_isSkinned;
uniform mat4 u_jointMatrices[${MAX_SKIN_JOINTS}];

void main() {
  mat4 worldMat = u_model;
  if (u_isSkinned) {
    mat4 skinMat =
      a_weights.x * u_jointMatrices[a_joints.x] +
      a_weights.y * u_jointMatrices[a_joints.y] +
      a_weights.z * u_jointMatrices[a_joints.z] +
      a_weights.w * u_jointMatrices[a_joints.w];
    worldMat = u_model * skinMat;
  }
  gl_Position = u_lightViewProj * (worldMat * vec4(a_position, 1.0));
}
`;

export const SHADOW_DEPTH_FS = `#version 300 es
precision highp float;
void main() {}
`;

export const PBR_SKINNED_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 a_position;
layout(location = 1) in vec3 a_normal;
layout(location = 2) in vec4 a_tangent;
layout(location = 3) in vec2 a_uv;
layout(location = 4) in uvec4 a_joints;
layout(location = 5) in vec4 a_weights;

uniform mat4 u_viewProj;
uniform mat4 u_lightViewProj;
uniform mat4 u_model;
uniform bool u_isSkinned;
uniform mat4 u_jointMatrices[${MAX_SKIN_JOINTS}];

out vec3 v_worldPos;
out vec3 v_normal;
out vec4 v_tangent;
out vec2 v_uv;
out vec4 v_lightSpacePos;

void main() {
  mat4 worldMat = u_model;
  if (u_isSkinned) {
    mat4 skinMat =
      a_weights.x * u_jointMatrices[a_joints.x] +
      a_weights.y * u_jointMatrices[a_joints.y] +
      a_weights.z * u_jointMatrices[a_joints.z] +
      a_weights.w * u_jointMatrices[a_joints.w];
    worldMat = u_model * skinMat;
  }
  vec4 wp = worldMat * vec4(a_position, 1.0);
  v_worldPos = wp.xyz;

  mat3 normalMat = mat3(worldMat);
  v_normal = normalize(normalMat * a_normal);
  v_tangent = vec4(normalize(normalMat * a_tangent.xyz), a_tangent.w);
  v_uv = a_uv;
  v_lightSpacePos = u_lightViewProj * wp;
  gl_Position = u_viewProj * wp;
}
`;

export const PBR_SKINNED_FS = `#version 300 es
precision highp float;
precision highp sampler2DShadow;

in vec3 v_worldPos;
in vec3 v_normal;
in vec4 v_tangent;
in vec2 v_uv;
in vec4 v_lightSpacePos;

uniform sampler2D u_albedoMap;
uniform sampler2D u_normalMap;
uniform sampler2D u_ormMap;
uniform sampler2D u_emissiveMap;
uniform samplerCube u_envCubemap;
uniform sampler2DShadow u_shadowMap;

uniform vec4 u_baseColorFactor;
uniform vec2 u_metalRoughFactor;
uniform vec3 u_emissiveFactor;
uniform vec2 u_uvScale;

uniform vec3 u_camPos;
uniform vec3 u_sunDir;
uniform vec3 u_sunColor;
uniform vec3 u_shadowSkyColor;
uniform vec3 u_rimColor;
uniform float u_rimStrength;
uniform float u_rimExponent;
uniform vec3 u_fogColor;
uniform float u_fogDensity;
uniform bool u_shadowsEnabled;

// Dynamic Combat Contact Flash + Up to 4 Sconce / Cloning-Vat Point Lights + Foot Contact Shadows
uniform vec3 u_flashPos;
uniform vec3 u_flashColor;
uniform vec4 u_statusTint;
uniform vec3 u_pointLightPos[${MAX_POINT_LIGHTS}];
uniform vec3 u_pointLightColor[${MAX_POINT_LIGHTS}];
uniform vec3 u_actorFootPos[2];

out vec4 fragColor;

float computeShadowPCF(vec4 lightSpacePos, float ndotl) {
  if (!u_shadowsEnabled) return 1.0;
  vec3 proj = lightSpacePos.xyz / max(lightSpacePos.w, 0.0001);
  proj = proj * 0.5 + 0.5;
  if (proj.z > 0.998 || proj.x < 0.002 || proj.x > 0.998 || proj.y < 0.002 || proj.y > 0.998) {
    return 1.0;
  }
  float bias = max(0.0020 * (1.0 - ndotl), 0.0005);
  float texel = 1.0 / 2048.0;
  float sum = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      sum += texture(u_shadowMap, vec3(proj.xy + vec2(float(x), float(y)) * texel, proj.z - bias));
    }
  }
  return mix(0.22, 1.0, sum / 9.0);
}

float computeFootContactAO(vec3 worldPos) {
  float contact = 1.0;
  for (int i = 0; i < 2; i++) {
    vec3 fp = u_actorFootPos[i];
    float dy = abs(worldPos.y - fp.y);
    if (dy < 0.28) {
      float r = length(worldPos.xz - fp.xz);
      float blob = smoothstep(0.12, 0.78, r) + smoothstep(0.02, 0.28, dy) * 0.65;
      contact = min(contact, clamp(0.26 + 0.74 * blob, 0.26, 1.0));
    }
  }
  // Subtle world-space ground/wall-base crevice darkening (UE3 Lightmass grounding)
  float wallBaseAO = mix(0.76, 1.0, smoothstep(-0.05, 0.55, worldPos.y));
  return contact * wallBaseAO;
}

void main() {
  vec2 uv = v_uv * u_uvScale;
  vec4 albedoSample = texture(u_albedoMap, uv) * u_baseColorFactor;
  if (albedoSample.a < 0.1) discard;

  vec3 orm = texture(u_ormMap, uv).rgb;
  float ao = mix(1.0, orm.r, 0.95) * computeFootContactAO(v_worldPos);
  float roughness = clamp(orm.g * u_metalRoughFactor.y, 0.06, 1.0);
  float metallic = clamp(orm.b * u_metalRoughFactor.x, 0.0, 1.0);

  vec3 Ng = normalize(v_normal);
  vec3 T = normalize(v_tangent.xyz - Ng * dot(Ng, v_tangent.xyz));
  vec3 B = cross(Ng, T) * v_tangent.w;
  vec3 nTex = texture(u_normalMap, uv).xyz * 2.0 - 1.0;
  vec3 N = normalize(mat3(T, B, Ng) * nTex);

  vec3 V = normalize(u_camPos - v_worldPos);
  vec3 L = normalize(u_sunDir);
  vec3 H = normalize(V + L);

  float NdotL = max(dot(N, L), 0.0);
  float NdotV = max(dot(N, V), 0.001);
  float NdotH = max(dot(N, H), 0.0);
  float VdotH = max(dot(V, H), 0.0);

  float shadow = computeShadowPCF(v_lightSpacePos, NdotL);

  float hemi = N.y * 0.5 + 0.5;
  vec3 ambientGI = mix(u_shadowSkyColor * 0.62, u_shadowSkyColor * 1.45, hemi) * ao;

  vec3 F0 = mix(vec3(0.04), albedoSample.rgb, metallic);
  float a = roughness * roughness;
  float a2 = a * a;
  float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
  float D = a2 / max(3.14159265 * denom * denom, 1e-5);
  float k = ((roughness + 1.0) * (roughness + 1.0)) * 0.125;
  float G = (NdotV / (NdotV * (1.0 - k) + k)) * (NdotL / (NdotL * (1.0 - k) + k));
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - VdotH, 5.0);
  vec3 specDirect = (D * G * F) / max(4.0 * NdotV * max(NdotL, 0.001), 1e-4) * NdotL * u_sunColor * shadow;

  vec3 R = reflect(-V, N);
  vec3 envRefl = textureLod(u_envCubemap, R, roughness * 5.0).rgb * F0 * (1.0 - roughness * 0.62) * ao;

  // Signature UE3 MobileRimLighting (backlight-weighted silhouette edge pop)
  float rimMask = pow(1.0 - NdotV, u_rimExponent) * clamp(0.35 + 0.65 * (1.0 - NdotL), 0.0, 1.0);
  vec3 rimLight = u_rimColor * rimMask * u_rimStrength * (0.4 + 0.6 * metallic) * (0.45 + 0.55 * ao);

  vec3 diffuse = albedoSample.rgb * (1.0 - metallic) * (ambientGI + (u_sunColor / 3.14159265) * NdotL * shadow);

  // Wall Sconces / Torch Braziers / Cloning-Vat Point Lights
  vec3 pointContrib = vec3(0.0);
  for (int i = 0; i < ${MAX_POINT_LIGHTS}; i++) {
    vec3 lp = u_pointLightColor[i];
    if (dot(lp, lp) > 0.001) {
      vec3 toP = u_pointLightPos[i] - v_worldPos;
      float distSq = dot(toP, toP) + 1.15;
      float atten = 1.0 / (distSq * (1.0 + 0.06 * distSq));
      vec3 Lp = normalize(toP);
      float ndotLp = max(dot(N, Lp), 0.0);
      vec3 Hp = normalize(V + Lp);
      float specP = pow(max(dot(N, Hp), 0.0), mix(48.0, 8.0, roughness)) * (0.3 + 0.9 * metallic);
      pointContrib += (albedoSample.rgb * (1.0 - metallic) * 0.65 + F0 * specP) * lp * (ndotLp * atten);
    }
  }

  // Dynamic Combat Contact Flash
  vec3 toFlash = u_flashPos - v_worldPos;
  float flashDistSq = dot(toFlash, toFlash) + 0.35;
  float ndotLf = max(dot(N, normalize(toFlash)), 0.0);
  vec3 flashContrib = (albedoSample.rgb * 0.6 + F0 * 1.4) * u_flashColor * (ndotLf / flashDistSq);

  vec3 emissive = texture(u_emissiveMap, uv).rgb * u_emissiveFactor * 2.2;

  vec3 hdr = diffuse + specDirect + envRefl + rimLight + pointContrib + flashContrib + emissive;
  hdr = mix(hdr, hdr * u_statusTint.rgb + u_statusTint.rgb * 0.35, u_statusTint.a);

  float camDist = length(u_camPos - v_worldPos);
  float fogFactor = 1.0 - exp(-pow(camDist * u_fogDensity, 1.5));
  hdr = mix(hdr, u_fogColor, clamp(fogFactor, 0.0, 0.82));

  fragColor = vec4(hdr, albedoSample.a);
}
`;

export const SKYBOX_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_position;
uniform mat4 u_viewProjNoTrans;
out vec3 v_dir;
void main() {
  v_dir = a_position;
  vec4 pos = u_viewProjNoTrans * vec4(a_position, 1.0);
  gl_Position = pos.xyww;
}
`;

/**
 * V2 Multi-Layer Turbulent UE3 Storm-Cloud + Sun-Break + Mountain/Citadel Horizon + Anamorphic Flare Skybox
 */
export const SKYBOX_FS = `#version 300 es
precision highp float;
in vec3 v_dir;
uniform vec3 u_skyZenith;
uniform vec3 u_skyHorizon;
uniform vec3 u_sunDir;
uniform vec3 u_sunColor;
uniform float u_cloudCover;
uniform float u_time;
out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbmClouds(vec2 p) {
  float v = 0.0;
  float amp = 0.52;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    v += amp * noise2(p);
    p = rot * p * 2.06 + vec2(1.7, 9.2);
    amp *= 0.50;
  }
  return v;
}

void main() {
  vec3 d = normalize(v_dir);
  vec3 sun = normalize(u_sunDir);
  float sunDot = max(dot(d, sun), 0.0);

  // Base atmospheric gradient
  float elev = clamp(d.y, 0.0, 1.0);
  vec3 sky = mix(u_skyHorizon, u_skyZenith, pow(elev, 0.52));

  // Turbulent storm-cloud canopy & silver-gold sun-break rim lighting
  if (d.y > -0.04) {
    vec2 cloudUV = d.xz / max(d.y + 0.22, 0.14) * 1.45;
    vec2 wind = vec2(u_time * 0.018, -u_time * 0.011);
    float c1 = fbmClouds(cloudUV + wind);
    float c2 = fbmClouds(cloudUV * 2.3 - wind * 1.6 + vec2(c1 * 0.65));
    float density = smoothstep(1.0 - u_cloudCover, 1.08 - u_cloudCover * 0.45, c1 * 0.68 + c2 * 0.38);

    vec3 darkStormBelly = u_skyZenith * 0.42 + vec3(0.02, 0.03, 0.045);
    vec3 silverLining = u_sunColor * 0.42 * pow(sunDot, 3.0) + u_skyHorizon * 0.85;
    float edgeBreak = clamp((1.0 - density) * density * 3.8, 0.0, 1.0);
    vec3 cloudCol = mix(silverLining * 0.55, darkStormBelly, clamp(density * 1.15 - edgeBreak * 0.45, 0.0, 1.0));
    cloudCol += u_sunColor * edgeBreak * pow(sunDot, 2.2) * 0.55;

    float horizonFade = smoothstep(-0.02, 0.18, d.y);
    sky = mix(sky, cloudCol, density * horizonFade * 0.92);
  }

  // Distant Mountain Ridges & Dark Citadel Spire Silhouettes along horizon (eliminates empty grey void!)
  float az = atan(d.x, d.z);
  float ridgeFar = 0.065 + 0.055 * noise2(vec2(az * 3.2, 1.5)) + 0.025 * noise2(vec2(az * 9.0, 4.1));
  float ridgeNear = 0.022 + 0.042 * noise2(vec2(az * 4.8 + 7.3, 2.2)) + 0.018 * abs(sin(az * 14.0));
  // Distant castle spire silhouette cluster on side flank
  float spireCluster = smoothstep(0.018, 0.002, abs(az - 1.05)) * 0.085 + smoothstep(0.012, 0.002, abs(az + 1.65)) * 0.065;
  ridgeNear = max(ridgeNear, spireCluster);

  if (d.y < ridgeFar) {
    vec3 farCol = mix(u_skyHorizon * 0.42, u_skyZenith * 0.55, 0.5);
    sky = mix(sky, farCol, smoothstep(ridgeFar, ridgeFar - 0.012, d.y) * 0.85);
  }
  if (d.y < ridgeNear) {
    vec3 nearCol = u_skyZenith * 0.28 + vec3(0.015, 0.020, 0.028);
    sky = mix(sky, nearCol, smoothstep(ridgeNear, ridgeNear - 0.008, d.y));
  }

  // Sun-break corona + horizontal UE3 anamorphic lens flare above mountains
  float aboveRidge = smoothstep(ridgeNear - 0.005, ridgeNear + 0.02, d.y);
  sky += u_sunColor * 0.22 * pow(sunDot, 18.0) * aboveRidge;
  sky += u_sunColor * 0.95 * smoothstep(0.9962, 0.9994, sunDot) * aboveRidge;
  float anamorphic = exp(-abs(d.y - sun.y) * 55.0) * pow(max(dot(normalize(d.xz), normalize(sun.xz + vec2(1e-5))), 0.0), 14.0);
  sky += vec3(0.65, 0.82, 1.0) * u_sunColor * 0.16 * anamorphic * aboveRidge;

  fragColor = vec4(sky, 1.0);
}
`;

export const HOLOGRAM_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_position;
layout(location = 1) in vec3 a_normal;
layout(location = 3) in vec2 a_uv;
uniform mat4 u_viewProj;
uniform mat4 u_model;
out vec3 v_worldPos;
out vec3 v_normal;
out vec2 v_uv;
void main() {
  vec4 wp = u_model * vec4(a_position, 1.0);
  v_worldPos = wp.xyz;
  v_normal = normalize(mat3(u_model) * a_normal);
  v_uv = a_uv;
  gl_Position = u_viewProj * wp;
}
`;

export const HOLOGRAM_FS = `#version 300 es
precision highp float;
in vec3 v_worldPos;
in vec3 v_normal;
in vec2 v_uv;
uniform vec3 u_camPos;
uniform vec3 u_holoColor;
uniform float u_time;
out vec4 fragColor;
void main() {
  vec3 V = normalize(u_camPos - v_worldPos);
  float fresnel = pow(1.0 - abs(dot(normalize(v_normal), V)), 2.0);
  float scan = 0.65 + 0.35 * sin(v_worldPos.y * 48.0 - u_time * 6.0);
  float grid = step(0.92, fract(v_uv.x * 24.0)) + step(0.92, fract(v_uv.y * 16.0));
  float alpha = clamp((0.18 + 0.65 * fresnel + 0.35 * grid) * scan, 0.05, 0.95);
  fragColor = vec4(u_holoColor * (1.2 + 1.4 * fresnel + 0.8 * grid) * scan, alpha);
}
`;

export const GODRAY_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_position;
layout(location = 3) in vec2 a_uv;
uniform mat4 u_viewProj;
uniform mat4 u_model;
out vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = u_viewProj * (u_model * vec4(a_position, 1.0));
}
`;

export const GODRAY_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform vec4 u_rayColor;
uniform float u_time;
out vec4 fragColor;
void main() {
  float edgeFade = sin(clamp(v_uv.x, 0.0, 1.0) * 3.14159265);
  float lenFade = smoothstep(0.0, 0.18, v_uv.y) * (1.0 - smoothstep(0.35, 1.0, v_uv.y));
  float dust = 0.72 + 0.28 * sin((v_uv.x * 19.0 + u_time * 0.35)) * cos((v_uv.y * 13.0 - u_time * 0.22));
  float a = edgeFade * edgeFade * lenFade * dust * u_rayColor.a;
  fragColor = vec4(u_rayColor.rgb * a, a);
}
`;
