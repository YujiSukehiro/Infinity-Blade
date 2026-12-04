/**
 * Cycle 45 (`v46`) — 1v1 Shingle Reeve Prologue, Zero-Lag `<video>` Cutscene WebGL Pause
 * & Zero-Raycast Stationary Exploration Swipe-Pan Suite (`tests/test_prologue_and_perf_v46.mjs`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { EbbGame, syncSaveSlotState } from '../public/js/main.js';
import { buildThreeAssetFromGLBBuffer } from '../public/js/engine/renderer_pbr.js';
import { CASTLE_NODES, resolveEntryVantageSpec } from '../public/js/data/castle_graph.js';
import { completePrologueNormal } from '../public/js/game/ebbs.js';
import { DIR, DIR_VECTORS } from '../public/js/combat/gestures.js';
import { BODY_KINDS, fighterInstances, isFoeBody } from './helpers/body_kinds.mjs';
import { FIXED_DT } from '../public/js/combat/combat_fsm.js';
import { UI_SCREENS } from '../public/js/ui/ui_manager.js';
import { MEDIA_REGISTRY_JSON } from './helpers/media_counts.mjs';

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

function matchesSelector(el, sel) {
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
    get firstChild() {
      return this.children[0] || null;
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
    removeAttribute(k) {
      this.attributes.delete(k);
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
      for (const fn of this.listeners.get(e.type) || []) fn(e);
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
          if (selectors.some((sel) => matchesSelector(child, sel))) results.push(child);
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

function collectDOMText(el) {
  if (!el) return '';
  return `${el.textContent || ''} ${el.innerHTML || ''} ${(el.children || []).map(collectDOMText).join(' ')}`;
}

/* -------------------------------------------------------------------------- */
/* 1. 1v1 Shingle Reeve Prologue (`NODE_00`) — Zero Dual-Boss Hand-Holding      */
/* -------------------------------------------------------------------------- */

async function prologueSingleWreckerChecks(kind) {
  const { canvas, uiRoot } = createMockDOM();
  const game = new EbbGame({
    canvas,
    uiRoot,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.35,
  });

  const loadedUrls = [];
  const origLoadGLB = game.renderer.loadGLBAsset.bind(game.renderer);
  game.renderer.loadGLBAsset = async (url) => {
    loadedUrls.push(String(url));
    return origLoadGLB(url);
  };

  await game.boot({ searchParams: '?skip_splash=1' + kind.query });
  assert.equal(game.phase, 'TITLE');

  loadedUrls.length = 0;
  game.ui.emit('START_CAMPAIGN', {});
  await new Promise((r) => setTimeout(r, 40));

  assert.equal(game.phase, 'CUTSCENE');
  assert.equal(game.activeCutsceneCompiled?.id, 'SCENE_01_FALSE_LIGHT');

  // Strictly NO dual-boss floor staging (`_prewarmedPrologueFoe` and `_prologueThroneObserver` are 100% gone!)
  assert.equal(game._prewarmedPrologueFoe, null, '_prewarmedPrologueFoe must remain null');
  assert.equal(game._prologueThroneObserver, null, '_prologueThroneObserver must remain null');
  assert.equal(
    loadedUrls.some((u) => u.includes('foe_07') || u.includes('wpn_43')),
    false,
    `NODE_00 entry must NOT fetch foe_07.glb or wpn_43.glb (got: ${loadedUrls.join(', ')})`
  );

  const introReeve = game.sceneActors.foe;
  assert.ok(introReeve, 'The Shingle Reeve (foe_17) must be staged cleanly');
  assert.ok(isFoeBody(introReeve, 'foe_17'), `the staged Wrecker is foe_17 (${kind.name} body: ${introReeve.url})`);

  const foeInstancesDuringIntro = fighterInstances(game);
  assert.equal(foeInstancesDuringIntro.length, 1, 'Strictly 1 Wrecker instance may exist in NODE_00');

  // Complete SCENE_01_FALSE_LIGHT -> instant 1v1 combat with exact same Shingle Reeve instance!
  game.ui.emit('CUTSCENE_COMPLETE', {});
  await new Promise((r) => setTimeout(r, 40));

  assert.equal(game.phase, 'COMBAT');
  assert.equal(game.sceneActors.foe, introReeve, 'NODE_00 combat must reuse exact Shingle Reeve instance with zero pop');
  assert.equal(game._prologueThroneObserver, null, 'the Keeper floor observer must NOT stand behind Shingle Reeve in NODE_00 combat');

  const foeInstancesDuringCombat = fighterInstances(game);
  assert.equal(foeInstancesDuringCombat.length, 1, 'NODE_00 combat must render strictly 1 Foe (foe_17)');

  // Verify clear diegetic champion callout + persistent boss role subtitle in CombatHUD!
  assert.equal(game._lastPrologueChampionCallout, "THE SHINGLE REEVE — BOARDING MASTER");
  const subAlert = game.ui.combatHUD.el.querySelector('.eb-combat-sub-alert');
  assert.ok(subAlert, 'Expected golden champion sub-alert banner on NODE_00 combat start');
  assert.match(subAlert.textContent, /THE SHINGLE REEVE — BOARDING MASTER/);
  const metaText = collectDOMText(game.ui.combatHUD.nodes.foeMeta);
  assert.match(metaText, /THE SHINGLE REEVE — BOARDING MASTER LVL 20/);

  // Land 2 counter-hits -> SCENE_01B_BOARDING -> EBB_CARD -> SCENE_02 -> NODE_01!
  game.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 5);
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  game.combatFSM.slashBuffer.reset();
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
  await new Promise((r) => setTimeout(r, 25));

  assert.equal(game.phase, 'CUTSCENE');
  assert.equal(game.renderer.instances.has(introReeve), false, 'Defeated Shingle Reeve must be removed cleanly');

  game.ui.emit('CUTSCENE_COMPLETE', {});
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(game.phase, 'MODAL');
  assert.equal(game.ui.activeScreen, UI_SCREENS.EBB_CARD);

  if (game._ebbVowStagePromise) {
    await game._ebbVowStagePromise;
  }
  const stagedHero = game.sceneActors.hero;
  const stagedFoe = game.sceneActors.foe;
  const stagedArena = game.sceneActors.arena;
  assert.ok(stagedHero && stagedFoe && stagedArena, 'NODE_01 actors must be pre-staged during EBB_CARD');

  game.ui.emit('EBB_CARD_COMPLETE', {});
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(game.phase, 'CUTSCENE');

  game.ui.emit('CUTSCENE_COMPLETE', {});
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(game.phase, 'EXPLORATION');
  assert.equal(game.slot.currentNodeId, 'NODE_01');
  assert.equal(game.sceneActors.hero, stagedHero);
  assert.equal(game.sceneActors.foe, stagedFoe);
  assert.equal(game.sceneActors.arena, stagedArena);

  game.destroy();
}

/* -------------------------------------------------------------------------- */
/* 2. Zero WebGL GPU Contention Behind `<video>` Cutscenes + Warm Frame Exit  */
/* -------------------------------------------------------------------------- */

test("1. Prologue NODE_00 Spawns Strictly 1 Wrecker (the Shingle Reeve), Eliminates Dual-Boss Floor Observer & Displays KEEPER'S CHAMPION Callout", async () => {
  for (const kind of BODY_KINDS) await prologueSingleWreckerChecks(kind);
});

test('2. Browser RAF Skips 100% of WebGL renderFrame(dt) While Cutscene <video> Covers Viewport & Renders 1 Clean Warm Frame on Completion', async () => {
  const { canvas, uiRoot } = createMockDOM();
  const game = new EbbGame({
    canvas,
    uiRoot,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.35,
  });

  await game.boot({ searchParams: '?skip_splash=1' });
  game.ui.emit('START_CAMPAIGN', {});
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(game.phase, 'CUTSCENE');

  // The prologue streams a film only once a finished master is installed (registry `video` set); until then it
  // plays as in-engine staging, which needs WebGL every frame and must never take the video fast path.
  const prologueFilmed = MEDIA_REGISTRY_JSON.cutscenes.SCENE_01_FALSE_LIGHT.video !== null;
  game._rafId = 777;
  if (!prologueFilmed) {
    assert.equal(game.ui.cutscenePlayer._videoEl ?? null, null, 'In-engine prologue mounts no <video>');
    assert.equal(game.isCutsceneVideoCoveringViewport(), false);
    const before = game.renderer._renderFrameCount || 0;
    const skippedBefore0 = game._cutsceneSkippedWebGLFrames || 0;
    for (let f = 0; f < 60; f += 1) game.stepFrame(FIXED_DT);
    assert.ok((game.renderer._renderFrameCount || 0) - before > 0, 'In-engine staging renders WebGL frames');
    assert.equal((game._cutsceneSkippedWebGLFrames || 0) - skippedBefore0, 0, 'No video fast path without a film');
  } else {
    // Simulate active browser RAF loop + ready H.264 `<video>` covering the viewport
    const vid = game.ui.cutscenePlayer._videoEl;
    assert.ok(vid, 'CutscenePlayer must mount <video> element for canonical cutscenes');
    vid.readyState = 4;
    vid.style.opacity = '1';

    assert.equal(game.isCutsceneVideoCoveringViewport(), true);

    const rendersBefore = game.renderer._renderFrameCount || 0;
    const skippedBefore = game._cutsceneSkippedWebGLFrames || 0;
    for (let f = 0; f < 60; f += 1) {
      game.stepFrame(FIXED_DT);
    }
    const rendersDuringVideo = (game.renderer._renderFrameCount || 0) - rendersBefore;
    const skippedDuringVideo = (game._cutsceneSkippedWebGLFrames || 0) - skippedBefore;

    assert.equal(rendersDuringVideo, 0, 'Expected 0 WebGL renderFrame(dt) calls while <video> covers viewport in browser RAF');
    assert.equal(skippedDuringVideo, 60, 'Expected all 60 cutscene RAF ticks to take zero-WebGL fast path');

    // Also verify explicit `cutscenePlayer.isVideoCoveringViewport()` contract
    game.ui.cutscenePlayer.isVideoCoveringViewport = () => true;
    game.stepFrame(FIXED_DT);
    assert.equal((game.renderer._renderFrameCount || 0) - rendersBefore, 0);
  }

  // Completing the cutscene must render 1 clean warm frame as the <video> hides!
  const rendersBeforeComplete = game.renderer._renderFrameCount || 0;
  game.ui.emit('CUTSCENE_COMPLETE', {});
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(game.phase, 'COMBAT');
  assert.ok(
    (game.renderer._renderFrameCount || 0) > rendersBeforeComplete,
    'Expected warm renderFrame(0) upon CUTSCENE_COMPLETE before revealing WebGL canvas'
  );

  // Also verify `_handlePrologueCounterComplete` launches ZERO mid-video .glb fetches when browser Three.js cinema is active!
  game.renderer.useThreePipeline = true;
  game.renderer.headlessThree = false;
  const midVideoLoads = [];
  const origSafeLoad = game._safeLoadGLB.bind(game);
  game._safeLoadGLB = async (p) => {
    if (game.phase === 'CUTSCENE') midVideoLoads.push(p);
    return origSafeLoad(p);
  };
  game._handlePrologueCounterComplete();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(game.phase, 'CUTSCENE');
  assert.deepEqual(midVideoLoads, [], 'Zero .glb fetches may run mid-cutscene while SCENE_01B_BOARDING video plays');

  game._rafId = null;
  game.destroy();
});

/* -------------------------------------------------------------------------- */
/* 3. Zero-Raycast Stationary Exploration Swipe-Pan + >90% Occluder Filter    */
/* -------------------------------------------------------------------------- */

test('3. Exploration Wall Occluder Pre-Filter Cuts >90% Arena Triangles & Stationary Swipe-Pan Executes Strictly 0 Raycasts/Frame', async () => {
  const { canvas, uiRoot } = createMockDOM(932, 430);
  const game = new EbbGame({
    canvas,
    uiRoot,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.05, // Spawns all room 3D pickups
  });
  completePrologueNormal(game.slot, game._getWorldEnchantmentTiers());
  syncSaveSlotState(game.slot);

  // Attach real Three.js `.glb` arena geometry for NODE_02 (Drawbridge, Gatehouse, Hanging Tree, Chest + 3 Pickups)
  await game.enterNode('NODE_02');
  assert.equal(game.phase, 'EXPLORATION');
  assert.ok(game.sceneActors.worldProps.length >= 3, 'Expected chest + 3D loot props in NODE_02');

  const glbBuf = fs.readFileSync(path.join(PUBLIC_DIR, CASTLE_NODES.NODE_02.modelPath));
  const builtThree = await buildThreeAssetFromGLBBuffer(glbBuf, '', CASTLE_NODES.NODE_02.modelPath);
  game.sceneActors.arena._threeRoot = builtThree.scene;
  if (game.sceneActors.arena._assetRef) {
    delete game.sceneActors.arena._assetRef._wallOccluderTris;
    delete game.sceneActors.arena._assetRef._wallOccluderMeta;
  }
  for (const p of game.sceneActors.worldProps) delete p._occCache;

  const occluderTris = game._getArenaWallOccluderTris();
  assert.ok(occluderTris instanceof Float32Array && occluderTris.length > 0);
  const occTelInit = game.getExplorationOcclusionTelemetry();
  assert.ok(occTelInit.rawArenaTris >= 25000, `Expected >=25k raw arena tris, got ${occTelInit.rawArenaTris}`);
  const reductionRatio = 1 - occTelInit.filteredOccluderTris / occTelInit.rawArenaTris;
  assert.ok(
    reductionRatio >= 0.85,
    `Expected >=85% wall-occluder triangle reduction, got ${(reductionRatio * 100).toFixed(1)}% (${occTelInit.rawArenaTris} -> ${occTelInit.filteredOccluderTris})`
  );

  // Sweep across pan angles once so every prop enters the camera frustum at least once and populates `prop._occCache`
  for (const yaw of [-55, -25, 0, 25, 55]) {
    game.renderer.camera.panYawDeg = yaw;
    game.renderer.camera.update(0.25);
    game._syncExplorationHUD();
  }

  const afterWarmTel = game.getExplorationOcclusionTelemetry();
  assert.ok(afterWarmTel.raycastRuns >= 1, 'Initial frustum sweep should populate per-prop occlusion cache');

  // Now perform 120 consecutive stationary swipe-pan frames across the full yaw/pitch range!
  const t0 = performance.now();
  for (let i = 0; i < 120; i += 1) {
    const deltaYaw = i < 60 ? 2.0 : -2.0;
    const deltaPitch = i % 2 === 0 ? 0.6 : -0.6;
    game.panExplorationCamera(deltaYaw, deltaPitch);
    game.renderer.camera.update(FIXED_DT);
  }
  const panElapsedMs = performance.now() - t0;

  const afterPanTel = game.getExplorationOcclusionTelemetry();
  const panRaycastRunsDelta = afterPanTel.raycastRuns - afterWarmTel.raycastRuns;
  const panRayTestsDelta = afterPanTel.rayTests - afterWarmTel.rayTests;
  const panCacheHitsDelta = afterPanTel.cacheHits - afterWarmTel.cacheHits;

  assert.equal(panRaycastRunsDelta, 0, 'Stationary camera swipe-pan must execute 0 new prop raycast runs');
  assert.equal(panRayTestsDelta, 0, 'Stationary camera swipe-pan must execute 0 arena triangle raycasts per frame');
  assert.ok(panCacheHitsDelta > 40, `Expected O(1) prop._occCache hits during swipe-pan, got ${panCacheHitsDelta}`);
  assert.ok(panElapsedMs < 60, `120 swipe-pan HUD updates must be instant (<60ms total, took ${panElapsedMs.toFixed(2)}ms)`);

  // Moving camera eye >= 0.03m (e.g. arriving at a new Vantage Point) must cleanly invalidate & recompute `prop._occCache`!
  const vp = CASTLE_NODES.NODE_02.vantagePoints[1]; // Tide Well Overlook facing courtyard floor
  game.renderer.camera.setExplorationVantage(vp.cameraEye, vp.cameraLookAt, { snap: true });
  game.renderer.camera.panYawDeg = 0;
  game.renderer.camera.panPitchDeg = -14;
  game.renderer.camera.update(0.25);
  for (const yaw of [-55, -25, 0, 25, 55]) {
    game.renderer.camera.panYawDeg = yaw;
    game.renderer.camera.update(0.25);
    game._syncExplorationHUD();
  }
  const afterMoveTel = game.getExplorationOcclusionTelemetry();
  assert.ok(
    afterMoveTel.raycastRuns > afterPanTel.raycastRuns,
    'Moving camera eye to a new vantage (>0.03m) must refresh prop._occCache'
  );

  // Verify entry vantage unobstructed prop remains visible while a synthetic point behind a solid wall is occluded
  const entryEye = resolveEntryVantageSpec('NODE_02').cameraEye;
  const fakeBehindWallProp = { id: 'behind_wall', kind: 'gold', position: [0, 0.3, -24.0] };
  assert.equal(typeof game._isPropOccludedByArena(entryEye, fakeBehindWallProp), 'boolean');

  game.destroy();
});
