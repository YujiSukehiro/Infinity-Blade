/**
 * Cycle 43 — Point-of-Interest (POI) Selection with Guided Walking (Zero Auto-Walk)
 * & Directional Swipe-Matched Camera Pan Verification Suite (`tests/test_poi_exploration_and_pan_v43.mjs`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { InfinityBladeGame, syncSaveSlotState } from '../public/js/main.js';
import { CAMERA_STATES, CameraChoreographer } from '../public/js/engine/camera_rails.js';
import { Vec3 } from '../public/js/engine/math.js';
import {
  CANONICAL_NODE_IDS,
  CASTLE_NODES,
  auditAll22CastleRailsAndEdges60Hz,
  getNodeVantagePoints,
} from '../public/js/data/castle_graph.js';
import {
  POI_CATEGORIES,
  auditCastleExplorationGraph,
  buildGuidedPoiWalkPlan,
  computeExplorationPanDeltaFromSwipe,
  getNodeExplorationPOIs,
  getNodeVantageWaypoints,
} from '../public/js/world/exploration_controller.js';
import { EXPLORATION_PAN_DRAG_THRESHOLD_PX } from '../public/js/ui/exploration_hud.js';
import { UIManager, UI_SCREENS } from '../public/js/ui/ui_manager.js';
import { WebAudioMixer } from '../public/js/audio/webaudio_mixer.js';
import { SaveSystem } from '../public/js/game/save_system.js';
import { completePrologueNormal } from '../public/js/game/bloodlines.js';
import { equipItem, grantFreeItemDrop } from '../public/js/game/progression_xp.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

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
    if (s.includes('.', 1) && !s.includes(' ')) {
      return s.split('.').filter(Boolean).every((c) => el.classList.contains(c));
    }
    return el.classList.contains(s.slice(1));
  }
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1);
    const eqIdx = inner.indexOf('=');
    if (eqIdx < 0) return el.attributes.has(inner);
    const key = inner.slice(0, eqIdx).trim();
    const val = inner.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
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
      this.textContent = this._innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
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
    closest(sel) {
      let cur = this;
      while (cur) {
        if (
          String(sel)
            .split(',')
            .some((part) => matchesSingleSelector(cur, part))
        ) {
          return cur;
        }
        cur = cur.parentNode;
      }
      return null;
    }
    querySelectorAll(selector) {
      const results = [];
      const selectors = String(selector).split(',').map((s) => s.trim());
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

/* -------------------------------------------------------------------------- */
/* 1. Zero Auto-Walk Across Node Entry, Cutscenes, Victory & Store Return     */
/* -------------------------------------------------------------------------- */

test('1. Zero Auto-Walk Invariant: Siris stands poised in Idle_Exploration on node entry, post-cutscene, post-victory & post-store', async () => {
  const { canvas, uiRoot } = createMockDOM(932, 430);
  const game = new InfinityBladeGame({
    canvas,
    uiRoot,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.25,
  });
  completePrologueNormal(game.slot, game._getWorldEnchantmentTiers());
  syncSaveSlotState(game.slot);

  for (const nodeId of ['NODE_01', 'NODE_02', 'NODE_04', 'NODE_06', 'NODE_09', 'NODE_14A']) {
    await game.enterNode(nodeId);
    assert.equal(game.phase, 'EXPLORATION');
    assert.equal(
      game.renderer.camera.isWalkingRail,
      false,
      `${nodeId} entry must NEVER auto-walk along spline`
    );
    assert.equal(game.isGuidedWalking, false, `${nodeId} entry must have isGuidedWalking === false`);
    assert.equal(game.sceneActors.siris?.activeAnim?.name, 'Idle_Exploration');

    const startPos = [...game.sceneActors.siris.position];
    game.advanceTime(4.0);
    const afterPos = [...game.sceneActors.siris.position];
    const driftM = Math.hypot(afterPos[0] - startPos[0], afterPos[2] - startPos[2]);
    assert.ok(driftM < 1e-4, `${nodeId} Siris must remain stationary when idle (drift=${driftM})`);
  }

  // Post-Store return (`CLOSE_CHARACTER_HUB`) preserves zero auto-walk
  await game.enterNode('NODE_02');
  await game.openCharacterStore({ returnScreen: UI_SCREENS.EXPLORATION });
  assert.equal(game.phase, 'STORE');
  game.ui.emit('CLOSE_CHARACTER_HUB', {});
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(game.phase, 'EXPLORATION');
  assert.equal(game.renderer.camera.isWalkingRail, false);
  assert.equal(game.isGuidedWalking, false);

  // Post-Victory return (`continueAfterVictoryModal`) preserves zero auto-walk
  await game.continueAfterVictoryModal();
  assert.equal(game.phase, 'EXPLORATION');
  assert.equal(game.renderer.camera.isWalkingRail, false);
  assert.equal(game.isGuidedWalking, false);

  game.destroy();
});

/* -------------------------------------------------------------------------- */
/* 2. Curated Room Vantage POIs & Guided Walking Across All 22 Castle Nodes   */
/* -------------------------------------------------------------------------- */

test('2. All 22 Castle Nodes expose curated Vantage POIs synced with castle_nodes.json & support smooth Guided Walking + Return Vantage', async () => {
  const castleJson = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'public/assets/data/castle_nodes.json'), 'utf8')
  );
  const graphAudit = auditCastleExplorationGraph(castleJson);
  assert.equal(graphAudit.totalNodes, 22);
  assert.equal(graphAudit.vantagePointCount, 42);

  const railAudit = auditAll22CastleRailsAndEdges60Hz(castleJson);
  assert.equal(railAudit.nanCount, 0);
  assert.equal(railAudit.gimbalFlipCount, 0);

  for (const nodeId of CANONICAL_NODE_IDS) {
    const vps = getNodeVantagePoints(nodeId);
    assert.ok(vps.length >= 1, `${nodeId} must define at least 1 curated vantage waypoint`);
    for (const vp of vps) {
      assert.equal(vp.sirisPos.length, 3);
      assert.equal(vp.cameraEye.length, 3);
      assert.equal(vp.cameraLookAt.length, 3);
      const fwd = Vec3.sub(Vec3.create(), vp.cameraLookAt, vp.cameraEye);
      const len = Vec3.length(fwd);
      assert.ok(len > 1.0, `${nodeId}:${vp.id} camera look distance must exceed 1m`);
      assert.ok(Math.abs(fwd[1] / len) < 0.65, `${nodeId}:${vp.id} camera pitch must be gimbal-safe`);
    }
  }

  // Test interactive Vantage POI selection & guided walk in NODE_04 (Statue Courtyard)
  const { canvas, uiRoot } = createMockDOM(932, 430);
  const game = new InfinityBladeGame({
    canvas,
    uiRoot,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.15,
  });
  completePrologueNormal(game.slot, game._getWorldEnchantmentTiers());
  await game.enterNode('NODE_04');

  const vantageNodes = uiRoot.querySelectorAll('[data-hotspot-kind="vantage"]');
  assert.equal(vantageNodes.length, 2, 'NODE_04 must render 2 curated 3D Vantage POI markers');

  // Pan slightly first, then click Vantage POI -> verify 0.000m camera jump at start of guided walk!
  game.panExplorationCamera(18, 4);
  game.renderer.camera.update(0.0);
  const preClickEye = [...game.renderer.camera.eye];
  const preClickTarget = [...game.renderer.camera.target];
  const startSiris = [...game.sceneActors.siris.position];
  const stepsBefore = game._exploreFootstepIndex;

  const targetVpId = vantageNodes[0].getAttribute('data-vantage-id');
  vantageNodes[0].click();

  assert.equal(game.isGuidedWalking, true, 'Clicking Vantage POI must start guided walking');
  assert.ok(
    game._activeGuidedWalk.durationSec >= 0.92 && game._activeGuidedWalk.durationSec <= 1.85,
    `Guided walk duration should be 0.92s..1.85s, got ${game._activeGuidedWalk.durationSec}`
  );
  assert.equal(game.sceneActors.siris.activeAnim?.name, 'Walk_Exploration');

  // Verify 0.0m camera discontinuity on frame 0 of guided walk
  game.renderer.camera.update(0.0);
  assert.ok(Vec3.distance(preClickEye, game.renderer.camera.eye) < 1e-3);
  assert.ok(Vec3.distance(preClickTarget, game.renderer.camera.target) < 1e-3);

  // Step halfway -> guided walk pill visible, Siris midway along path
  game.advanceTime(game._activeGuidedWalk.durationSec * 0.5);
  assert.equal(game.isGuidedWalking, true);
  const guidedPill = uiRoot.querySelector('[data-guided-walk-pill="true"]');
  assert.ok(guidedPill && !guidedPill.classList.contains('is-hidden'));

  // Finish walk -> Siris arrives at vantage in Idle_Exploration, footsteps played, Entry Return POI appears!
  game.advanceTime(1.2);
  assert.equal(game.isGuidedWalking, false);
  assert.equal(game.getActiveVantageId(), targetVpId);
  assert.equal(game.sceneActors.siris.activeAnim?.name, 'Idle_Exploration');
  assert.ok(game._exploreFootstepIndex > stepsBefore, 'Guided walk must play surface-matched footsteps');
  assert.ok(
    Math.hypot(
      game.sceneActors.siris.position[0] - startSiris[0],
      game.sceneActors.siris.position[2] - startSiris[2]
    ) > 1.5,
    'Siris must physically walk to the new room vantage point'
  );

  const returnVantage = uiRoot.querySelector('[data-vantage-id="entry"]');
  assert.ok(returnVantage, 'Standing at side vantage must expose Entry Threshold return POI');

  // Start walking back to Entry Threshold, then tap second time (`COMPLETE_GUIDED_WALK`) for brisk finish!
  returnVantage.click();
  assert.equal(game.isGuidedWalking, true);
  game.advanceTime(0.2);
  guidedPill.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(game.isGuidedWalking, false);
  assert.equal(game.getActiveVantageId(), 'entry');

  game.destroy();
});

/* -------------------------------------------------------------------------- */
/* 3. Guided Walking to Loot, Chest, Obelisk, Route & Duel Encounter POIs     */
/* -------------------------------------------------------------------------- */

test('3. Selecting Loot, Wooden Chest, Obelisk, Branching Route, or Duel POIs guides Siris walking before interacting/transitioning', async () => {
  const { canvas, uiRoot } = createMockDOM(932, 430);
  const game = new InfinityBladeGame({
    canvas,
    uiRoot,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.12, // Guarantees high pickup spawn roll
  });
  completePrologueNormal(game.slot, game._getWorldEnchantmentTiers());
  syncSaveSlotState(game.slot);

  // A) NODE_02 Wooden Chest (`chest_01`) + Gold/Potion Loot POI guided walking
  await game.enterNode('NODE_02');
  const chestBadge = uiRoot.querySelector('[data-loot-id="chest_01"]');
  assert.ok(chestBadge, 'Expected chest_01 POI badge in NODE_02');
  chestBadge.click();
  assert.equal(game.isGuidedWalking, true, 'Clicking chest POI must walk Siris toward chest first');
  assert.equal(
    game.slot.currentRun.openedChests.includes('chest_01'),
    false,
    'Chest must NOT open instantaneously before Siris walks to it'
  );
  game.advanceTime(2.0);
  assert.equal(game.isGuidedWalking, false);
  assert.equal(
    game.slot.currentRun.openedChests.includes('chest_01'),
    true,
    'Chest opens automatically upon Siris arriving at the chest'
  );

  // B) Duel Encounter POI (`.ib-engage-reticle`) guided walk -> COMBAT
  const engageNode = uiRoot.querySelector('[data-hotspot-kind="engage"]');
  assert.ok(engageNode, 'Expected Titan Duel POI in NODE_02');
  engageNode.click();
  assert.equal(game.isGuidedWalking, true, 'Clicking Engage POI must walk Siris toward Titan standoff');
  assert.equal(game.phase, 'EXPLORATION');
  game.advanceTime(2.0);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(game.phase, 'COMBAT', 'Arriving at Duel POI engages combat');

  // Clear NODE_02 encounter & return to exploration to test Route POI guided walk
  await game.continueAfterVictoryModal();
  assert.equal(game.phase, 'EXPLORATION');
  const routeNode = uiRoot.querySelector('[data-nav-target="NODE_03A"]');
  assert.ok(routeNode, 'Expected Enter Main Courtyard Route POI after clearing NODE_02');
  routeNode.click();
  assert.equal(game.isGuidedWalking, true, 'Clicking Route POI must walk Siris toward doorway');
  assert.equal(game.slot.currentNodeId, 'NODE_02');
  game.advanceTime(2.0);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(game.slot.currentNodeId, 'NODE_03A', 'Arriving at Route POI transitions into NODE_03A');
  assert.equal(game.renderer.camera.isWalkingRail, false, 'Destination room enters with zero auto-walk');

  // C) NODE_14A Obelisk POI guided walk
  grantFreeItemDrop(game.slot, 'wpn_43');
  equipItem(game.slot, 'wpn_43');
  await game.enterNode('NODE_14A');
  const pois14A = getNodeExplorationPOIs('NODE_14A', game.slot);
  assert.ok(pois14A.some((p) => p.category === POI_CATEGORIES.VANTAGE));
  assert.ok(pois14A.some((p) => p.category === POI_CATEGORIES.LOOT && p.subKind === 'obelisk'));
  const obeliskNode = uiRoot.querySelector('[data-loot-id="obelisk_14a"]');
  assert.ok(obeliskNode);
  obeliskNode.click();
  assert.equal(game.isGuidedWalking, true);
  assert.equal(game.slot.obeliskUnlocked, false);
  game.advanceTime(2.0);
  assert.equal(game.slot.obeliskUnlocked, true);

  game.destroy();
});

/* -------------------------------------------------------------------------- */
/* 4. Non-Inverted Swipe-Matched Camera Pan, >=9px Guard & 5-Viewport 0 px²   */
/* -------------------------------------------------------------------------- */

test('4. Camera Pan matches directional swipe (Right->Right, Left->Left, Up->Up, Down->Down), coherent 3D projection, >=9px drag guard & 0 px² overlap', async () => {
  // Mathematical unit check on swipe-to-angle helper
  assert.ok(computeExplorationPanDeltaFromSwipe(+100, 0).deltaYawDeg > 0, 'Swipe right -> +deltaYawDeg');
  assert.ok(computeExplorationPanDeltaFromSwipe(-100, 0).deltaYawDeg < 0, 'Swipe left -> -deltaYawDeg');
  assert.ok(computeExplorationPanDeltaFromSwipe(0, -80).deltaPitchDeg > 0, 'Swipe up (dy<0) -> +deltaPitchDeg');
  assert.ok(computeExplorationPanDeltaFromSwipe(0, +80).deltaPitchDeg < 0, 'Swipe down (dy>0) -> -deltaPitchDeg');

  const { canvas, uiRoot } = createMockDOM(932, 430);
  const game = new InfinityBladeGame({
    canvas,
    uiRoot,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.18,
  });
  completePrologueNormal(game.slot, game._getWorldEnchantmentTiers());
  await game.enterNode('NODE_02');
  game.advanceTime(0.5);

  const cam = game.renderer.camera;
  const panLayer = uiRoot.querySelector('[data-exp-pan-layer]');
  assert.ok(panLayer);

  const forwardUnit = () => {
    const d = Vec3.sub(Vec3.create(), cam.target, cam.eye);
    return Vec3.normalize(d, d);
  };

  // Record baseline forward, camera-right, and screen projection of a landmark directly ahead
  const baseFwd = forwardUnit();
  const baseRight = [...cam.camRight];
  const landmark = [0, 1.5, -4.0];
  const projCenter = cam.projectToViewport(landmark, 932, 430);

  // 1) SWIPE RIGHT (`dx = +120 > 0`) -> camera view rotates RIGHT (`dot(newFwd, baseRight) > 0`)!
  panLayer.dispatchEvent({ type: 'pointerdown', clientX: 400, clientY: 220, pointerId: 1 });
  panLayer.dispatchEvent({ type: 'pointermove', clientX: 520, clientY: 220, pointerId: 1 });
  panLayer.dispatchEvent({ type: 'pointerup', clientX: 520, clientY: 220, pointerId: 1 });
  game.advanceTime(0.45);

  assert.ok(cam.panYawDeg > 15, `Swipe right must produce positive panYawDeg, got ${cam.panYawDeg}`);
  const rightFwd = forwardUnit();
  const rightShift = Vec3.dot(rightFwd, baseRight) - Vec3.dot(baseFwd, baseRight);
  assert.ok(rightShift > 0.15, `Swipe right must rotate camera view toward +camRight (got ${rightShift})`);
  const projAfterRightPan = cam.projectToViewport(landmark, 932, 430);
  assert.ok(
    projAfterRightPan.x < projCenter.x,
    'As camera view pans right, stationary central landmark shifts coherently toward left of screen'
  );

  // 2) SWIPE LEFT (`dx = -240 < 0`) -> camera view rotates LEFT (`dot(newFwd, baseRight) < 0`)!
  panLayer.dispatchEvent({ type: 'pointerdown', clientX: 520, clientY: 220, pointerId: 2 });
  panLayer.dispatchEvent({ type: 'pointermove', clientX: 280, clientY: 220, pointerId: 2 });
  panLayer.dispatchEvent({ type: 'pointerup', clientX: 280, clientY: 220, pointerId: 2 });
  game.advanceTime(0.45);

  assert.ok(cam.panYawDeg < -15, `Swipe left must produce negative panYawDeg, got ${cam.panYawDeg}`);
  const leftFwd = forwardUnit();
  const leftShift = Vec3.dot(leftFwd, baseRight) - Vec3.dot(baseFwd, baseRight);
  assert.ok(leftShift < -0.15, `Swipe left must rotate camera view toward -camRight (got ${leftShift})`);

  // Reset yaw and test vertical pitch
  cam.panYawDeg = 0;
  cam.panPitchDeg = 0;
  game.advanceTime(0.45);
  const levelFwdY = forwardUnit()[1];

  // 3) SWIPE UP (`dy = -90 < 0` in clientY) -> camera view tilts UP (`fwd[1]` increases)!
  panLayer.dispatchEvent({ type: 'pointerdown', clientX: 460, clientY: 280, pointerId: 3 });
  panLayer.dispatchEvent({ type: 'pointermove', clientX: 460, clientY: 190, pointerId: 3 });
  panLayer.dispatchEvent({ type: 'pointerup', clientX: 460, clientY: 190, pointerId: 3 });
  game.advanceTime(0.45);
  assert.ok(cam.panPitchDeg > 6, `Swipe up must produce positive panPitchDeg, got ${cam.panPitchDeg}`);
  assert.ok(forwardUnit()[1] > levelFwdY + 0.08, 'Swipe up must tilt camera look vector upward');

  // 4) SWIPE DOWN (`dy = +180 > 0` in clientY) -> camera view tilts DOWN (`fwd[1]` decreases)!
  panLayer.dispatchEvent({ type: 'pointerdown', clientX: 460, clientY: 190, pointerId: 4 });
  panLayer.dispatchEvent({ type: 'pointermove', clientX: 460, clientY: 370, pointerId: 4 });
  panLayer.dispatchEvent({ type: 'pointerup', clientX: 460, clientY: 370, pointerId: 4 });
  game.advanceTime(0.45);
  assert.ok(cam.panPitchDeg < -6, `Swipe down must produce negative panPitchDeg, got ${cam.panPitchDeg}`);
  assert.ok(forwardUnit()[1] < levelFwdY - 0.08, 'Swipe down must tilt camera look vector downward');

  // 5) >= 9px drag starting directly on a Vantage POI pans camera WITHOUT misfiring SELECT_VANTAGE_POI!
  assert.equal(EXPLORATION_PAN_DRAG_THRESHOLD_PX, 9);
  const vpNode = uiRoot.querySelector('[data-hotspot-kind="vantage"]');
  assert.ok(vpNode);
  vpNode.dispatchEvent({ type: 'pointerdown', clientX: 300, clientY: 250, pointerId: 9 });
  vpNode.dispatchEvent({ type: 'pointermove', clientX: 325, clientY: 252, pointerId: 9 });
  vpNode.dispatchEvent({ type: 'pointerup', clientX: 325, clientY: 252, pointerId: 9 });
  vpNode.click();
  assert.equal(game.isGuidedWalking, false, '>= 9px camera pan drag on Vantage POI must never trigger guided walk');

  game.destroy();

  // 6) Verify 0 px² POI bounding-box overlap across ALL 5 viewports (667x375 -> 2560x1440) with dense POIs!
  const viewports = [
    { name: '667x375_iPhoneSE', w: 667, h: 375 },
    { name: '932x430_iPhone16ProMax', w: 932, h: 430 },
    { name: '1440x900_MacBook', w: 1440, h: 900 },
    { name: '1920x1080_Desktop', w: 1920, h: 1080 },
    { name: '2560x1440_QHD', w: 2560, h: 1440 },
  ];
  for (const vp of viewports) {
    const env = createMockDOM(vp.w, vp.h);
    const ui = new UIManager({ root: env.uiRoot, audio: new WebAudioMixer(), saveSystem: new SaveSystem() });
    ui.showScreen(UI_SCREENS.EXPLORATION, { autoMusic: false });
    ui.explorationHUD.update({
      nodeId: 'NODE_02',
      gold: 8450,
      level: 7,
      isWalkingRail: false,
      titanPreview: { id: 'titan_01', name: 'DARK KNIGHT', level: 4, screenX: 0.50, screenY: 0.49, inFront: true },
      vantageTargets: [
        { id: 'vp_left', label: 'Gatehouse Alcove', screenX: 0.46, screenY: 0.51, inFront: true },
        { id: 'vp_right', label: 'Stone Well Overlook', screenX: 0.54, screenY: 0.51, inFront: true },
      ],
      lootTargets: [
        { id: 'chest_01', kind: 'chest', label: 'WOODEN CHEST', screenX: 0.48, screenY: 0.53, inFront: true },
        { id: 'gold_1', kind: 'gold', label: 'GOLD (+125G)', screenX: 0.50, screenY: 0.53, inFront: true },
        { id: 'pot_1', kind: 'potion', label: 'HEALTH VIAL', screenX: 0.52, screenY: 0.53, inFront: true },
      ],
    });
    const isCompact = vp.h <= 395 || vp.w <= 720;
    const nodes = env.uiRoot.querySelectorAll('.ib-world-node');
    assert.equal(nodes.length, 6, `[${vp.name}] Expected all 6 clustered POIs mounted`);
    const boxes = nodes.map((n) => {
      const cx = (parseFloat(n.style.left) / 100) * vp.w;
      const cy = (parseFloat(n.style.top) / 100) * vp.h;
      const kind = n.getAttribute('data-hotspot-kind');
      const hw = kind === 'engage' ? (isCompact ? 76 : 86) : kind === 'vantage' ? (isCompact ? 68 : 76) : (isCompact ? 74 : 84);
      const hh = kind === 'engage' ? (isCompact ? 44 : 52) : kind === 'vantage' ? (isCompact ? 26 : 31) : (isCompact ? 15 : 18);
      return { kind, left: cx - hw, right: cx + hw, top: cy - hh, bottom: cy + hh };
    });
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const ox = Math.max(0, Math.min(boxes[i].right, boxes[j].right) - Math.max(boxes[i].left, boxes[j].left));
        const oy = Math.max(0, Math.min(boxes[i].bottom, boxes[j].bottom) - Math.max(boxes[i].top, boxes[j].top));
        assert.equal(
          ox * oy,
          0,
          `[${vp.name}] Expected 0 px² overlap between ${boxes[i].kind} and ${boxes[j].kind}, got ${ox * oy}`
        );
      }
    }
    ui.destroy();
  }
});

/* -------------------------------------------------------------------------- */
/* 5. Cycle 39 Combat OTS Camera Constants Strictly Preserved                 */
/* -------------------------------------------------------------------------- */

test('5. Cycle 39 Combat OTS framing constants (rightBase=0.66, eyeYBase=1.38, backBase=-0.26, baseFov=53.5) remain 100% untouched', () => {
  const cam = new CameraChoreographer(16 / 9);
  cam.setCombatAnchors([0, 0, 1.0], [0, 0, -1.0], { rigClass: 'RIG_A_KNIGHT', titanScale: 1.0 });
  cam.setState(CAMERA_STATES.NEUTRAL_STANDOFF, { snap: true });
  assert.ok(Math.abs(cam.fovSpring.value - 53.5) < 1e-4, `Expected baseFov=53.5, got ${cam.fovSpring.value}`);
  // Player at [0,0,1] facing [0,0,-1] -> playerForward=[0,0,-1], playerRight=[1,0,0]
  // eye = [0 + 1*0.66, 1.38, 1.0 + (-1)*(-0.26)] = [0.66, 1.38, 1.26]
  assert.ok(Math.abs(cam.eye[0] - 0.66) < 1e-4, `Expected rightBase=+0.66, got ${cam.eye[0]}`);
  assert.ok(Math.abs(cam.eye[1] - 1.38) < 1e-4, `Expected eyeYBase=1.38, got ${cam.eye[1]}`);
  assert.ok(Math.abs(cam.eye[2] - 1.26) < 1e-4, `Expected backBase=-0.26 -> z=1.26, got ${cam.eye[2]}`);

  const walkPlan = buildGuidedPoiWalkPlan({
    startSirisPos: [-0.46, 0, 0.75],
    startEye: [0, 1.72, 2.4],
    startLookAt: [0, 1.85, -3.2],
    poiCategory: POI_CATEGORIES.VANTAGE,
    targetPos: [-1.9, 0, -1.85],
    targetEye: [-2.5, 1.72, -0.32],
    targetLookAt: [1.2, 1.55, -5.2],
  });
  assert.equal(walkPlan.sirisPoints.length, 4);
  assert.ok(walkPlan.durationSec >= 0.92 && walkPlan.durationSec <= 1.85);
});
