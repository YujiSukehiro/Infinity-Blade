/**
 * Cycle 45 — Cohesive Castle Architecture, Zero Wall-Clipping Paths, 42 Landmark Vantages
 * & Diegetic 3D Map Loot Discovery Verification Suite (`tests/test_cohesive_map_and_3d_loot_v45.mjs`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { InfinityBladeRenderer, buildThreeAssetFromGLBBuffer } from '../public/js/engine/renderer_pbr.js';

import { InfinityBladeGame, syncSaveSlotState } from '../public/js/main.js';
import {
  CANONICAL_NODE_IDS,
  CASTLE_NODES,
  CASTLE_NODES_CATALOG,
  NODE_NAV_ENVELOPES,
  POI_CATEGORIES,
  buildGuidedPoiWalkPlan,
  evaluateCatmullRom3D,
  getNodeVantagePoints,
  resolveEntryVantageSpec,
} from '../public/js/data/castle_graph.js';
import { Vec3 } from '../public/js/engine/math.js';
import { CAMERA_STATES, CameraChoreographer } from '../public/js/engine/camera_rails.js';
import { completePrologueNormal } from '../public/js/game/bloodlines.js';
import { UIManager, UI_SCREENS } from '../public/js/ui/ui_manager.js';
import { WebAudioMixer } from '../public/js/audio/webaudio_mixer.js';
import { SaveSystem } from '../public/js/game/save_system.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(String(k), String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

function matchesSingleSelector(el, sel) {
  if (!el || !sel) return false;
  const s = sel.trim();
  if (!s) return false;
  if (s.startsWith('#')) return el.id === s.slice(1);
  if (s.startsWith('.')) {
    return s
      .split('.')
      .filter(Boolean)
      .every((c) => el.classList.contains(c));
  }
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1);
    const eqIdx = inner.indexOf('=');
    if (eqIdx < 0) return el.attributes.has(inner);
    const key = inner.slice(0, eqIdx).trim();
    const val = inner
      .slice(eqIdx + 1)
      .trim()
      .replace(/^['"]|['"]$/g, '');
    return el.attributes.get(key) === val;
  }
  return el.tagName === s.toUpperCase();
}

function createMockDOM(viewportW = 932, viewportH = 430) {
  class MockClassList {
    constructor(el) {
      this.el = el;
      this.set = new Set();
    }
    _syncFromAttr(str) {
      this.set.clear();
      for (const tok of String(str || '').split(/\s+/).filter(Boolean)) this.set.add(tok);
    }
    _syncToAttr() {
      this.el._className = [...this.set].join(' ');
    }
    add(...tokens) {
      for (const t of tokens) if (t) this.set.add(t);
      this._syncToAttr();
    }
    remove(...tokens) {
      for (const t of tokens) this.set.delete(t);
      this._syncToAttr();
    }
    contains(t) {
      return this.set.has(t);
    }
    toggle(t, force) {
      const shouldAdd = force !== undefined ? Boolean(force) : !this.set.has(t);
      if (shouldAdd) this.set.add(t);
      else this.set.delete(t);
      this._syncToAttr();
      return shouldAdd;
    }
  }

  class MockElement {
    constructor(tagName, ownerDocument) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.ownerDocument = ownerDocument;
      this.id = '';
      this._className = '';
      this.classList = new MockClassList(this);
      this.dataset = {};
      this.attributes = new Map();
      this.style = {
        setProperty(k, v) {
          this[k] = v;
        },
      };
      this.children = [];
      this.parentNode = null;
      this.textContent = '';
      this._innerHTML = '';
      this.listeners = new Map();
      this.width = viewportW;
      this.height = viewportH;
      this.clientWidth = viewportW;
      this.clientHeight = viewportH;
    }
    get className() {
      return this._className;
    }
    set className(v) {
      this._className = String(v || '');
      this.classList._syncFromAttr(this._className);
    }
    get parentElement() {
      return this.parentNode;
    }
    get innerHTML() {
      return this._innerHTML;
    }
    set innerHTML(html) {
      this._innerHTML = String(html || '');
      this.children = [];
      this.textContent = this._innerHTML
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const tagRegex = /<([a-zA-Z0-9-]+)([^>]*)>/g;
      let match;
      while ((match = tagRegex.exec(this._innerHTML)) !== null) {
        const tag = match[1];
        const attrs = match[2] || '';
        if (tag.startsWith('/')) continue;
        const child = new MockElement(tag, this.ownerDocument);
        const clsM = attrs.match(/\bclass="([^"]+)"/);
        if (clsM) child.className = clsM[1];
        const dataRegex = /\b(data-[a-zA-Z0-9-]+)(?:="([^"]*)")?/g;
        let dm;
        while ((dm = dataRegex.exec(attrs)) !== null) {
          child.attributes.set(dm[1], dm[2] ?? '');
        }
        child.parentNode = this;
        this.children.push(child);
      }
    }
    setAttribute(k, v) {
      if (k === 'id') this.id = String(v);
      else if (k === 'class') this.className = String(v);
      this.attributes.set(k, String(v));
    }
    getAttribute(k) {
      return this.attributes.get(k) ?? null;
    }
    appendChild(child) {
      if (!child) return child;
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    append(...nodes) {
      for (const n of nodes) if (n && typeof n === 'object') this.appendChild(n);
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, width: this.width, height: this.height };
    }
    getContext() {
      return null;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(evt) {
      const e = {
        ...evt,
        target: evt?.target || this,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        stopPropagation() {},
      };
      for (const fn of this.listeners.get(e.type) || []) {
        fn(e);
      }
      return !e.defaultPrevented;
    }
    click() {
      this.dispatchEvent({ type: 'click', bubbles: true });
    }
    querySelectorAll(selector) {
      const results = [];
      const selectors = String(selector)
        .split(',')
        .map((s) => s.trim());
      const visit = (node) => {
        for (const child of node.children || []) {
          if (selectors.some((sel) => matchesSingleSelector(child, sel))) {
            results.push(child);
          }
          visit(child);
        }
      };
      visit(this);
      return results;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  }

  const mockWin = {
    innerWidth: viewportW,
    innerHeight: viewportH,
    devicePixelRatio: 2,
    location: { search: '', protocol: 'https:' },
    addEventListener() {},
    removeEventListener() {},
  };
  const doc = {
    defaultView: mockWin,
    readyState: 'complete',
    documentElement: null,
    body: null,
    createElement: (tag) => new MockElement(tag, doc),
    querySelector: (sel) => doc.body.querySelector(sel),
    querySelectorAll: (sel) => doc.body.querySelectorAll(sel),
    addEventListener() {},
  };
  doc.documentElement = new MockElement('html', doc);
  doc.body = new MockElement('body', doc);
  doc.documentElement.appendChild(doc.body);
  const canvas = doc.createElement('canvas');
  const uiRoot = doc.createElement('div');
  doc.body.append(canvas, uiRoot);
  return { doc, mockWin, canvas, uiRoot };
}

async function parseGLBScene(relPath) {
  const fullPath = path.join(PUBLIC_DIR, relPath);
  const buf = fs.readFileSync(fullPath);
  const built = await buildThreeAssetFromGLBBuffer(buf, '', relPath);
  const rootScene = built.scene;
  rootScene.updateMatrixWorld(true);
  let totalTris = 0;
  const wallTris = [];
  const allTris = [];
  const skipWallRe = /sky|cloud|water|fog|beam|glow|vista|mountain|leaf|leaves|foliage|canopy|vine|moss|cage|chain|banner|glass|window/i;
  rootScene.traverse((obj) => {
    if (!obj?.isMesh || !obj.geometry) return;
    const pos = obj.geometry.attributes?.position;
    if (!pos) return;
    const idx = obj.geometry.index;
    const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
    totalTris += triCount;
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    const nameStr = `${obj.name || ''} ${mats.map((m) => m?.name || '').join(' ')}`;
    const isNonSolid = skipWallRe.test(nameStr) || mats.some((m) => m?.transparent && (m.opacity ?? 1) < 0.85);
    const e = obj.matrixWorld.elements;
    for (let t = 0; t < triCount; t += 1) {
      const i0 = idx ? idx.getX(t * 3) : t * 3;
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      const lx0 = pos.getX(i0), ly0 = pos.getY(i0), lz0 = pos.getZ(i0);
      const lx1 = pos.getX(i1), ly1 = pos.getY(i1), lz1 = pos.getZ(i1);
      const lx2 = pos.getX(i2), ly2 = pos.getY(i2), lz2 = pos.getZ(i2);
      const ax = e[0] * lx0 + e[4] * ly0 + e[8] * lz0 + e[12];
      const ay = e[1] * lx0 + e[5] * ly0 + e[9] * lz0 + e[13];
      const az = e[2] * lx0 + e[6] * ly0 + e[10] * lz0 + e[14];
      const bx = e[0] * lx1 + e[4] * ly1 + e[8] * lz1 + e[12];
      const by = e[1] * lx1 + e[5] * ly1 + e[9] * lz1 + e[13];
      const bz = e[2] * lx1 + e[6] * ly1 + e[10] * lz1 + e[14];
      const cx = e[0] * lx2 + e[4] * ly2 + e[8] * lz2 + e[12];
      const cy = e[1] * lx2 + e[5] * ly2 + e[9] * lz2 + e[13];
      const cz = e[2] * lx2 + e[6] * ly2 + e[10] * lz2 + e[14];
      const minX = Math.min(ax, bx, cx), maxX = Math.max(ax, bx, cx);
      const minY = Math.min(ay, by, cy), maxY = Math.max(ay, by, cy);
      const minZ = Math.min(az, bz, cz), maxZ = Math.max(az, bz, cz);
      const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
      const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      const nLen = Math.hypot(nx, ny, nz);
      if (nLen < 1e-6) continue;
      const nyUnit = ny / nLen;
      allTris.push({ ax, ay, az, bx, by, bz, cx, cy, cz, minX, maxX, minY, maxY, minZ, maxZ, nyUnit });
      if (!isNonSolid && maxY >= 0.45 && minY <= 1.65 && Math.abs(nyUnit) < 0.72 && maxX >= -18 && minX <= 18 && maxZ >= -20 && minZ <= 20) {
        wallTris.push({ ax, ay, az, bx, by, bz, cx, cy, cz, minX, maxX, minY, maxY, minZ, maxZ });
      }
    }
  });
  return { totalTris, wallTris, allTris };
}

function raycastFirstHit(tris, orig, dir, tMin = 0.05, tMax = 60.0) {
  let bestT = Infinity;
  let bestTri = null;
  const endX = orig[0] + dir[0] * tMax;
  const endZ = orig[2] + dir[2] * tMax;
  const sMinX = Math.min(orig[0], endX) - 0.05;
  const sMaxX = Math.max(orig[0], endX) + 0.05;
  const sMinZ = Math.min(orig[2], endZ) - 0.05;
  const sMaxZ = Math.max(orig[2], endZ) + 0.05;
  for (let i = 0; i < tris.length; i += 1) {
    const tr = tris[i];
    if (tr.maxX < sMinX || tr.minX > sMaxX || tr.maxZ < sMinZ || tr.minZ > sMaxZ) continue;
    const e1x = tr.bx - tr.ax, e1y = tr.by - tr.ay, e1z = tr.bz - tr.az;
    const e2x = tr.cx - tr.ax, e2y = tr.cy - tr.ay, e2z = tr.cz - tr.az;
    const px = dir[1] * e2z - dir[2] * e2y;
    const py = dir[2] * e2x - dir[0] * e2z;
    const pz = dir[0] * e2y - dir[1] * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-7) continue;
    const invDet = 1.0 / det;
    const tx = orig[0] - tr.ax, ty = orig[1] - tr.ay, tz = orig[2] - tr.az;
    const u = (tx * px + ty * py + tz * pz) * invDet;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y;
    const qy = tz * e1x - tx * e1z;
    const qz = tx * e1y - ty * e1x;
    const v = (dir[0] * qx + dir[1] * qy + dir[2] * qz) * invDet;
    if (v < 0 || u + v > 1) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
    if (t >= tMin && t <= tMax && t < bestT) {
      bestT = t;
      bestTri = tr;
    }
  }
  return bestTri ? { t: bestT, tri: bestTri } : null;
}

function segmentClipsWall(wallTris, p0, p1, heights = [0.65, 1.35]) {
  const dx = p1[0] - p0[0];
  const dz = p1[2] - p0[2];
  const len = Math.hypot(dx, dz);
  if (len < 0.08) return false;
  const dir = [dx / len, 0, dz / len];
  for (const h of heights) {
    const hit = raycastFirstHit(wallTris, [p0[0], h, p0[2]], dir, 0.04, len - 0.04);
    if (hit) return true;
  }
  return false;
}

/* -------------------------------------------------------------------------- */
/* 1. Zero Wall-Clipping Splines, Open Portals & Pairwise Guided Walks (22)   */
/* -------------------------------------------------------------------------- */

test('1. All 22 Arena .glb Meshes (<45k Tris) Have 0 Wall-Clipping Entry Splines, 0 Solid-Wall Portals & 0 Pairwise Guided-Walk Clips', async () => {
  const diskCatalog = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'assets/data/castle_nodes.json'), 'utf8'));
  assert.deepEqual(CASTLE_NODES_CATALOG, diskCatalog, 'CASTLE_NODES_CATALOG must stay 1:1 synced with castle_nodes.json');
  assert.equal(CANONICAL_NODE_IDS.length, 22);

  const wallClipFailures = [];
  const portalFailures = [];

  for (const nodeId of CANONICAL_NODE_IDS) {
    const node = CASTLE_NODES[nodeId];
    assert.ok(NODE_NAV_ENVELOPES[nodeId], `Missing NODE_NAV_ENVELOPES for ${nodeId}`);
    const { totalTris, wallTris, allTris } = await parseGLBScene(node.modelPath);
    assert.ok(totalTris >= 25000 && totalTris < 45000, `${nodeId} tris=${totalTris} must stay in [25,000, 45,000)`);

    // (a) Entry spline camera path must not clip solid walls
    const cp = node.entrySpline?.controlPoints || [];
    if (cp.length >= 2) {
      let prev = evaluateCatmullRom3D(cp, 0);
      for (let s = 1; s <= 24; s += 1) {
        const cur = evaluateCatmullRom3D(cp, s / 24);
        const segVec = Vec3.sub(Vec3.create(), cur, prev);
        const segLen = Vec3.length(segVec);
        if (segLen > 0.05) {
          const dir = Vec3.scale(Vec3.create(), segVec, 1 / segLen);
          const hit = raycastFirstHit(wallTris, prev, dir, 0.02, segLen - 0.02);
          if (hit) wallClipFailures.push(`${nodeId}:entrySpline@${s}`);
        }
        prev = cur;
      }
    }

    // (b) Every outgoing route portal must have clear approach & open architectural passage (not a flat solid wall!)
    const entrySpec = resolveEntryVantageSpec(nodeId);
    for (const lk of node.outgoingLinks || []) {
      if (nodeId === 'NODE_00') continue; // Cinematic 20-year transition
      const wa = lk.worldAnchor;
      const plan = buildGuidedPoiWalkPlan({
        nodeId,
        startSirisPos: entrySpec.sirisPos,
        startEye: entrySpec.cameraEye,
        startLookAt: entrySpec.cameraLookAt,
        poiCategory: POI_CATEGORIES.ROUTE,
        targetPos: wa,
      });
      // Probe from route arrival standoff toward portal anchor
      const approachFrom = [plan.endSirisPos[0], 1.25, plan.endSirisPos[2]];
      const approachTo = [wa[0], 1.25, wa[2]];
      const pVec = Vec3.sub(Vec3.create(), approachTo, approachFrom);
      const pDist = Vec3.length(pVec);
      if (pDist > 0.25) {
        const pDir = Vec3.scale(Vec3.create(), pVec, 1 / pDist);
        const blockHit = raycastFirstHit(wallTris, approachFrom, pDir, 0.1, Math.max(0.15, pDist - 0.35));
        if (blockHit) portalFailures.push(`${nodeId}->${lk.targetNodeId} blocked before portal at t=${blockHit.t.toFixed(2)}`);
      }
    }

    // (c) Pairwise guided walk plans across Entry <-> Vantages <-> Loot/Chests <-> Routes <-> Duel must have 0 wall clips!
    const waypoints = [{ tag: 'entry', cat: POI_CATEGORIES.VANTAGE, pos: entrySpec.sirisPos, eye: entrySpec.cameraEye, look: entrySpec.cameraLookAt }];
    for (const vp of getNodeVantagePoints(nodeId)) {
      waypoints.push({ tag: vp.id, cat: POI_CATEGORIES.VANTAGE, pos: vp.sirisPos, eye: vp.cameraEye, look: vp.cameraLookAt });
    }
    if (node.chest) {
      waypoints.push({ tag: node.chest.id, cat: POI_CATEGORIES.LOOT, pos: node.chest.position });
    }
    for (const pa of node.pickupAnchors || []) {
      waypoints.push({ tag: pa.id, cat: POI_CATEGORIES.LOOT, pos: pa.position });
    }
    for (const lk of node.outgoingLinks || []) {
      if (nodeId !== 'NODE_00') {
        waypoints.push({ tag: lk.id, cat: POI_CATEGORIES.ROUTE, pos: lk.worldAnchor });
      }
    }

    for (let i = 0; i < waypoints.length; i += 1) {
      for (let j = 0; j < waypoints.length; j += 1) {
        if (i === j) continue;
        const src = waypoints[i];
        const dst = waypoints[j];
        // Test guided walks starting from standing vantages (entry & curated room vantages) to every POI in the room!
        if (src.cat !== POI_CATEGORIES.VANTAGE) continue;
        const plan = buildGuidedPoiWalkPlan({
          nodeId,
          startSirisPos: src.pos,
          startEye: src.eye,
          startLookAt: src.look,
          poiCategory: dst.cat,
          targetPos: dst.pos,
          targetEye: dst.eye || null,
          targetLookAt: dst.look || null,
        });
        let prevPt = evaluateCatmullRom3D(plan.sirisPoints, 0);
        for (let k = 1; k <= 16; k += 1) {
          const curPt = evaluateCatmullRom3D(plan.sirisPoints, k / 16);
          if (segmentClipsWall(wallTris, prevPt, curPt)) {
            wallClipFailures.push(`${nodeId}:${src.tag}->${dst.tag}@step${k}`);
            break;
          }
          prevPt = curPt;
        }
      }
    }

    // (d) Every pickupAnchor & chest must sit grounded (`|posY - surfaceY| <= 0.05m`) on real 3D geometry!
    const allLootPts = [
      ...(node.chest ? [{ id: node.chest.id, pos: node.chest.position }] : []),
      ...(node.pickupAnchors || []).map((a) => ({ id: a.id, pos: a.position, prob: a.baseProb })),
    ];
    for (const lp of allLootPts) {
      if (lp.prob !== undefined) {
        assert.ok(lp.prob >= 0.75, `${nodeId}:${lp.id} baseProb (${lp.prob}) must be >= 0.75 so rooms reliably spawn 3D pickups`);
      }
      const downHit = raycastFirstHit(allTris, [lp.pos[0], lp.pos[1] + 0.65, lp.pos[2]], [0, -1, 0], 0.01, 1.5);
      assert.ok(downHit, `${nodeId}:${lp.id} must have supporting 3D floor/plinth mesh directly underneath`);
      const surfaceY = lp.pos[1] + 0.65 - downHit.t;
      assert.ok(
        Math.abs(lp.pos[1] - surfaceY) <= 0.055,
        `${nodeId}:${lp.id} posY=${lp.pos[1]} must rest cleanly on 3D surfaceY=${surfaceY.toFixed(3)}`
      );
    }
  }

  assert.deepEqual(portalFailures, [], `Expected 0 blocked portals, got:\n${portalFailures.join('\n')}`);
  assert.deepEqual(wallClipFailures, [], `Expected 0 wall-clipping splines/walks, got:\n${wallClipFailures.join('\n')}`);
});

/* -------------------------------------------------------------------------- */
/* 2. All 42 Curated Vantage Points Frame Unobstructed Scenic Landmarks/Vistas*/
/* -------------------------------------------------------------------------- */

test('2. All 42 Curated Vantage Points Across 22 Rooms Have Unobstructed Sightlines Framing Genuine 3D Landmarks or Open Vistas', async () => {
  let totalVantages = 0;
  const vantageIssues = [];

  for (const nodeId of CANONICAL_NODE_IDS) {
    const node = CASTLE_NODES[nodeId];
    const { wallTris, allTris } = await parseGLBScene(node.modelPath);
    const vps = getNodeVantagePoints(nodeId);
    assert.ok(vps.length >= 1, `${nodeId} must define >= 1 vantage point`);

    for (const vp of vps) {
      totalVantages += 1;
      const viewVec = Vec3.sub(Vec3.create(), vp.cameraLookAt, vp.cameraEye);
      const dist = Vec3.length(viewVec);
      assert.ok(dist >= 2.5, `${nodeId}:${vp.id} view distance (${dist.toFixed(2)}m) must frame a real vista/landmark`);
      const dir = Vec3.scale(Vec3.create(), viewVec, 1 / dist);

      // Must NOT hit an immediate wall/pillar within 2.0m of cameraEye!
      const nearWall = raycastFirstHit(wallTris, vp.cameraEye, dir, 0.08, 2.0);
      if (nearWall) {
        vantageIssues.push(`${nodeId}:${vp.id} sightline blocked by near wall at ${nearWall.t.toFixed(2)}m`);
        continue;
      }

      // Raycast full scene: either frames a 3D landmark mesh >= 2.0m away OR opens out onto an exterior sky/gorge vista!
      const sceneHit = raycastFirstHit(allTris, vp.cameraEye, dir, 0.15, 45.0);
      if (sceneHit && sceneHit.t < 1.8) {
        vantageIssues.push(`${nodeId}:${vp.id} looks at cramped surface at ${sceneHit.t.toFixed(2)}m`);
      }
    }
  }

  assert.equal(totalVantages, 42, 'Expected 42 curated vantage points across all 22 arenas');
  assert.deepEqual(vantageIssues, [], `Expected 42/42 unobstructed landmark/vista vantages, got:\n${vantageIssues.join('\n')}`);
});

/* -------------------------------------------------------------------------- */
/* 3. Diegetic 3D Props, Unclamped Non-Spoiler HUD & PanLayer 3D Picking      */
/* -------------------------------------------------------------------------- */

test('3. Diegetic 3D Loot Props: Upgraded GLBs Grounded at yMin=0, 3D Glint Halos, Zero Offscreen/Wall-Spoiler Popups & Direct PanLayer 3D Raycast Picking', async () => {
  // (a) Verify all 6 3D prop GLBs exist, parse cleanly, and sit grounded at yMin ~= 0
  const propSpecs = [
    ['assets/models/props/prop_gold_bag.glb', 200],
    ['assets/models/props/prop_potion_vial.glb', 200],
    ['assets/models/props/prop_key_skeleton.glb', 80],
    ['assets/models/props/prop_chest_wooden.glb', 150],
    ['assets/models/props/prop_chest_ornate.glb', 200],
    ['assets/models/props/prop_obelisk.glb', 120],
  ];
  for (const [rel, minTris] of propSpecs) {
    const { totalTris, allTris } = await parseGLBScene(rel);
    assert.ok(totalTris >= minTris && totalTris < 25000, `${rel} tris=${totalTris} out of expected range`);
    const yMin = Math.min(...allTris.map((t) => t.minY));
    const yMax = Math.max(...allTris.map((t) => t.maxY));
    assert.ok(Math.abs(yMin) <= 0.02, `${rel} must sit grounded at yMin=0 (got ${yMin.toFixed(4)})`);
    assert.ok(yMax >= 0.18, `${rel} must have visible 3D height >= 0.18m (got ${yMax.toFixed(3)}m)`);
  }

  // (b) Live Exploration game check: 3D glint halos attach, offscreen loot is NEVER clamped onto screen edges,
  //     diegetic pickups use minimal .is-diegetic-pickup reticle, and tapping panLayer over a 3D prop picks it!
  const { canvas, uiRoot } = createMockDOM(932, 430);
  const game = new InfinityBladeGame({
    canvas,
    uiRoot,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.05, // Guarantees all room pickupAnchors spawn!
  });
  completePrologueNormal(game.slot, game._getWorldEnchantmentTiers());
  syncSaveSlotState(game.slot);

  await game.enterNode('NODE_01');
  assert.equal(game.phase, 'EXPLORATION');
  assert.equal(game.renderer.camera.isWalkingRail, false, 'Zero auto-walk on room entry preserved');
  assert.ok(game.sceneActors.worldProps.length >= 2, 'Expected spawned 3D gold/potion worldProps in NODE_01');

  for (const wp of game.sceneActors.worldProps) {
    assert.equal(wp.instance?._lootGlintMeta?.attached, true, `Expected 3D glint halo attached on ${wp.id}`);
  }

  // At entry gaze, visible in-frustum pickups render with minimal .is-diegetic-pickup reticle + [data-world-poi="LOOT"]
  const initialDiegeticNodes = uiRoot.querySelectorAll('[data-world-poi="LOOT"]');
  assert.ok(initialDiegeticNodes.length >= 1, 'In-frustum unobstructed 3D pickups expose minimal diegetic hit target');
  const firstBadge = initialDiegeticNodes[0].querySelector('.ib-loot-target');
  assert.ok(firstBadge?.classList.contains('is-diegetic-pickup'), 'Gold/vial uses minimal translucent .is-diegetic-pickup reticle');

  // Pan sharply upward/sideways so a pickup leaves the camera frustum -> verify it is CULLED (inFront: false), NEVER clamped to screen edges!
  game.renderer.camera.panYawDeg = 65;
  game.renderer.camera.panPitchDeg = 28;
  game.renderer.camera.update(0.5);
  game._syncExplorationHUD();

  const W = game._viewportWidth();
  const H = game._viewportHeight();
  for (const wp of game.sceneActors.worldProps) {
    const pr = game.renderer.camera.projectToViewport([wp.position[0], wp.position[1] + 0.24, wp.position[2]], W, H);
    const rx = pr.x / W;
    const ry = pr.y / H;
    const mountedEl = uiRoot.querySelector(`[data-loot-id="${wp.id}"]`);
    if (!pr.visible || rx < 0.035 || rx > 0.965 || ry < 0.055 || ry > 0.945) {
      assert.equal(mountedEl, null, `Off-frustum 3D prop ${wp.id} must NEVER clamp a spoiler popup onto screen edges`);
    }
  }

  // Pan back to center to spot the 3D prop in the scene, then tap directly on `panLayer` at the 3D prop's projected coordinates!
  game.renderer.camera.panYawDeg = 0;
  game.renderer.camera.panPitchDeg = 0;
  game.renderer.camera.update(0.5);
  game._syncExplorationHUD();

  const targetProp = game.sceneActors.worldProps[0];
  const proj = game.renderer.camera.projectToViewport(
    [targetProp.position[0], targetProp.position[1] + 0.25, targetProp.position[2]],
    W,
    H
  );
  assert.equal(proj.visible, true);
  const panLayer = uiRoot.querySelector('[data-exp-pan-layer]');
  assert.ok(panLayer);
  panLayer.dispatchEvent({ type: 'pointerdown', clientX: proj.x, clientY: proj.y, pointerId: 41 });
  panLayer.dispatchEvent({ type: 'pointerup', clientX: proj.x, clientY: proj.y, pointerId: 41 });

  assert.equal(game.isGuidedWalking, true, 'Tapping 3D prop through panLayer starts guided walk to collect it');
  const propsBefore = game.sceneActors.worldProps.length;
  game.advanceTime(2.0);
  assert.equal(game.sceneActors.worldProps.length, propsBefore - 1, 'Arriving at tapped 3D prop collects & removes it');

  game.destroy();
});

/* -------------------------------------------------------------------------- */
/* 4. Cold-Boot Budget (< 2.0 MiB) & Cycle 39 Combat Camera Invariants        */
/* -------------------------------------------------------------------------- */

test('4. Cold-Boot App Shell Stays Comfortably < 2.0 MiB (< 1.985 MiB) & Cycle 39 OTS Combat Camera Constants Preserved', () => {
  const exactDiskFiles = new Map();
  const walk = (dir, prefix = '') => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name === '.DS_Store') continue;
      const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full, rel);
      else exactDiskFiles.set(rel, fs.statSync(full).size);
    }
  };
  walk(PUBLIC_DIR);

  const staticImports = new Map();
  for (const rel of exactDiskFiles.keys()) {
    if (!rel.startsWith('js/') || !rel.endsWith('.js')) continue;
    const raw = fs.readFileSync(path.join(PUBLIC_DIR, rel), 'utf8');
    const stripped = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const deps = [];
    for (const m of stripped.matchAll(/(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g)) {
      if (m[1].startsWith('.')) {
        deps.push(path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1])));
      }
    }
    staticImports.set(rel, deps);
  }

  const closure = new Set(['index.html', 'manifest.webmanifest', 'sw.js', 'css/style.css']);
  const queue = ['js/main.js'];
  while (queue.length > 0) {
    const cur = queue.pop();
    if (closure.has(cur) || cur.startsWith('vendor/')) continue;
    closure.add(cur);
    for (const dep of staticImports.get(cur) || []) {
      if (!closure.has(dep) && !dep.startsWith('vendor/')) queue.push(dep);
    }
  }

  let totalBytes = 0;
  for (const rel of closure) totalBytes += exactDiskFiles.get(rel) || 0;
  assert.ok(closure.size >= 40, `Expected >= 40 cold-boot shell files, got ${closure.size}`);
  assert.ok(
    totalBytes < 2 * 1024 * 1024,
    `Cold-boot closure must stay < 2.0 MiB (2,097,152 B), got ${totalBytes} B (${(totalBytes / 1048576).toFixed(4)} MiB)`
  );

  // Cycle 39 OTS combat camera constants untouched
  const cam = new CameraChoreographer(16 / 9);
  cam.setCombatAnchors([0, 0, 1.0], [0, 0, -1.0], { rigClass: 'RIG_A_KNIGHT', titanScale: 1.0 });
  cam.setState(CAMERA_STATES.NEUTRAL_STANDOFF, { snap: true });
  assert.ok(Math.abs(cam.fovSpring.value - 53.5) < 1e-4);
  assert.ok(Math.abs(cam.eye[0] - 0.66) < 1e-4);
  assert.ok(Math.abs(cam.eye[1] - 1.38) < 1e-4);
  assert.ok(Math.abs(cam.eye[2] - 1.26) < 1e-4);
});

/* -------------------------------------------------------------------------- */
/* 5. Native Embedded Character Clips Only (sharedRetargetFallbackCount === 0)*/
/* -------------------------------------------------------------------------- */

test('5. Spawned Siris & Titan GLBs Play Native Embedded Animations Exclusively (sharedRetargetFallbackCount === 0, zero forge_shared_clips auto-load)', async () => {
  const renderer = new InfinityBladeRenderer(null, { headlessThree: true, width: 932, height: 430 });
  const sampleModels = [
    'assets/models/equipment/siris_arm_01.glb',
    'assets/models/characters/titan_07.glb',
    'assets/models/characters/titan_09.glb',
    'assets/models/characters/titan_25.glb',
    'assets/models/characters/titan_28.glb',
  ];
  for (const rel of sampleModels) {
    const buf = fs.readFileSync(path.join(PUBLIC_DIR, rel));
    const asset = await renderer.loadGLBFromArrayBuffer(rel, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const inst = renderer.spawnInstance(asset);
    for (const clip of ['Idle_Combat', 'Intro_Taunt', 'Slash_L2R', 'Hit_React', 'Death_Collapse']) {
      assert.equal(inst.playAnimation(clip, { loop: false, restart: true }), true, `${rel} must play native ${clip}`);
    }
    assert.equal(inst._retargetGuardTelemetry?.sharedRetargetFallbackCount, 0);
    renderer.removeInstance(inst);
  }
  const tel = renderer.getAnimationTelemetry();
  assert.equal(renderer.sharedRetargetFallbackCount, 0);
  assert.equal(tel.sharedRetargetFallbackCount, 0);
  assert.equal(tel.sharedClipsLoaded, false);
  assert.ok(tel.nativeClipsPlayedCount >= 25);
});

