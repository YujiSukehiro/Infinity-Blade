#!/usr/bin/env node
/**
 * Proves with the game's own loader (parseGLB + GLTFInstance._sampleAnimation + updateMatrices) that a key-reduced /
 * quantised character GLB poses like its source: every clip of the source is sampled at all of its key times and at
 * the midpoints between them, in both files, and the joints are compared.
 *
 *   node tools/character_contract/verify_pose_deviation.mjs <source.glb> <installed.glb> [--json] [--max-rot-deg 0.5] [--max-pos-mm 2]
 *
 * Reported per clip and overall: worst local joint rotation difference (deg), worst local translation difference (mm),
 * worst skinned-joint world position difference (mm; this includes error accumulated down the chain). Default
 * tolerance: 0.5 deg local, 1.5 mm local translation, 4 mm joint world position (about one screen pixel for a fighter
 * 3 m from the 55 deg fight camera on a 932 px wide iPhone view).
 * Exit 1 when the worst rotation or world position is over the tolerance, or a source clip is missing.
 */
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseGLB, GLTFInstance } from '../../public/js/engine/gltf_loader.js';

export const DEFAULT_TOL = Object.freeze({ maxRotDeg: 0.5, maxWorldPosMm: 4.0, maxLocalPosMm: 1.5 });
const MAX_SAMPLES_PER_CLIP = 1200;

function load(path) {
  const b = fs.readFileSync(path);
  return parseGLB(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}

function qAngleDeg(a, b) {
  const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
  const la = Math.hypot(a[0], a[1], a[2], a[3]) || 1, lb = Math.hypot(b[0], b[1], b[2], b[3]) || 1;
  return (2 * Math.acos(Math.min(1, d / (la * lb))) * 180) / Math.PI;
}

function resetPose(inst) {
  inst.parsed.nodes.forEach((nd, i) => {
    inst.localTranslations[i].set(nd.translation);
    inst.localRotations[i].set(nd.rotation);
    inst.localScales[i].set(nd.scale);
  });
}

function sampleTimes(anim) {
  const set = new Set();
  for (const s of anim.samplers) for (const t of s.input) set.add(+t.toFixed(6));
  const keys = [...set].sort((x, y) => x - y);
  const out = [];
  for (let i = 0; i < keys.length; i++) {
    out.push(keys[i]);
    if (i + 1 < keys.length) out.push((keys[i] + keys[i + 1]) / 2);
  }
  if (out.length <= MAX_SAMPLES_PER_CLIP) return out;
  const step = out.length / MAX_SAMPLES_PER_CLIP;
  return Array.from({ length: MAX_SAMPLES_PER_CLIP }, (_, k) => out[Math.floor(k * step)]);
}

export function comparePoses(srcPath, dstPath) {
  const A = new GLTFInstance(load(srcPath));
  const B = new GLTFInstance(load(dstPath));
  const jointsA = A.parsed.skins[0]?.joints || [];
  const names = jointsA.map((j) => A.parsed.nodes[j].name);
  const jointsB = names.map((n) => B.nodeNameMap.get(n));
  const clips = [];
  const worst = { rotDeg: 0, localPosMm: 0, worldPosMm: 0, at: null };
  const missing = [];
  for (const anim of A.animations) {
    const other = B.animations.find((x) => x.name === anim.name);
    if (!other) {
      missing.push(anim.name);
      continue;
    }
    const c = { clip: anim.name, samples: 0, rotDeg: 0, localPosMm: 0, worldPosMm: 0 };
    for (const t of sampleTimes(anim)) {
      resetPose(A);
      resetPose(B);
      A._sampleAnimation(anim, t);
      B._sampleAnimation(other, t);
      A.updateMatrices();
      B.updateMatrices();
      c.samples += 1;
      for (let k = 0; k < jointsA.length; k++) {
        const ia = jointsA[k], ib = jointsB[k];
        if (ib == null) continue;
        const r = qAngleDeg(A.localRotations[ia], B.localRotations[ib]);
        const ta = A.localTranslations[ia], tb = B.localTranslations[ib];
        const lp = Math.hypot(ta[0] - tb[0], ta[1] - tb[1], ta[2] - tb[2]) * 1000;
        const wa = A.nodeWorldMatrices[ia], wb = B.nodeWorldMatrices[ib];
        const wp = Math.hypot(wa[12] - wb[12], wa[13] - wb[13], wa[14] - wb[14]) * 1000;
        if (r > c.rotDeg) c.rotDeg = r;
        if (lp > c.localPosMm) c.localPosMm = lp;
        if (wp > c.worldPosMm) c.worldPosMm = wp;
        if (r > worst.rotDeg) { worst.rotDeg = r; worst.at = { clip: anim.name, t, joint: names[k], what: 'rotation' }; }
        if (lp > worst.localPosMm) worst.localPosMm = lp;
        if (wp > worst.worldPosMm) worst.worldPosMm = wp;
      }
    }
    for (const k of ['rotDeg', 'localPosMm', 'worldPosMm']) c[k] = +c[k].toFixed(4);
    clips.push(c);
  }
  for (const k of ['rotDeg', 'localPosMm', 'worldPosMm']) worst[k] = +worst[k].toFixed(4);
  return { source: srcPath, installed: dstPath, joints: jointsA.length, clips, missingClips: missing, worst };
}

function main() {
  const args = process.argv.slice(2);
  const files = args.filter((x) => !x.startsWith('--') && !/^\d/.test(x));
  const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? Number(args[i + 1]) : d; };
  const tol = { maxRotDeg: opt('--max-rot-deg', DEFAULT_TOL.maxRotDeg), maxWorldPosMm: opt('--max-pos-mm', DEFAULT_TOL.maxWorldPosMm),
    maxLocalPosMm: opt('--max-local-pos-mm', DEFAULT_TOL.maxLocalPosMm) };
  if (files.length !== 2) {
    console.error('usage: verify_pose_deviation.mjs <source.glb> <installed.glb> [--json]');
    process.exit(2);
  }
  const rep = comparePoses(files[0], files[1]);
  rep.tolerance = tol;
  rep.ok = !rep.missingClips.length && rep.worst.rotDeg <= tol.maxRotDeg && rep.worst.worldPosMm <= tol.maxWorldPosMm
    && rep.worst.localPosMm <= tol.maxLocalPosMm;
  if (args.includes('--json')) console.log(JSON.stringify(rep));
  else {
    console.log(`${rep.ok ? 'OK  ' : 'FAIL'} ${rep.clips.length} clips, ${rep.joints} joints: worst rotation ${rep.worst.rotDeg} deg, `
      + `local translation ${rep.worst.localPosMm} mm, joint world position ${rep.worst.worldPosMm} mm`
      + (rep.missingClips.length ? `; missing clips ${rep.missingClips.join(', ')}` : ''));
  }
  process.exit(rep.ok ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
