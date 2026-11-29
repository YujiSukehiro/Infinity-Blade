/**
 * Zero-Dependency ES2024 3D Math, Spline, Projection & Spring-Damper Library (`math.js`)
 * Compatible with both browser WebGL2 and headless `node --test`.
 */

export const EPSILON = 1e-6;
export const DEG2RAD = Math.PI / 180.0;
export const RAD2DEG = 180.0 / Math.PI;

export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / Math.max(EPSILON, edge1 - edge0), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

/**
 * Second-order underdamped/critically-damped spring-damper (matches 05 Sec 5: zeta=0.78, omega=14).
 */
export class SpringDamper1D {
  constructor(initialValue = 0, zeta = 0.78, omega = 14.0) {
    this.value = initialValue;
    this.velocity = 0;
    this.target = initialValue;
    this.zeta = zeta;
    this.omega = omega;
  }

  snap(v) {
    this.value = v;
    this.target = v;
    this.velocity = 0;
    return v;
  }

  impulse(dv) {
    this.velocity += dv;
  }

  step(dt) {
    const h = Math.min(Math.max(dt, 0.0), 0.05);
    if (h <= 0) return this.value;
    const f = 1.0 + 2.0 * h * this.zeta * this.omega;
    const oo = this.omega * this.omega;
    const hoo = h * oo;
    const hhoo = h * hoo;
    const detInv = 1.0 / (f + hhoo);
    const detX = f * this.value + h * this.velocity + hhoo * this.target;
    const detV = this.velocity + hoo * (this.target - this.value);
    this.value = detX * detInv;
    this.velocity = detV * detInv;
    return this.value;
  }
}

export class SpringDamperVec3 {
  constructor(initial = [0, 0, 0], zeta = 0.78, omega = 14.0) {
    this.x = new SpringDamper1D(initial[0], zeta, omega);
    this.y = new SpringDamper1D(initial[1], zeta, omega);
    this.z = new SpringDamper1D(initial[2], zeta, omega);
    this.out = new Float32Array(initial);
  }

  setTarget(x, y, z) {
    this.x.target = x;
    this.y.target = y;
    this.z.target = z;
  }

  snap(x, y, z) {
    this.out[0] = this.x.snap(x);
    this.out[1] = this.y.snap(y);
    this.out[2] = this.z.snap(z);
    return this.out;
  }

  impulse(vx, vy, vz) {
    this.x.impulse(vx);
    this.y.impulse(vy);
    this.z.impulse(vz);
  }

  step(dt) {
    this.out[0] = this.x.step(dt);
    this.out[1] = this.y.step(dt);
    this.out[2] = this.z.step(dt);
    return this.out;
  }
}

export const Vec3 = {
  create(x = 0, y = 0, z = 0) {
    const out = new Float32Array(3);
    out[0] = x;
    out[1] = y;
    out[2] = z;
    return out;
  },

  set(out, x, y, z) {
    out[0] = x;
    out[1] = y;
    out[2] = z;
    return out;
  },

  copy(out, a) {
    out[0] = a[0];
    out[1] = a[1];
    out[2] = a[2];
    return out;
  },

  add(out, a, b) {
    out[0] = a[0] + b[0];
    out[1] = a[1] + b[1];
    out[2] = a[2] + b[2];
    return out;
  },

  sub(out, a, b) {
    out[0] = a[0] - b[0];
    out[1] = a[1] - b[1];
    out[2] = a[2] - b[2];
    return out;
  },

  scale(out, a, s) {
    out[0] = a[0] * s;
    out[1] = a[1] * s;
    out[2] = a[2] * s;
    return out;
  },

  scaleAndAdd(out, a, b, s) {
    out[0] = a[0] + b[0] * s;
    out[1] = a[1] + b[1] * s;
    out[2] = a[2] + b[2] * s;
    return out;
  },

  dot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  },

  cross(out, a, b) {
    const ax = a[0], ay = a[1], az = a[2];
    const bx = b[0], by = b[1], bz = b[2];
    out[0] = ay * bz - az * by;
    out[1] = az * bx - ax * bz;
    out[2] = ax * by - ay * bx;
    return out;
  },

  length(a) {
    return Math.hypot(a[0], a[1], a[2]);
  },

  distance(a, b) {
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  },

  normalize(out, a) {
    const len = Math.hypot(a[0], a[1], a[2]);
    if (len > EPSILON) {
      const inv = 1.0 / len;
      out[0] = a[0] * inv;
      out[1] = a[1] * inv;
      out[2] = a[2] * inv;
    } else {
      out[0] = 0;
      out[1] = 0;
      out[2] = 0;
    }
    return out;
  },

  lerp(out, a, b, t) {
    out[0] = a[0] + (b[0] - a[0]) * t;
    out[1] = a[1] + (b[1] - a[1]) * t;
    out[2] = a[2] + (b[2] - a[2]) * t;
    return out;
  },

  transformMat4(out, a, m) {
    const x = a[0], y = a[1], z = a[2];
    const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1.0;
    out[0] = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
    out[1] = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
    out[2] = (m[2] * x + m[6] * y + m[10] * z + m[14]) / w;
    return out;
  },

  transformQuat(out, a, q) {
    const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
    const x = a[0], y = a[1], z = a[2];
    let uvx = qy * z - qz * y;
    let uvy = qz * x - qx * z;
    let uvz = qx * y - qy * x;
    let uuvx = qy * uvz - qz * uvy;
    let uuvy = qz * uvx - qx * uvz;
    let uuvz = qx * uvy - qy * uvx;
    const w2 = qw * 2;
    uvx *= w2; uvy *= w2; uvz *= w2;
    uuvx *= 2; uuvy *= 2; uuvz *= 2;
    out[0] = x + uvx + uuvx;
    out[1] = y + uvy + uuvy;
    out[2] = z + uvz + uuvz;
    return out;
  },

  catmullRom(out, p0, p1, p2, p3, t) {
    const t2 = t * t;
    const t3 = t2 * t;
    for (let i = 0; i < 3; i++) {
      const v0 = (p2[i] - p0[i]) * 0.5;
      const v1 = (p3[i] - p1[i]) * 0.5;
      out[i] = (2 * p1[i] - 2 * p2[i] + v0 + v1) * t3 + (-3 * p1[i] + 3 * p2[i] - 2 * v0 - v1) * t2 + v0 * t + p1[i];
    }
    return out;
  },
};

export const Quat = {
  create(x = 0, y = 0, z = 0, w = 1) {
    const out = new Float32Array(4);
    out[0] = x; out[1] = y; out[2] = z; out[3] = w;
    return out;
  },

  identity(out) {
    out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 1;
    return out;
  },

  copy(out, a) {
    out[0] = a[0]; out[1] = a[1]; out[2] = a[2]; out[3] = a[3];
    return out;
  },

  setAxisAngle(out, axis, rad) {
    const half = rad * 0.5;
    const s = Math.sin(half);
    out[0] = axis[0] * s;
    out[1] = axis[1] * s;
    out[2] = axis[2] * s;
    out[3] = Math.cos(half);
    return out;
  },

  fromEulerXYZ(out, rx, ry, rz) {
    const cx = Math.cos(rx * 0.5), sx = Math.sin(rx * 0.5);
    const cy = Math.cos(ry * 0.5), sy = Math.sin(ry * 0.5);
    const cz = Math.cos(rz * 0.5), sz = Math.sin(rz * 0.5);
    out[0] = sx * cy * cz + cx * sy * sz;
    out[1] = cx * sy * cz - sx * cy * sz;
    out[2] = cx * cy * sz + sx * sy * cz;
    out[3] = cx * cy * cz - sx * sy * sz;
    return out;
  },

  multiply(out, a, b) {
    const ax = a[0], ay = a[1], az = a[2], aw = a[3];
    const bx = b[0], by = b[1], bz = b[2], bw = b[3];
    out[0] = ax * bw + aw * bx + ay * bz - az * by;
    out[1] = ay * bw + aw * by + az * bx - ax * bz;
    out[2] = az * bw + aw * bz + ax * by - ay * bx;
    out[3] = aw * bw - ax * bx - ay * by - az * bz;
    return out;
  },

  normalize(out, a) {
    const len = Math.hypot(a[0], a[1], a[2], a[3]);
    if (len > EPSILON) {
      const inv = 1.0 / len;
      out[0] = a[0] * inv; out[1] = a[1] * inv; out[2] = a[2] * inv; out[3] = a[3] * inv;
    } else {
      out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 1;
    }
    return out;
  },

  slerp(out, a, b, t) {
    const ax = a[0], ay = a[1], az = a[2], aw = a[3];
    let bx = b[0], by = b[1], bz = b[2], bw = b[3];
    let cosom = ax * bx + ay * by + az * bz + aw * bw;
    if (cosom < 0.0) {
      cosom = -cosom;
      bx = -bx; by = -by; bz = -bz; bw = -bw;
    }
    let scale0, scale1;
    if (1.0 - cosom > 1e-4) {
      const omega = Math.acos(clamp(cosom, -1.0, 1.0));
      const sinom = Math.sin(omega);
      scale0 = Math.sin((1.0 - t) * omega) / sinom;
      scale1 = Math.sin(t * omega) / sinom;
    } else {
      scale0 = 1.0 - t;
      scale1 = t;
    }
    out[0] = scale0 * ax + scale1 * bx;
    out[1] = scale0 * ay + scale1 * by;
    out[2] = scale0 * az + scale1 * bz;
    out[3] = scale0 * aw + scale1 * bw;
    return Quat.normalize(out, out);
  },
};

/**
 * Column-major 4x4 Matrix (WebGL / glTF standard).
 */
export const Mat4 = {
  create() {
    const out = new Float32Array(16);
    out[0] = 1; out[5] = 1; out[10] = 1; out[15] = 1;
    return out;
  },

  identity(out) {
    out.fill(0);
    out[0] = 1; out[5] = 1; out[10] = 1; out[15] = 1;
    return out;
  },

  copy(out, a) {
    out.set(a);
    return out;
  },

  multiply(out, a, b) {
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
    const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
    const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

    for (let c = 0; c < 4; c++) {
      const i = c * 4;
      const b0 = b[i], b1 = b[i + 1], b2 = b[i + 2], b3 = b[i + 3];
      out[i] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
      out[i + 1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
      out[i + 2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
      out[i + 3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
    }
    return out;
  },

  fromTRS(out, t, q, s) {
    const x = q[0], y = q[1], z = q[2], w = q[3];
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2;
    const yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;
    const sx = s[0], sy = s[1], sz = s[2];

    out[0] = (1 - (yy + zz)) * sx;
    out[1] = (xy + wz) * sx;
    out[2] = (xz - wy) * sx;
    out[3] = 0;
    out[4] = (xy - wz) * sy;
    out[5] = (1 - (xx + zz)) * sy;
    out[6] = (yz + wx) * sy;
    out[7] = 0;
    out[8] = (xz + wy) * sz;
    out[9] = (yz - wx) * sz;
    out[10] = (1 - (xx + yy)) * sz;
    out[11] = 0;
    out[12] = t[0];
    out[13] = t[1];
    out[14] = t[2];
    out[15] = 1;
    return out;
  },

  getTranslation(out, m) {
    out[0] = m[12];
    out[1] = m[13];
    out[2] = m[14];
    return out;
  },

  getScaling(out, m) {
    out[0] = Math.hypot(m[0], m[1], m[2]);
    out[1] = Math.hypot(m[4], m[5], m[6]);
    out[2] = Math.hypot(m[8], m[9], m[10]);
    return out;
  },

  getRotation(out, m) {
    const sx = Math.hypot(m[0], m[1], m[2]) || 1.0;
    const sy = Math.hypot(m[4], m[5], m[6]) || 1.0;
    const sz = Math.hypot(m[8], m[9], m[10]) || 1.0;
    const r00 = m[0] / sx, r10 = m[1] / sx, r20 = m[2] / sx;
    const r01 = m[4] / sy, r11 = m[5] / sy, r21 = m[6] / sy;
    const r02 = m[8] / sz, r12 = m[9] / sz, r22 = m[10] / sz;
    const trace = r00 + r11 + r22;

    if (trace > 0.0) {
      const s = Math.sqrt(trace + 1.0) * 2.0;
      out[0] = (r21 - r12) / s;
      out[1] = (r02 - r20) / s;
      out[2] = (r10 - r01) / s;
      out[3] = 0.25 * s;
    } else if (r00 > r11 && r00 > r22) {
      const s = Math.sqrt(Math.max(1e-12, 1.0 + r00 - r11 - r22)) * 2.0;
      out[0] = 0.25 * s;
      out[1] = (r01 + r10) / s;
      out[2] = (r02 + r20) / s;
      out[3] = (r21 - r12) / s;
    } else if (r11 > r22) {
      const s = Math.sqrt(Math.max(1e-12, 1.0 + r11 - r00 - r22)) * 2.0;
      out[0] = (r01 + r10) / s;
      out[1] = 0.25 * s;
      out[2] = (r12 + r21) / s;
      out[3] = (r02 - r20) / s;
    } else {
      const s = Math.sqrt(Math.max(1e-12, 1.0 + r22 - r00 - r11)) * 2.0;
      out[0] = (r02 + r20) / s;
      out[1] = (r12 + r21) / s;
      out[2] = 0.25 * s;
      out[3] = (r10 - r01) / s;
    }
    return Quat.normalize(out, out);
  },

  invert(out, a) {
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
    const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
    const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

    const b00 = a00 * a11 - a01 * a10;
    const b01 = a00 * a12 - a02 * a10;
    const b02 = a00 * a13 - a03 * a10;
    const b03 = a01 * a12 - a02 * a11;
    const b04 = a01 * a13 - a03 * a11;
    const b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30;
    const b07 = a20 * a32 - a22 * a30;
    const b08 = a20 * a33 - a23 * a30;
    const b09 = a21 * a32 - a22 * a31;
    const b10 = a21 * a33 - a23 * a31;
    const b11 = a22 * a33 - a23 * a32;

    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (Math.abs(det) < 1e-12) {
      return Mat4.identity(out);
    }
    det = 1.0 / det;

    out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
    out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
    out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
    out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
    out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
    out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
    out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
    out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
    out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return out;
  },

  perspective(out, fovyRad, aspect, near, far) {
    const f = 1.0 / Math.tan(fovyRad * 0.5);
    out.fill(0);
    out[0] = f / Math.max(0.01, aspect);
    out[5] = f;
    out[11] = -1;
    const nf = 1.0 / (near - far);
    out[10] = (far + near) * nf;
    out[14] = 2 * far * near * nf;
    return out;
  },

  ortho(out, left, right, bottom, top, near, far) {
    const lr = 1.0 / (left - right);
    const bt = 1.0 / (bottom - top);
    const nf = 1.0 / (near - far);
    out.fill(0);
    out[0] = -2 * lr;
    out[5] = -2 * bt;
    out[10] = 2 * nf;
    out[12] = (left + right) * lr;
    out[13] = (top + bottom) * bt;
    out[14] = (far + near) * nf;
    out[15] = 1;
    return out;
  },

  lookAt(out, eye, center, up) {
    let zx = eye[0] - center[0];
    let zy = eye[1] - center[1];
    let zz = eye[2] - center[2];
    let len = Math.hypot(zx, zy, zz);
    if (len < EPSILON) {
      return Mat4.identity(out);
    }
    len = 1.0 / len;
    zx *= len; zy *= len; zz *= len;

    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    len = Math.hypot(xx, xy, xz);
    if (len < EPSILON) {
      xx = 1; xy = 0; xz = 0;
    } else {
      len = 1.0 / len;
      xx *= len; xy *= len; xz *= len;
    }

    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;

    out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
    out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
    out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
    out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
    out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
    out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
    out[15] = 1;
    return out;
  },
};

/**
 * Projects a 3D world-space socket (e.g. Stab weak point or Throne diegetic choice)
 * into CSS viewport pixel coordinates `{ x, y, ndcZ, visible }`.
 */
export function projectWorldToScreen(worldPos, viewProjMat, viewportWidth, viewportHeight) {
  const x = worldPos[0], y = worldPos[1], z = worldPos[2];
  const m = viewProjMat;
  const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
  const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
  const cz = m[2] * x + m[6] * y + m[10] * z + m[14];
  const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (cw <= 1e-4) {
    return { x: -9999, y: -9999, ndcZ: 2.0, visible: false };
  }
  const invW = 1.0 / cw;
  const ndcX = cx * invW;
  const ndcY = cy * invW;
  const ndcZ = cz * invW;
  const sx = (ndcX * 0.5 + 0.5) * viewportWidth;
  const sy = (0.5 - ndcY * 0.5) * viewportHeight;
  const visible = ndcZ >= -1.0 && ndcZ <= 1.0 && ndcX >= -1.15 && ndcX <= 1.15 && ndcY >= -1.15 && ndcY <= 1.15;
  return { x: sx, y: sy, ndcZ, visible };
}

/**
 * Unprojects normalized screen coordinates `(screenX / width, screenY / height)` into a world ray
 * `{ origin: Float32Array(3), dir: Float32Array(3) }` for 3D chest / loot / choice picking.
 */
export function screenPointToWorldRay(screenX, screenY, viewportWidth, viewportHeight, invViewProjMat) {
  const ndcX = (screenX / Math.max(1, viewportWidth)) * 2.0 - 1.0;
  const ndcY = 1.0 - (screenY / Math.max(1, viewportHeight)) * 2.0;
  const nearPt = Vec3.transformMat4(Vec3.create(), [ndcX, ndcY, -1.0], invViewProjMat);
  const farPt = Vec3.transformMat4(Vec3.create(), [ndcX, ndcY, 1.0], invViewProjMat);
  const dir = Vec3.sub(Vec3.create(), farPt, nearPt);
  Vec3.normalize(dir, dir);
  return { origin: nearPt, dir };
}

export function intersectRaySphere(rayOrigin, rayDir, sphereCenter, radius) {
  const ocX = rayOrigin[0] - sphereCenter[0];
  const ocY = rayOrigin[1] - sphereCenter[1];
  const ocZ = rayOrigin[2] - sphereCenter[2];
  const b = ocX * rayDir[0] + ocY * rayDir[1] + ocZ * rayDir[2];
  const c = ocX * ocX + ocY * ocY + ocZ * ocZ - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const s = Math.sqrt(disc);
  const t0 = -b - s;
  if (t0 >= 0) return t0;
  const t1 = -b + s;
  return t1 >= 0 ? t1 : -1;
}

/**
 * Slab ray-vs-AABB intersection test (`t >= 0` on hit, `-1` on miss) with optional `pad` margin.
 */
export function intersectRayAABB(rayOrigin, rayDir, aabbMin, aabbMax, pad = 0.0) {
  let tMin = 0.0;
  let tMax = Infinity;
  for (let i = 0; i < 3; i++) {
    const minB = aabbMin[i] - pad;
    const maxB = aabbMax[i] + pad;
    const o = rayOrigin[i];
    const d = rayDir[i];
    if (Math.abs(d) < 1e-8) {
      if (o < minB || o > maxB) return -1;
    } else {
      const invD = 1.0 / d;
      let t1 = (minB - o) * invD;
      let t2 = (maxB - o) * invD;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) return -1;
    }
  }
  return tMax >= 0 ? tMin : -1;
}

/**
 * Finds the 3D point on `[aabbMin, aabbMax]` closest to the 3D blade segment `[segA, segB]`.
 */
export function closestPointSegmentAABB(segA, segB, aabbMin, aabbMax, out = Vec3.create()) {
  const cx = 0.5 * (aabbMin[0] + aabbMax[0]);
  const cy = 0.5 * (aabbMin[1] + aabbMax[1]);
  const cz = 0.5 * (aabbMin[2] + aabbMax[2]);
  const abx = segB[0] - segA[0];
  const aby = segB[1] - segA[1];
  const abz = segB[2] - segA[2];
  const abLenSq = abx * abx + aby * aby + abz * abz;
  const t = abLenSq > 1e-8
    ? clamp(((cx - segA[0]) * abx + (cy - segA[1]) * aby + (cz - segA[2]) * abz) / abLenSq, 0.0, 1.0)
    : 0.5;
  const px = segA[0] + abx * t;
  const py = segA[1] + aby * t;
  const pz = segA[2] + abz * t;
  out[0] = clamp(px, aabbMin[0], aabbMax[0]);
  out[1] = clamp(py, aabbMin[1], aabbMax[1]);
  out[2] = clamp(pz, aabbMin[2], aabbMax[2]);
  return out;
}
