/**
 * HDR Framebuffer, Half/Quarter-Res Bright-Pass Bloom & ACES Tonemapping (`post_fx.js`)
 * Implements Spec 05 Section 4.3:
 *  - Bright-pass extraction (L > threshold, default 0.82)
 *  - Dual-scale Kawase/tent bloom at 1/2 and 1/4 resolution
 *  - Combat radial dodge blur, hit-flash, low-HP crimson vignette & Magic 0.12x arcane filter
 *  - ACES Filmic Tone Mapping -> sRGB output
 */

export const FULLSCREEN_TRI_VS = `#version 300 es
precision highp float;
out vec2 v_uv;
void main() {
  vec2 pos = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  v_uv = pos;
  gl_Position = vec4(pos * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const BRIGHT_PASS_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_sceneTex;
uniform float u_threshold;
out vec4 fragColor;
void main() {
  vec3 c = texture(u_sceneTex, v_uv).rgb;
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float soft = clamp((lum - u_threshold + 0.15) / 0.30, 0.0, 1.0);
  vec3 bright = max(c - vec3(u_threshold), vec3(0.0)) + c * soft * 0.25;
  fragColor = vec4(bright, 1.0);
}
`;

export const KAWASE_BLUR_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_texelSize;
uniform float u_offset;
out vec4 fragColor;
void main() {
  vec2 d = u_texelSize * u_offset;
  vec3 sum = texture(u_tex, v_uv).rgb * 0.25;
  sum += texture(u_tex, v_uv + vec2(-d.x, -d.y)).rgb * 0.1875;
  sum += texture(u_tex, v_uv + vec2( d.x, -d.y)).rgb * 0.1875;
  sum += texture(u_tex, v_uv + vec2(-d.x,  d.y)).rgb * 0.1875;
  sum += texture(u_tex, v_uv + vec2( d.x,  d.y)).rgb * 0.1875;
  fragColor = vec4(sum, 1.0);
}
`;

export const COMPOSITE_TONEMAP_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_sceneTex;
uniform sampler2D u_bloomHalfTex;
uniform sampler2D u_bloomQuarterTex;

uniform float u_bloomIntensity;
uniform float u_exposure;
uniform float u_vignetteStrength;
uniform float u_lowHpPulse;         // [0..1] crimson edge pulse
uniform float u_hitFlash;           // [0..1] white/crimson/gold screen flash
uniform vec3 u_hitFlashColor;
uniform float u_magicSlowMo;        // [0..1] 0.12x rune-canvas arcane blue grade
uniform float u_radialBlur;         // [0..1] dodge / super speed edge blur

out vec4 fragColor;

vec3 acesFilm(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  vec2 centerOffset = v_uv - vec2(0.5);
  float r2 = dot(centerOffset, centerOffset);

  vec3 hdr = texture(u_sceneTex, v_uv).rgb;
  if (u_radialBlur > 0.005) {
    vec2 stepVec = centerOffset * (u_radialBlur * 0.045 * r2 * 2.5);
    vec3 acc = hdr;
    acc += texture(u_sceneTex, clamp(v_uv - stepVec * 1.0, 0.001, 0.999)).rgb;
    acc += texture(u_sceneTex, clamp(v_uv - stepVec * 2.0, 0.001, 0.999)).rgb;
    acc += texture(u_sceneTex, clamp(v_uv - stepVec * 3.0, 0.001, 0.999)).rgb;
    hdr = acc * 0.25;
  }

  vec3 bloom = texture(u_bloomHalfTex, v_uv).rgb * 0.65 + texture(u_bloomQuarterTex, v_uv).rgb * 0.55;
  hdr = (hdr + bloom * u_bloomIntensity) * u_exposure;

  // Slow-Mo Magic Rune Canvas cool arcane grade
  if (u_magicSlowMo > 0.005) {
    float lum = dot(hdr, vec3(0.2126, 0.7152, 0.0722));
    vec3 arcane = vec3(lum * 0.55, lum * 0.85, lum * 1.35 + 0.04);
    hdr = mix(hdr, arcane, u_magicSlowMo * 0.62);
  }

  // Hit / Parry / Shield-Break Flash
  hdr += u_hitFlashColor * u_hitFlash;

  // Cinematic Vignette + Low-HP Crimson Warning
  float vign = clamp(1.0 - r2 * u_vignetteStrength, 0.18, 1.0);
  hdr *= vign;
  if (u_lowHpPulse > 0.005) {
    float edgeMask = smoothstep(0.10, 0.48, r2);
    hdr = mix(hdr, vec3(0.75, 0.03, 0.04), edgeMask * u_lowHpPulse * 0.65);
  }

  vec3 mapped = acesFilm(hdr);
  vec3 srgb = pow(mapped, vec3(1.0 / 2.2));
  fragColor = vec4(srgb, 1.0);
}
`;

function compileProgram(gl, vsSrc, fsSrc) {
  const vs = gl.createShader(gl.VERTEX_SHADER);
  gl.shaderSource(vs, vsSrc);
  gl.compileShader(vs);
  if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
    throw new Error(`PostFX VS error: ${gl.getShaderInfoLog(vs)}`);
  }
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  gl.shaderSource(fs, fsSrc);
  gl.compileShader(fs);
  if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
    throw new Error(`PostFX FS error: ${gl.getShaderInfoLog(fs)}`);
  }
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(`PostFX Link error: ${gl.getProgramInfoLog(prog)}`);
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  return prog;
}

export class PostFXPipeline {
  constructor(gl, width, height) {
    this.gl = gl;
    this.floatExt = Boolean(gl.getExtension("EXT_color_buffer_float"));
    this.emptyVao = gl.createVertexArray();

    this.progBright = compileProgram(gl, FULLSCREEN_TRI_VS, BRIGHT_PASS_FS);
    this.progBlur = compileProgram(gl, FULLSCREEN_TRI_VS, KAWASE_BLUR_FS);
    this.progComposite = compileProgram(gl, FULLSCREEN_TRI_VS, COMPOSITE_TONEMAP_FS);

    this.width = 0;
    this.height = 0;
    this.msaaSamples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 1);

    // PostFX animated state
    this.exposure = 1.05;
    this.bloomThreshold = 0.82;
    this.bloomIntensity = 0.38;
    this.vignetteStrength = 0.95;
    this.lowHpPulse = 0.0;
    this.hitFlash = 0.0;
    this.hitFlashColor = new Float32Array([1.0, 0.9, 0.7]);
    this.magicSlowMo = 0.0;
    this.radialBlur = 0.0;

    this.resize(width, height);
  }

  _createColorTarget(w, h, withDepth = false) {
    const gl = this.gl;
    const internalFmt = this.floatExt ? gl.RGBA16F : gl.RGBA8;
    const type = this.floatExt ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, w, h, 0, gl.RGBA, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

    let depthRb = null;
    if (withDepth) {
      depthRb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, depthRb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRb);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, depthRb, w, h };
  }

  _createMsaaSceneTarget(w, h) {
    const gl = this.gl;
    if (this.msaaSamples <= 1) return null;
    const internalFmt = this.floatExt ? gl.RGBA16F : gl.RGBA8;
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);

    const colorRb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, colorRb);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.msaaSamples, internalFmt, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colorRb);

    const depthRb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depthRb);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.msaaSamples, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRb);

    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) {
      gl.deleteRenderbuffer(colorRb);
      gl.deleteRenderbuffer(depthRb);
      gl.deleteFramebuffer(fbo);
      return null;
    }
    return { fbo, colorRb, depthRb, w, h };
  }

  _disposeTarget(t) {
    if (!t) return;
    const gl = this.gl;
    if (t.tex) gl.deleteTexture(t.tex);
    if (t.colorRb) gl.deleteRenderbuffer(t.colorRb);
    if (t.depthRb) gl.deleteRenderbuffer(t.depthRb);
    if (t.fbo) gl.deleteFramebuffer(t.fbo);
  }

  resize(width, height) {
    const w = Math.max(2, width | 0);
    const h = Math.max(2, height | 0);
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;

    this._disposeTarget(this.msaaTarget);
    this._disposeTarget(this.sceneTarget);
    this._disposeTarget(this.halfA);
    this._disposeTarget(this.halfB);
    this._disposeTarget(this.quarterA);
    this._disposeTarget(this.quarterB);

    this.msaaTarget = this._createMsaaSceneTarget(w, h);
    this.sceneTarget = this._createColorTarget(w, h, !this.msaaTarget);

    const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1);
    const qw = Math.max(1, w >> 2), qh = Math.max(1, h >> 2);
    this.halfA = this._createColorTarget(hw, hh, false);
    this.halfB = this._createColorTarget(hw, hh, false);
    this.quarterA = this._createColorTarget(qw, qh, false);
    this.quarterB = this._createColorTarget(qw, qh, false);
  }

  triggerFlash(r = 1.0, g = 0.85, b = 0.55, intensity = 0.45) {
    this.hitFlashColor[0] = r;
    this.hitFlashColor[1] = g;
    this.hitFlashColor[2] = b;
    this.hitFlash = Math.max(this.hitFlash, intensity);
  }

  update(dt) {
    this.hitFlash = Math.max(0.0, this.hitFlash - dt * 3.8);
    this.radialBlur = Math.max(0.0, this.radialBlur - dt * 3.2);
  }

  beginScenePass() {
    const gl = this.gl;
    const target = this.msaaTarget || this.sceneTarget;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.clearColor(0.04, 0.06, 0.09, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  resolveAndComposite() {
    const gl = this.gl;
    if (this.msaaTarget) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.msaaTarget.fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.sceneTarget.fbo);
      gl.blitFramebuffer(0, 0, this.width, this.height, 0, 0, this.width, this.height, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    }

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.emptyVao);

    // 1. Bright-pass into halfA
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.halfA.fbo);
    gl.viewport(0, 0, this.halfA.w, this.halfA.h);
    gl.useProgram(this.progBright);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTarget.tex);
    gl.uniform1i(gl.getUniformLocation(this.progBright, "u_sceneTex"), 0);
    gl.uniform1f(gl.getUniformLocation(this.progBright, "u_threshold"), this.bloomThreshold);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 2. Kawase blur halfA -> halfB -> halfA
    gl.useProgram(this.progBlur);
    const uTex = gl.getUniformLocation(this.progBlur, "u_tex");
    const uTexel = gl.getUniformLocation(this.progBlur, "u_texelSize");
    const uOff = gl.getUniformLocation(this.progBlur, "u_offset");
    gl.uniform1i(uTex, 0);

    const runBlur = (src, dst, offset) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
      gl.viewport(0, 0, dst.w, dst.h);
      gl.bindTexture(gl.TEXTURE_2D, src.tex);
      gl.uniform2f(uTexel, 1.0 / src.w, 1.0 / src.h);
      gl.uniform1f(uOff, offset);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    runBlur(this.halfA, this.halfB, 1.2);
    runBlur(this.halfB, this.halfA, 2.2);
    runBlur(this.halfA, this.quarterA, 1.2);
    runBlur(this.quarterA, this.quarterB, 2.4);

    // 3. Final ACES Composite to screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.progComposite);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTarget.tex);
    gl.uniform1i(gl.getUniformLocation(this.progComposite, "u_sceneTex"), 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.halfA.tex);
    gl.uniform1i(gl.getUniformLocation(this.progComposite, "u_bloomHalfTex"), 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.quarterB.tex);
    gl.uniform1i(gl.getUniformLocation(this.progComposite, "u_bloomQuarterTex"), 2);

    gl.uniform1f(gl.getUniformLocation(this.progComposite, "u_bloomIntensity"), this.bloomIntensity);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "u_exposure"), this.exposure);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "u_vignetteStrength"), this.vignetteStrength);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "u_lowHpPulse"), this.lowHpPulse);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "u_hitFlash"), this.hitFlash);
    gl.uniform3fv(gl.getUniformLocation(this.progComposite, "u_hitFlashColor"), this.hitFlashColor);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "u_magicSlowMo"), this.magicSlowMo);
    gl.uniform1f(gl.getUniformLocation(this.progComposite, "u_radialBlur"), this.radialBlur);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }
}
