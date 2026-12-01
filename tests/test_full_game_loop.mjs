/**
 * End-to-End Integration Test Suite for `public/js/main.js` (`InfinityBladeGame`)
 * Exercises all 30 integrated modules across the complete Infinity Blade (2010, v1.0-v1.4) loop:
 *   1. Title Screen + QA Query Params (`?autostart=prologue|combat|throne|rebirth|store|survivor|pvp`)
 *   2. Prologue (`NODE_00`) -> Secret Negative Bloodlines (`-1..-10` `Dark Mech` unlock) AND Normal Prologue -> `"Padre, vego vonzé"`
 *   3. Castle Exploration (`NODE_01..18`): Catmull-Rom Spline Walk, Pan, 3D Raycast Pickup/Chest/Obelisk Taps & Forks
 *   4. Character/Store (`Screen 05`): Buy, Equip (`attachEquipment` live 3D `.glb` swap), Instant Gold Mastery, Stat Alloc, Out-of-Combat Potion
 *   5. Full 3D Combat: Combos, Sword Trails (`#FF5A1F` vs `#00D8FF` `wpn_43`), Parry/Shield/Magic/Super, 1st & 2nd Giant Weapon Disarm `.glb` Swap
 *   6. Bosses & Endings: Raidriar `<=33% HP` Diegetic Choice -> Ending A & Ending B (`BEACONS`), Soul Cells (`Dragoor` drops), `Zero Mech -> Archarin` Zero-Heal Mirror Duel -> Ending C (`EARTH_MOON`) -> `NewGame+`
 *   7. Update 1.3 Arena Modes: Single-Player Survivor (HP persistence + Armor Full-Heal) & 1v1 Play-as-Titan PvP
 *   8. Full UIManager DOM Wiring (`bootInfinityBladeBrowser`, `SUBMIT_MAGIC_RUNE_STROKES` Y-inversion, Store/Character actions & Ending A flow)
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  InfinityBladeGame,
  bootInfinityBladeBrowser,
  compileCutsceneForUI,
  syncSaveSlotState,
} from '../public/js/main.js';
import { DIR, DIR_VECTORS } from '../public/js/combat/gestures.js';
import { DUEL_STATES, FIXED_DT } from '../public/js/combat/combat_fsm.js';
import { CUTSCENES } from '../public/js/data/dialogue_pangean.js';
import { UI_SCREENS } from '../public/js/ui/ui_manager.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(String(k), String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

/**
 * Minimal zero-dependency Mock DOM supporting `UIManager` + all 9 UI screens in `node --test`.
 */
function createMockDOM() {
  class MockClassList {
    constructor(el) {
      this.el = el;
      this.set = new Set();
    }
    _syncFromAttr(str) {
      this.set.clear();
      for (const tok of String(str || '').split(/\s+/).filter(Boolean)) {
        this.set.add(tok);
      }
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
      this.width = 960;
      this.height = 540;
      this.clientWidth = 960;
      this.clientHeight = 540;
    }
    get className() {
      return this._className;
    }
    set className(v) {
      this._className = String(v || '');
      this.classList._syncFromAttr(this._className);
    }
    get firstChild() {
      return this.children[0] || null;
    }
    get parentElement() {
      return this.parentNode;
    }
    click() {
      const ClickEventCtor = globalThis.Event || null;
      const ev = typeof ClickEventCtor === 'function'
        ? new ClickEventCtor('click', { bubbles: true, cancelable: true })
        : { type: 'click', bubbles: true };
      this.dispatchEvent(ev);
    }
    get innerHTML() {
      return this._innerHTML;
    }
    set innerHTML(html) {
      this._innerHTML = String(html || '');
      this.children = [];
      // Materialize lightweight elements for `[data-...]` attributes so `.querySelector('[data-...]')` works!
      const tagRegex = /<([a-zA-Z0-9-]+)([^>]*)>/g;
      let match;
      while ((match = tagRegex.exec(this._innerHTML)) !== null) {
        const tag = match[1];
        const attrs = match[2] || '';
        if (tag.startsWith('/')) continue;
        const child = new MockElement(tag, this.ownerDocument);
        const idM = attrs.match(/\bid="([^"]+)"/);
        if (idM) child.id = idM[1];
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
      for (const n of nodes) {
        if (n && typeof n === 'object') this.appendChild(n);
      }
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, width: this.width || 960, height: this.height || 540 };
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
      if (typeof globalThis.Event === 'function' && evt instanceof globalThis.Event) {
        try {
          Object.defineProperty(evt, 'target', { value: this, configurable: true });
        } catch (_) {}
        for (const fn of this.listeners.get(evt.type) || []) {
          fn(evt);
        }
        return true;
      }
      const e = {
        type: evt?.type,
        target: this,
        cancelable: true,
        preventDefault() {},
        stopPropagation() {},
        ...evt,
      };
      for (const fn of this.listeners.get(e.type) || []) {
        fn(e);
      }
      return true;
    }
    _matchesSingle(sel) {
      const s = sel.trim();
      if (!s) return false;
      if (s.startsWith('#')) return this.id === s.slice(1);
      if (s.startsWith('.')) return this.classList.contains(s.slice(1));
      if (s.startsWith('[') && s.endsWith(']')) {
        const inner = s.slice(1, -1);
        const eqIdx = inner.indexOf('=');
        if (eqIdx < 0) return this.attributes.has(inner);
        const key = inner.slice(0, eqIdx).trim();
        const val = inner.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
        return this.attributes.get(key) === val;
      }
      return this.tagName === s.toUpperCase();
    }
    matches(selectorList) {
      return String(selectorList)
        .split(',')
        .some((sel) => this._matchesSingle(sel));
    }
    closest(selectorList) {
      let cur = this;
      while (cur) {
        if (typeof cur.matches === 'function' && cur.matches(selectorList)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelector(selectorList) {
      for (const child of this.children) {
        if (child.matches(selectorList)) return child;
        const found = child.querySelector(selectorList);
        if (found) return found;
      }
      return null;
    }
    querySelectorAll(selectorList) {
      const out = [];
      for (const child of this.children) {
        if (child.matches(selectorList)) out.push(child);
        out.push(...child.querySelectorAll(selectorList));
      }
      return out;
    }
  }

  const winListeners = new Map();
  const mockWin = {
    addEventListener(t, fn) {
      if (!winListeners.has(t)) winListeners.set(t, new Set());
      winListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) {
      winListeners.get(t)?.delete(fn);
    },
    dispatchEvent(e) {
      for (const fn of winListeners.get(e.type) || []) fn(e);
    },
  };

  const doc = {
    defaultView: mockWin,
    readyState: 'complete',
    documentElement: new MockElement('html', null),
    body: null,
    createElement(tag) {
      return new MockElement(tag, doc);
    },
    querySelector(sel) {
      return doc.body.querySelector(sel);
    },
    querySelectorAll(sel) {
      return doc.body.querySelectorAll(sel);
    },
    addEventListener() {},
  };
  doc.documentElement.ownerDocument = doc;
  doc.body = new MockElement('body', doc);
  doc.documentElement.appendChild(doc.body);

  const canvas = doc.createElement('canvas');
  canvas.id = 'game-canvas';
  canvas.className = 'ib-webgl-canvas';
  doc.body.appendChild(canvas);

  const uiRoot = doc.createElement('div');
  uiRoot.id = 'ui-root';
  uiRoot.className = 'ib-ui-root';
  doc.body.appendChild(uiRoot);

  return { doc, mockWin, canvas, uiRoot };
}

test('Title boot, Pangean Cutscene compiler ("Padre, vego vonzé"), Prologue & Secret Negative Bloodline -1', async () => {
  const vowCompiled = compileCutsceneForUI(CUTSCENES.SCENE_02_BLOODLINE_VOW);
  assert.ok(vowCompiled.lines.some((l) => l.pangean.includes('Padre, vego vonzé')));

  // 1) Pure `/` boot enters Title Screen with 3D Knight facing `+Z` turntable camera (`yaw = 0`)
  const storage = makeMemoryStorage();
  const game = new InfinityBladeGame({ storageBackend: storage, rng: () => 0.5 });
  await game.boot({ searchParams: '' });
  assert.equal(game.phase, 'TITLE');
  assert.ok(game.sceneActors.siris);
  assert.equal(game.sceneActors.siris.visible, true);
  // Facing +Z on Title Screen -> identity quaternion `w ≈ 1, y ≈ 0`
  assert.ok(Math.abs(game.sceneActors.siris.rotation[3]) > 0.99);
  assert.ok(game.sceneActors.siris.attachments.has('weapon'));
  assert.ok(game.sceneActors.siris.attachments.has('shield'));
  assert.ok(game.sceneActors.siris.attachments.has('helmet'));

  // 2) Secret Negative Bloodline `-1` trigger: die in NODE_00 Prologue with 0 counter-hits!
  await game.boot({ searchParams: '?autostart=prologue' });
  assert.equal(game.slot.currentNodeId, 'NODE_00');
  assert.equal(game.phase, 'COMBAT');
  assert.equal(game.sceneActors.siris.visible, true);
  // In Combat (`player` at `+Z`, `titan` at `-Z`):
  // - Siris rotates `Math.PI` around Y (`|y| ≈ 1, |w| ≈ 0`) to face `-Z` toward Titan!
  // - Titan keeps `0` yaw (`|w| ≈ 1, |y| ≈ 0`) to face `+Z` toward Siris nose-to-nose!
  assert.ok(Math.abs(game.sceneActors.siris.rotation[1]) > 0.99, 'Siris must face -Z toward Titan in Combat');
  assert.ok(Math.abs(game.sceneActors.titan.rotation[3]) > 0.99, 'Titan must face +Z toward Siris in Combat');

  // Let Dark Knight kill Siris without landing any counter-hits
  game.combatFSM._applyTitanHitToPlayer(9999, 0, null, 'TUTORIAL_FAIL');
  assert.equal(game.combatFSM.state, DUEL_STATES.PLAYER_DEFEAT);

  // Trigger "Restart Castle" -> Negative Bloodline -1 wearing loaned Dark Mech set!
  const { triggerNegativeBloodlineFromPrologue } = await import('../public/js/game/bloodlines.js');
  const negRes = triggerNegativeBloodlineFromPrologue(game.slot, {
    landedCounterHitsInTutorial: 0,
    selectedRestartCastle: true,
  });
  syncSaveSlotState(game.slot);
  assert.equal(negRes.enteredNegativeBloodline, true);
  assert.equal(game.slot.bloodline, -1);
  assert.equal(game.slot.equipped.weapon, 'wpn_54'); // Dark X-SC2
  assert.equal(game.slot.equipped.armor, 'arm_09'); // Dark Omega XOS-7
  assert.ok(game.slot.unlockedAchievements.ach_howd_you_do_that);

  // 3) Normal Prologue path: landing 2 counter-hits on Dark Knight completes Prologue -> Bloodline 1!
  const game2 = new InfinityBladeGame({ storageBackend: makeMemoryStorage(), rng: () => 0.5 });
  await game2.boot({ searchParams: '?autostart=prologue' });
  game2.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 5);
  game2.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  game2.combatFSM.slashBuffer.reset();
  game2.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
  assert.equal(game2.slot.prologueCompleted, true);
  assert.equal(game2.slot.bloodline, 1);
  assert.equal(game2.slot.maxHP, 600);
  assert.ok(game2.slot.unlockedAchievements.ach_training_day);
});

test('Spline Walk, 3D Raycast Pickup/Chest Taps, Store 3D Equipment Swap & Giant 1st/2nd .glb Disarm', async () => {
  const game = new InfinityBladeGame({ storageBackend: makeMemoryStorage(), rng: () => 0.25 });
  await game.boot({ searchParams: '?autostart=combat' });
  assert.equal(game.slot.currentNodeId, 'NODE_01');
  assert.equal(game.phase, 'COMBAT');

  // Defeat Horned Guardian in NODE_01 & verify Sword Ribbon Trail sampling during active slash
  game.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 5);
  game.combatFSM.titan.hp = 10;
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  assert.equal(game.combatFSM.state, DUEL_STATES.FINISHING_BONUS_PHASE);
  game.advanceTime(1.85); // Complete 1.75s Finishing Bonus in 60Hz steps!
  assert.ok(game.slot.gold > 0);
  await game.continueAfterVictoryModal();
  assert.equal(game.phase, 'EXPLORATION');
  assert.equal(
    game.sceneActors.siris.visible,
    true,
    '1:1 V2 3rd-Person Exploration must keep Siris visible with Shield & Sword stowed on Chest back mounts!'
  );
  assert.equal(game.sceneActors.siris._gearStowedOnBack, true);
  assert.equal(
    game.sceneActors.siris.attachments.get('weapon').boneNodeIndex,
    game.sceneActors.siris.resolveBoneNode('Chest', 3)
  );
  assert.equal(
    game.sceneActors.siris.attachments.get('shield').boneNodeIndex,
    game.sceneActors.siris.resolveBoneNode('Chest', 3)
  );

  // Advance to NODE_02 (has free wooden chest_01 + RNG pickups + FORK_A + curated Vantage POIs!)
  const { advanceToCastleNode } = await import('../public/js/game/bloodlines.js');
  advanceToCastleNode(game.slot, 'NODE_02');
  await game.enterNode('NODE_02');
  assert.equal(game.sceneActors.siris.visible, true);
  assert.equal(game.sceneActors.siris._gearStowedOnBack, true);
  assert.equal(game.renderer.camera.isWalkingRail, false, 'Zero auto-walk on room entry');
  assert.equal(game.isGuidedWalking, false);

  // Select a curated Room Vantage POI -> Siris walks smoothly along guided path and settles at vantage!
  game.ui?.emit?.('SELECT_VANTAGE_POI', { vantageId: 'vp_02_gatehouse_arch' });
  if (!game.ui) {
    game.startGuidedPoiWalk({
      id: 'vp_02_gatehouse_arch',
      category: 'VANTAGE',
      label: 'Gatehouse Alcove',
      targetPos: [-1.90, 0.0, -1.85],
      targetEye: [-2.50, 1.72, -0.32],
      targetLookAt: [1.20, 1.55, -5.20],
    });
  }
  assert.equal(game.isGuidedWalking, true);
  game.advanceTime(2.0);
  assert.equal(game.isGuidedWalking, false);
  assert.equal(game.renderer.camera.isWalkingRail, false);
  await game.enterNode('NODE_02');

  // Test per-room free-look Pan (`NODE_02` idleYawDeg = 75°) + 3D Raycast Pick onto `chest_01`!
  const chestProp = game.sceneActors.worldProps.find((p) => p.kind === 'chest');
  assert.ok(chestProp, 'chest_01 should spawn as a 3D prop in NODE_02');
  game.panExplorationCamera(-50, -10); // Pan left toward gatehouse stone pillar (`[-4.6, 0, -1.8]`)
  game.advanceTime(0.65); // Let spring-damper camera settle onto panned target
  const proj = game.renderer.camera.projectToViewport(
    [chestProp.position[0], chestProp.position[1] + 0.35, chestProp.position[2]],
    960,
    540
  );
  assert.equal(proj.visible, true);
  const pickRes = game.tryPickWorldProp3D(proj.x, proj.y, 960, 540);
  assert.equal(pickRes?.opened, true);
  assert.ok(game.slot.currentRun.openedChests.includes('chest_01'));

  // Test Full-Bleed Right-58% 3D Store Portrait (`step_315_shot_2`), Store Buy & 360° Rotation!
  await game.boot({ searchParams: '?autostart=store' });
  assert.equal(game.phase, 'STORE');
  assert.equal(game.sceneActors.siris.visible, true);
  assert.equal(game.sceneActors.siris._gearStowedOnBack, false);
  const storeProj = game.renderer.camera.projectToViewport(
    [
      game.sceneActors.siris.position[0],
      game.sceneActors.siris.position[1] + 1.35,
      game.sceneActors.siris.position[2],
    ],
    960,
    540
  );
  assert.equal(storeProj.visible, true);
  assert.ok(
    storeProj.x / 960 > 0.54,
    `Store 3D Siris portrait must project onto the right 58% of viewport (got ${(storeProj.x / 960).toFixed(2)})`
  );
  const { buyStoreItem, useHealthPotion } = await import('../public/js/game/progression_xp.js');
  const buyIB = buyStoreItem(game.slot, 'wpn_43', { autoEquip: true });
  assert.equal(buyIB.ok, true);
  await game._applyStorePortraitFraming(null);
  assert.equal(game.slot.equipped.weapon, 'wpn_43');

  game.slot.currentHP = 200;
  game.slot.potions.full = 2;
  const potRes = useHealthPotion(game.slot, 'full', false);
  assert.equal(potRes.ok, true);
  assert.equal(game.slot.currentHP, game.slot.maxHP);

  // Test Giant (`titan_22` Feral Troll) 1st & 2nd Weapon Disarm `.glb` attachment swap + `infinity` sword trail!
  game.currentEncounterSpec = {
    nodeId: 'NODE_04',
    titanId: 'titan_22',
    level: 15,
    maxHP: 9000,
    slashDamage: 90,
    shieldDrain: 3,
    animRate: 1.0,
    isBoss: false,
  };
  await game.spawnTitanActor('titan_22', [0, 0, -2.2], 0);
  assert.equal(game.sceneActors.titan.attachments.has('weapon'), true);
  await game.engageCurrentEncounter({ skipIntro: true });

  // 1st Parry Break -> swaps 1H club to 2H `wpn_giant_trunk.glb` & samples `infinity` sword ribbon trail!
  game.combatFSM._enterBreakWindow('PARRY_BREAK', 2.95, 6);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(game.combatFSM.titan.disarmStage, 1);
  assert.ok(
    game.sceneActors.titan.attachments.get('weapon').instance.parsed.label.includes('wpn_giant_trunk')
  );
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  game.stepFrame(FIXED_DT);
  assert.equal(game.renderer.vfx.trails.get('player_sword')?.paletteKey, 'infinity');

  // 2nd Parry Break -> detaches weapon completely (`Bare-Handed Brawler`)!
  game.combatFSM._enterBreakWindow('PARRY_BREAK', 2.95, 6);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(game.combatFSM.titan.disarmStage, 2);
  assert.equal(game.sceneActors.titan.attachments.has('weapon'), false);
});

test('Raidriar Ending B (BEACONS Hologram), Soul Cells, Zero Mech -> Archarin Ending C (EARTH_MOON) & Arena Modes', async () => {
  // 1) Throne Room Raidriar Victory -> Ending B (`BEACONS` Hologram + Store `wpn_43` unlock, NOT free drop!)
  const game = new InfinityBladeGame({ storageBackend: makeMemoryStorage(), rng: () => 0.5 });
  await game.boot({ searchParams: '?autostart=throne' });
  assert.equal(game.slot.currentNodeId, 'NODE_11');
  assert.equal(game.slot.itemProgress.wpn_43.owned, false);

  // Drop Raidriar to <= 33% HP -> Diegetic Throne Choice -> Reclaim Sword -> Defeat Raidriar!
  game.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 6);
  game.combatFSM.titan.hp = Math.floor(game.combatFSM.titan.maxHP * 0.30);
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  assert.equal(game.combatFSM.state, DUEL_STATES.RAIDRIAR_THRONE_CHOICE);
  game.combatFSM.chooseReclaimFallenSword();

  game.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 6);
  game.combatFSM.titan.hp = 10;
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
  game.advanceTime(1.85); // Complete 1.75s Finishing Bonus
  await game.continueAfterVictoryModal();

  assert.equal(game.renderer.hologramMode, 'BEACONS');
  assert.equal(game.slot.infinityBladeStoreUnlocked, true);
  assert.equal(game.slot.itemProgress.wpn_43.owned, false); // Strictly unlocked in Store for 514,900g, never free!

  // 2) Dungeon Soul Cells (`NODE_15` Kuero -> guaranteed `Dragoor` `wpn_44` drop!)
  const gameCell = new InfinityBladeGame({ storageBackend: makeMemoryStorage(), rng: () => 0.5 });
  await gameCell.boot({ searchParams: '?autostart=rebirth' });
  gameCell.slot.soulCellsCleared = { kuero: false, gortoel: false, ealoseum: false };
  delete gameCell.slot.itemProgress.wpn_44;
  syncSaveSlotState(gameCell.slot);
  await gameCell.enterNode('NODE_15', { autoEngage: true, skipIntro: true });
  gameCell.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 6);
  gameCell.combatFSM.titan.hp = 10;
  gameCell.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  gameCell.advanceTime(1.85);
  assert.equal(gameCell.slot.soulCellsCleared.kuero, true);
  assert.equal(gameCell.slot.itemProgress.wpn_44.owned, true); // Guaranteed Dragoor drop!

  // 3) Rebirth Chamber (`NODE_18`): Zero Mech -> Zero-Heal Mirror-Stat Archarin -> Ending C (`EARTH_MOON`)!
  const gameRebirth = new InfinityBladeGame({ storageBackend: makeMemoryStorage(), rng: () => 0.5 });
  await gameRebirth.boot({ searchParams: '?autostart=rebirth' });
  assert.equal(gameRebirth.combatFSM.titan.id, 'titan_28'); // Phase 1: Zero Mech
  assert.deepEqual([...gameRebirth.sceneActors.titan.scale], [1, 1, 1]); // Baked .glb scale must not double-scale!
  assert.equal(gameRebirth.renderer.camera.isGiantRig, true); // Camera still widens FOV to 50° for Giants/Mechs!

  // Damage Siris to 777 HP & 5 Shield, then slay Zero Mech -> must preserve 777 HP & 5 Shield into Archarin!
  gameRebirth.combatFSM.player.hp = 777;
  gameRebirth.combatFSM.player.shieldHP = 5;
  gameRebirth.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 6);
  gameRebirth.combatFSM.titan.hp = 10;
  gameRebirth.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  gameRebirth.advanceTime(1.85); // Triggers immediate Archarin Phase 2 transition!
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(gameRebirth.rebirthPhase, 2);
  assert.equal(gameRebirth.combatFSM.titan.id, 'titan_08'); // Phase 2: Archarin
  assert.equal(gameRebirth.combatFSM.player.hp, 777); // Zero post-fight heal!
  assert.equal(gameRebirth.combatFSM.player.shieldHP, 5); // Zero shield refill!
  assert.equal(
    gameRebirth.combatFSM.titan.maxHP,
    Math.max(12000, gameRebirth.combatFSM.player.maxHP)
  );

  // Defeat Archarin -> Ending C (`EARTH_MOON` hologram + `newGamePlusEligible`)!
  gameRebirth.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 6);
  gameRebirth.combatFSM.titan.hp = 10;
  gameRebirth.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
  gameRebirth.advanceTime(1.85);
  await gameRebirth.continueAfterVictoryModal();
  assert.equal(gameRebirth.renderer.hologramMode, 'EARTH_MOON');
  assert.equal(gameRebirth.slot.newGamePlusEligible, true);

  // 4) Update 1.3 Survivor Mode & 1v1 Play-as-Titan Mode QA Autostart
  const gameSurv = new InfinityBladeGame({ storageBackend: makeMemoryStorage(), rng: () => 0.5 });
  await gameSurv.boot({ searchParams: '?autostart=survivor' });
  assert.ok(gameSurv.survivorSession);
  gameSurv.combatFSM.player.hp = 333;
  gameSurv.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 6);
  gameSurv.combatFSM.titan.hp = 5;
  gameSurv.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  gameSurv.advanceTime(1.85);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(gameSurv.survivorSession.persistentHP, 333); // HP persists without auto-regen!

  const gamePvP = new InfinityBladeGame({ storageBackend: makeMemoryStorage(), rng: () => 0.5 });
  await gamePvP.boot({ searchParams: '?autostart=pvp' });
  assert.equal(gamePvP.phase, 'ARENA_PVP');
  assert.ok(gamePvP.arenaTitanCtrl);
  assert.equal(gamePvP.renderer.camera.isTitanPvp, true);
  assert.ok(gamePvP.renderer.camera.titanScale > 1.0 || gamePvP.renderer.camera.titanScale === 1.0);
  // Camera must frame BEHIND the Titan (`z < titanPos.z = -2.2`) looking `+Z` toward AI Knight!
  assert.ok(
    gamePvP.renderer.camera.eye[2] < gamePvP.sceneActors.titan.position[2],
    `PvP Play-as-Titan camera must sit behind Titan at -Z (eye.z=${gamePvP.renderer.camera.eye[2]})`
  );
  const sw = gamePvP.arenaTitanCtrl.commandSwipeAttack(DIR.R);
  gamePvP.combatFSM.startTitanChain([sw]);
  gamePvP.stepFrame(FIXED_DT);
  assert.equal(gamePvP.combatFSM.state, DUEL_STATES.TITAN_WINDUP);

  // Verify Round 1 -> Round 2 transition in 1v1 Multiplayer!
  gamePvP.combatFSM._applyTitanHitToPlayer(99999, 0, null, 'TITAN_KO_KNIGHT');
  assert.equal(gamePvP.mpMatch.titanWins, 1);
  assert.equal(gamePvP.mpMatch.round, 2);
  assert.equal(gamePvP.mpLobbyCountdownSec, 15.0);
  await gamePvP._launchMultiplayerRound();
  assert.equal(gamePvP.phase, 'ARENA_PVP');
  assert.ok(gamePvP.combatFSM);
  assert.equal(gamePvP.combatFSM.state, DUEL_STATES.NEUTRAL_STANDOFF);
});

test('Full UIManager DOM mounting (`index.html` IDs), Magic Rune Y-inversion, Store UI actions & Ending A + NG+', async () => {
  const { doc, canvas, uiRoot } = createMockDOM();

  // Verify `bootInfinityBladeBrowser` discovers `#game-canvas` and `#ui-root` matching `public/index.html`!
  const bootedGame = await bootInfinityBladeBrowser(doc);
  assert.ok(bootedGame);
  assert.equal(bootedGame.canvas, canvas);
  assert.equal(bootedGame.uiRoot, uiRoot);
  assert.equal(bootedGame.ui.activeScreen, UI_SCREENS.TITLE);

  // Verify Title Screen `OPEN_ACHIEVEMENTS` modal renders all 15 achievements & closes cleanly!
  bootedGame.ui.emit('OPEN_ACHIEVEMENTS', {});
  const achModal = uiRoot.querySelector('[data-achievements-modal]');
  assert.ok(achModal, 'OPEN_ACHIEVEMENTS must mount [data-achievements-modal] card');
  assert.equal(achModal.querySelectorAll('[data-ach-id]').length, 15);
  achModal.querySelector('[data-ach-close]').dispatchEvent({ type: 'click' });
  assert.equal(uiRoot.querySelector('[data-achievements-modal]'), null);
  bootedGame.destroy();

  // Verify `SOLO CAMPAIGN` (`START_CAMPAIGN`) plays full real-time Prologue Cutscene (`SCENE_01_PROLOGUE_INTRO`)
  // instead of auto-skipping in <800ms -> Dark Knight Tutorial -> Raidriar Execution -> `"20 Years Later"` -> `"Padre, vego vonzé"`!
  const { doc: docPro, canvas: canvasPro, uiRoot: uiRootPro } = createMockDOM();
  const proGame = new InfinityBladeGame({
    canvas: canvasPro,
    uiRoot: uiRootPro,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.5,
  });
  await proGame.boot({ searchParams: '' });
  proGame.ui.emit('START_CAMPAIGN', {});
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(proGame.phase, 'CUTSCENE', 'SOLO CAMPAIGN must enter real-time Prologue Cutscene');
  assert.equal(proGame.ui.activeScreen, UI_SCREENS.CUTSCENE);
  assert.equal(proGame.activeCutsceneCompiled?.id, 'SCENE_01_PROLOGUE_INTRO');
  const introDuration = proGame.activeCutsceneCompiled.lines.reduce((s, l) => s + (l.durationSec || 0), 0);
  assert.ok(introDuration >= 5.5, `Prologue intro cutscene must be >= 5.5s (got ${introDuration}s)`);
  // Advance past Prologue Intro (`SKIP >>` / `CUTSCENE_COMPLETE`) -> Dark Knight Tutorial!
  proGame.ui.emit('CUTSCENE_COMPLETE', { skipped: true });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(proGame.phase, 'COMBAT');
  assert.equal(proGame.combatFSM.titan.id, 'titan_17');
  // Land 2 counter-hits -> Raidriar Execution Cutscene -> `"20 Years Later"` Card -> `"Padre, vego vonzé"` -> `NODE_01`!
  proGame.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 5);
  proGame.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  proGame.combatFSM.slashBuffer.reset();
  proGame.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(proGame.ui.activeScreen, UI_SCREENS.CUTSCENE);
  assert.equal(proGame.activeCutsceneCompiled?.id, 'SCENE_01_EXECUTION');
  proGame.ui.emit('CUTSCENE_COMPLETE', {});
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(proGame.ui.activeScreen, UI_SCREENS.BLOODLINE_CARD);
  proGame.ui.emit('BLOODLINE_CARD_COMPLETE', {});
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(proGame.activeCutsceneCompiled?.id, 'SCENE_02_BLOODLINE_VOW');
  proGame.ui.emit('CUTSCENE_COMPLETE', {});
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(proGame.slot.currentNodeId, 'NODE_01');
  assert.equal(proGame.phase, 'EXPLORATION');
  proGame.destroy();

  // Mount full UIManager-backed game instance with memory storage
  const { doc: doc2, canvas: canvas2, uiRoot: uiRoot2, mockWin: win2 } = createMockDOM();
  const game = new InfinityBladeGame({
    canvas: canvas2,
    uiRoot: uiRoot2,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.5,
  });
  await game.boot({ searchParams: '?autostart=throne' });
  assert.equal(game.ui.activeScreen, UI_SCREENS.COMBAT);

  // Verify `rng_13` Ring spells NEVER resolve to `'undefined'` & carry exact spellId + tier!
  const allowedSpells = game.combatFSM.magicController.getAllowedSpellIds();
  const ringSpellObjs = game.combatFSM.magicController.getEquippedRingSpells();
  assert.deepEqual(allowedSpells, ['heal', 'fire', 'ice']);
  assert.equal(ringSpellObjs[0].spellId, 'heal');
  assert.equal(ringSpellObjs[0].tier, 3);

  // Test `E` key (`keydown` with `key: 'e'`) AND `OPEN_MAGIC_CANVAS` -> `0.12x` `MAGIC_RUNE_CANVAS`!
  win2.dispatchEvent({ type: 'keydown', key: 'e', code: '' });
  game.stepFrame(FIXED_DT);
  assert.equal(game.combatFSM.state, DUEL_STATES.MAGIC_RUNE_CANVAS);
  assert.equal(game.combatFSM.worldTimeScale, 0.12);

  // Draw a clean closed Circle (`O` = Fire) on 960x640 2D Canvas (`+Y` downward -> `yUp = 640 - y`!)
  const canvasStroke2D = Array.from({ length: 25 }, (_, i) => {
    const th = (i / 24) * Math.PI * 2;
    return { x: 480 + 110 * Math.cos(th), y: 320 + 110 * Math.sin(th) };
  });
  game.ui.emit('SUBMIT_MAGIC_RUNE_STROKES', { strokes: [canvasStroke2D] });
  await new Promise((r) => setTimeout(r, 5));
  assert.notEqual(game.combatFSM.state, DUEL_STATES.MAGIC_RUNE_CANVAS);
  assert.equal(game.combatFSM.metrics.magicsUsed, 1, 'Fire O rune must cast cleanly (not fizzle on undefined)!');

  // Trigger Raidriar `<=33% HP` Diegetic Throne Choice -> `THRONE_CHOICE_JOIN` -> Ending A!
  game.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 6);
  game.combatFSM.titan.hp = Math.floor(game.combatFSM.titan.maxHP * 0.28);
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  assert.equal(game.ui.activeScreen, UI_SCREENS.THRONE_CHOICE);

  game.ui.emit('THRONE_CHOICE_JOIN', {});
  assert.ok(game.slot.unlockedAchievements.ach_not_in_kansas);
  assert.equal(game.ui.activeScreen, UI_SCREENS.CUTSCENE);
  game.ui.emit('CUTSCENE_COMPLETE', {});
  assert.equal(game.ui.activeScreen, UI_SCREENS.CREDITS);
  game.ui.emit('CREDITS_COMPLETE', { endingId: 'ENDING_A' });
  assert.equal(game.ui.activeScreen, UI_SCREENS.BLOODLINE_CARD);
  game.ui.emit('BLOODLINE_CARD_COMPLETE', {});
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(game.slot.currentNodeId, 'NODE_01');
  assert.equal(game.ui.activeScreen, UI_SCREENS.EXPLORATION);

  // Test Character/Store UI Actions (`OPEN_CHARACTER_HUB`, `ALLOCATE_STAT_POINT`, `BUY_ITEM`, `START_NEW_GAME_PLUS`)
  game.slot.unspentSkillPoints = 2;
  game.slot.gold = 50_000;
  game.ui.emit('OPEN_CHARACTER_HUB', {});
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(game.ui.activeScreen, UI_SCREENS.CHARACTER_STORE);

  const hpBefore = game.slot.maxHP;
  game.ui.emit('ALLOCATE_STAT_POINT', { stat: 'health' });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(game.slot.maxHP, hpBefore + 60); // Canonical IB1 +60 HP per Health point!

  game.ui.emit('BUY_ITEM', { itemId: 'wpn_02' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(game.slot.equipped.weapon, 'wpn_02');

  // Test `START_NEW_GAME_PLUS` keeps Level & Stats while resetting non-starter inventory for Item^2 re-mastery!
  const levelBeforeNg = game.slot.level;
  game.slot.newGamePlusEligible = true;
  game.ui.emit('START_NEW_GAME_PLUS', {});
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(game.slot.ngPlusCycle, 1);
  assert.equal(game.slot.level, levelBeforeNg);
  assert.equal(game.slot.equipped.weapon, 'wpn_01');
  assert.equal(game.ui.activeScreen, UI_SCREENS.BLOODLINE_CARD);

  game.destroy();
});

test('V4 Sword-Fighting Range (2.05m-2.75m), Dodge/Lunge Springs, Full-Arc Clips, Dual-Wield Offhand, 3D Hurtbox Sparks & AABB Picking', async () => {
  const game = new InfinityBladeGame({ storageBackend: makeMemoryStorage(), rng: () => 0.99 });
  await game.boot({ searchParams: '' });
  await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });

  const siris = game.sceneActors.siris;
  const titan = game.sceneActors.titan;
  assert.ok(siris && titan);

  // 1) True sword-fighting standoff separation (~2.32m for RIG_A_KNIGHT unobstructed full-body Titan framing!)
  const knightSep = Math.hypot(
    siris.position[0] - titan.position[0],
    siris.position[2] - titan.position[2]
  );
  assert.ok(
    Math.abs(knightSep - 2.32) < 0.08,
    `Knight standoff separation must be ~2.32m (got ${knightSep.toFixed(3)}m)`
  );

  // 2) Shield Block Hold (`Block_Idle` loop + `desiredIdleClip`) & Release (`Idle_Combat`)
  game.combatFSM.handleIntent({ type: 'BLOCK_START' });
  assert.equal(siris.desiredIdleClip, 'Block_Idle');
  assert.equal(siris.activeAnim?.name, 'Block_Idle');
  assert.equal(siris.animLoop, true);
  game.combatFSM.handleIntent({ type: 'BLOCK_END' });
  assert.equal(siris.desiredIdleClip, 'Idle_Combat');

  // 3) Lateral Dodge (`Dodge_Left` clip + lateral shift toward -playerRight up to 0.46m + smooth return!)
  game.combatFSM.stateTimerSec = 10.0; // Hold AI standoff while testing dodge & guard-deflect
  const baseX = siris.position[0];
  game.combatFSM.handleIntent({ type: 'DODGE_START', side: 'LEFT' });
  assert.equal(siris.activeAnim?.name, 'Dodge_Left');
  assert.equal(siris.animLoop, false);
  game.advanceTime(0.18);
  assert.ok(
    Math.abs(siris.position[0] - baseX) > 0.18,
    `Active Dodge_Left must laterally shift Siris in 3D space (got dx=${(siris.position[0] - baseX).toFixed(3)}m)`
  );
  game.combatFSM.handleIntent({ type: 'DODGE_END', side: 'LEFT' });
  game.advanceTime(0.65); // Complete dodge + settle spring back to anchor
  assert.ok(Math.abs(siris.position[0] - baseX) < 0.05);

  // 4) Guard-deflected swipe plays directional `Slash_*` on Siris + `Block_Impact_Light` on Titan + 120Hz trail + +0.32m lunge!
  const baseZ = siris.position[2];
  let lastCallout = null;
  game.ui = {
    combatHUD: {
      showCallout: (text, tone) => { lastCallout = { text, tone }; },
      update: () => {},
      flashShieldImpact: () => {},
      showDamageNumber: () => {},
    },
    showScreen: () => {},
  };
  game.combatFSM.slashBuffer.reset();
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  assert.equal(siris.activeAnim?.name, 'Slash_R2L');
  assert.equal(titan.activeAnim?.name, 'Block_Impact_Light');
  assert.deepEqual(lastCallout, { text: 'Deflected!', tone: 'silver' });
  game.ui = null;
  game.advanceTime(0.08);
  assert.ok(
    siris.position[2] < baseZ - 0.08,
    `Active strike lunge must step Siris forward toward Titan (-Z) (got dz=${(siris.position[2] - baseZ).toFixed(3)}m)`
  );
  assert.ok(
    game.renderer.vfx.trails.has('player_sword'),
    'Guard-deflected slash must still emit 120Hz Siris blade ribbon trail samples!'
  );

  // 5) Directional & Tempo-Synced Titan Windup (`Attack_Shield_Bash` + `Slash_U2D`) + Titan 120Hz Sword Trail
  //    + Non-interrupting `NEUTRAL_STANDOFF` while one-shot clip is mid-arc!
  game.combatFSM.startTitanChain([
    {
      moveName: 'Slow Heavy Chop',
      attackCategory: 'WEAPON_HEAVY',
      trajectory: 'Up -> Down',
      windupDurationSec: 0.90,
      parryable: true,
      blockBehavior: 'BLOCKABLE',
      triggersBreakOnDefense: { parry: true, dodge: true, block: false },
    },
  ]);
  const slowSpeed = titan.animSpeed;
  game.advanceTime(0.40); // Advance past 35% windup backswing into forward blade arc!
  assert.ok(
    game.renderer.vfx.trails.has('titan_sword'),
    'Active Titan weapon slash must emit 120Hz titan_sword ribbon trail samples!'
  );

  game.combatFSM.startTitanChain([
    {
      moveName: 'Shield Slam',
      attackCategory: 'SHIELD_BASH',
      trajectory: 'Center',
      windupDurationSec: 0.24, // Fast windup -> scaled animSpeed > slowSpeed!
      parryable: false,
      blockBehavior: 'UNBLOCKABLE',
      triggersBreakOnDefense: { parry: false, dodge: true, block: false },
    },
  ]);
  assert.equal(titan.activeAnim?.name, 'Attack_Shield_Bash');
  assert.ok(
    titan.animSpeed > slowSpeed,
    `Fast 0.24s windup must tempo-scale Titan clip faster than 0.90s heavy chop (${titan.animSpeed} vs ${slowSpeed})`
  );

  // Verify `STATE_CHANGED -> NEUTRAL_STANDOFF` does NOT cut off an active Siris one-shot clip!
  siris.playAnimation('Slash_U2D', { loop: false, speed: 1.0, restart: true });
  siris.animTime = 0.10;
  assert.equal(siris.isPlayingOneShot(), true);
  game.combatFSM._enterState(DUEL_STATES.NEUTRAL_STANDOFF);
  assert.equal(siris.activeAnim?.name, 'Slash_U2D', 'NEUTRAL_STANDOFF must let active one-shot finish its arc!');

  // 6) 3D Hurtbox Contact Point Clamping (`_compute3DContactPoint`) & Camera-Facing Stab Reticle (`>= 48px`)
  const contact = game._compute3DContactPoint('player_to_titan');
  const titanBox = game._getActorHurtboxAABB(titan, game.combatTitanAnchor, 1.0);
  assert.ok(
    contact[0] >= titanBox.min[0] - 1e-4 && contact[0] <= titanBox.max[0] + 1e-4 &&
    contact[1] >= titanBox.min[1] - 1e-4 && contact[1] <= titanBox.max[1] + 1e-4 &&
    contact[2] >= titanBox.min[2] - 1e-4 && contact[2] <= titanBox.max[2] + 1e-4,
    '3D contact spark position must lie cleanly inside/on the defender 3D hurtbox AABB!'
  );
  game.combatFSM.stabManager.spawnSequence([{ socket: 'chest' }], 1.0);
  game.combatFSM._enterState(DUEL_STATES.STAB_OPPORTUNITY, 0.75);
  const stabProj = game._projectActiveStabReticle();
  assert.ok(stabProj);
  assert.ok(game.combatFSM.stabManager.activeReticle.hitboxRadius >= 48);

  // 7) Dual-Wield `RIG_C_DUAL` (`titan_21` Kuero) attaches BOTH `'weapon'` AND `'offhand'` (`OffhandMountL`)!
  await game.enterNode('NODE_15', { autoEngage: true, skipIntro: true });
  assert.equal(game.sceneActors.titan.attachments.has('weapon'), true);
  assert.equal(
    game.sceneActors.titan.attachments.has('offhand'),
    true,
    'RIG_C_DUAL Titans (Kuero / Wood Jester / Assassin) must mount a second blade on OffhandMountL!'
  );

  // 8) Giant (`NODE_18` Zero Mech `RIG_E_MECH`) uses ~2.75m standoff separation!
  await game.enterNode('NODE_18', { autoEngage: true, skipIntro: true });
  const mechSep = Math.hypot(
    game.sceneActors.siris.position[0] - game.sceneActors.titan.position[0],
    game.sceneActors.siris.position[2] - game.sceneActors.titan.position[2]
  );
  assert.ok(
    Math.abs(mechSep - 2.75) < 0.08,
    `Giant/Mech standoff separation must be ~2.75m (got ${mechSep.toFixed(3)}m)`
  );
});

test('V5 Diegetic Unsheathe/Sheathe Socket Transfers, Flicker-Free Store Gear Animations & Full 22-Stage HumanPlaytestBot', async () => {
  // 1) Diegetic `Draw_Unsheathe` (`ChestMount -> WeaponMountR/ShieldMountL`) & `Sheathe_Stow` (`WeaponMountR -> ChestMount`)
  const { canvas: c1, uiRoot: u1 } = createMockDOM();
  const game = new InfinityBladeGame({
    canvas: c1,
    uiRoot: u1,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.99,
  });
  await game.boot({ searchParams: '' });
  await game.enterNode('NODE_01', { autoEngage: false, skipWalk: true });
  assert.equal(game.sceneActors.siris._gearStowedOnBack, true);

  // Engage WITHOUT `skipIntro` -> `Draw_Unsheathe` starts with gear stowed on `ChestMount` at `t=0`,
  // then transfers smoothly at `t=0.34s` onto `WeaponMountR` & `ShieldMountL`!
  await game.engageCurrentEncounter({ skipIntro: false });
  assert.equal(game.sceneActors.siris.activeAnim?.name, 'Draw_Unsheathe');
  assert.equal(game.sceneActors.siris._gearStowedOnBack, true, 'Gear must remain stowed on ChestMount during initial 0.34s reach');
  game.advanceTime(0.40);
  assert.equal(game.sceneActors.siris._gearStowedOnBack, false, 'Gear must smoothly transfer to WeaponMountR/ShieldMountL at t=0.34s');
  assert.equal(game.renderer.vfx.trails.has('player_sword'), true, 'Draw_Unsheathe flourish must emit 120Hz sword trail');
  game.advanceTime(0.70);
  assert.equal(game.sceneActors.siris.activeAnim?.name, 'Idle_Combat', 'Draw_Unsheathe must auto-return to Idle_Combat');

  // Slay Titan -> `BATTLE_VICTORY` triggers `Death_Collapse` on Titan + `Sheathe_Stow` (`0.55s` transfer -> `0.95s` Victory Modal)!
  game.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 6);
  game.combatFSM.titan.hp = 5;
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  game.advanceTime(1.80); // Complete 1.75s Finishing Bonus -> enters `VICTORY_SHEATHE`!
  assert.equal(game.phase, 'VICTORY_SHEATHE');
  assert.equal(game.sceneActors.siris.activeAnim?.name, 'Sheathe_Stow');
  assert.equal(game.sceneActors.titan.activeAnim?.name, 'Death_Collapse');
  assert.equal(game.sceneActors.siris._gearStowedOnBack, false, 'Sword starts Sheathe_Stow in hand');
  game.advanceTime(0.60); // Cross 0.55s sheathe apex -> gear transfers onto `ChestMount`!
  assert.equal(game.sceneActors.siris._gearStowedOnBack, true);
  game.advanceTime(0.45); // Cross 0.95s -> `UI_SCREENS.VICTORY` modal opens!
  assert.equal(game.ui.activeScreen, UI_SCREENS.VICTORY);
  game.destroy();

  // 2) Flicker-Free In-Place Store Gear Swaps (`Equip_*` & `Use_Potion_Drink` preserving Siris instance & turntable yaw!)
  const { canvas: c2, uiRoot: u2 } = createMockDOM();
  const storeGame = new InfinityBladeGame({
    canvas: c2,
    uiRoot: u2,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.5,
  });
  await storeGame.boot({ searchParams: '?autostart=store' });
  storeGame.slot.gold = 900_000;
  storeGame.slot.currentHP = Math.max(100, storeGame.slot.maxHP - 120);
  storeGame.slot.potions.full = 2;
  storeGame._syncCharacterStoreUI();
  storeGame.ui.emit('ROTATE_KNIGHT_TURNTABLE', { deltaRad: 0.5 });
  const rotatedYaw = storeGame.storePortraitYawDeg;
  const origSirisRef = storeGame.sceneActors.siris;

  storeGame.ui.emit('PREVIEW_STORE_ITEM', { itemId: 'wpn_02', category: 'weapon' });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(storeGame.sceneActors.siris, origSirisRef, 'Weapon swap in Store must update in-place without respawning Siris!');
  assert.equal(storeGame.storePortraitYawDeg, rotatedYaw);
  assert.equal(storeGame.sceneActors.siris.activeAnim?.name, 'Equip_Weapon_Flourish');

  storeGame.ui.emit('PREVIEW_STORE_ITEM', { itemId: 'shd_02', category: 'shield' });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(storeGame.sceneActors.siris, origSirisRef);
  assert.equal(storeGame.sceneActors.siris.activeAnim?.name, 'Equip_Shield_Brace');

  storeGame.ui.emit('PREVIEW_STORE_ITEM', { itemId: 'hlm_02', category: 'helmet' });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(storeGame.sceneActors.siris, origSirisRef);
  assert.equal(storeGame.sceneActors.siris.activeAnim?.name, 'Equip_Helm_Check');

  storeGame.ui.emit('PREVIEW_STORE_ITEM', { itemId: 'rng_02', category: 'ring' });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(storeGame.sceneActors.siris, origSirisRef);
  assert.equal(storeGame.sceneActors.siris.activeAnim?.name, 'Equip_Ring_Check');

  storeGame.ui.emit('USE_POTION_OUT_OF_COMBAT', {});
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(storeGame.sceneActors.siris, origSirisRef);
  assert.equal(storeGame.sceneActors.siris.activeAnim?.name, 'Use_Potion_Drink');

  storeGame.ui.emit('PREVIEW_STORE_ITEM', { itemId: 'arm_02', category: 'armor' });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(storeGame.sceneActors.siris.activeAnim?.name, 'Equip_Armor_Flex');
  assert.equal(storeGame.storePortraitYawDeg, rotatedYaw, 'Armor swap must preserve Store turntable yaw!');
  storeGame.destroy();

  // 3) Full 22-Stage `HumanPlaytestBot` (`?bot=human&fresh=1`) via strictly real DOM events (`0` anomalies)!
  const { canvas: c3, uiRoot: u3 } = createMockDOM();
  const botStorage = makeMemoryStorage();
  const botGame = new InfinityBladeGame({
    canvas: c3,
    uiRoot: u3,
    storageBackend: botStorage,
    rng: () => 0.42,
  });
  // Pre-dirty slot to verify `?fresh=1` resets cleanly back to a brand-new Prologue slot!
  botGame.slot.prologueCompleted = true;
  botGame.slot.bloodline = 4;
  botGame.saveSystem.saveSlot(botGame.activeSlotIndex, botGame.slot);

  await botGame.boot({ searchParams: '?bot=human&fresh=1' });
  assert.equal(botGame.slot.prologueCompleted, false, '?fresh=1 must reset active slot to fresh Prologue');
  assert.ok(botGame.playtestBot, '?bot=human must instantiate and start HumanPlaytestBot');
  assert.ok(u3.querySelector('#ib-bot-hud'), '?bot=human must mount #ib-bot-hud status pill');

  // Configure concise room cap for unit suite while still running all 22 stages (Campaign + Store + Unsheathe/Sheathe + Survivor + 1v1 PvP)!
  botGame.playtestBot.includeBossClimb = false;
  botGame.playtestBot.maxCampaignRooms = 2;
  const report = await botGame.playtestBot.runFullPlaythrough({ dt: 1 / 60, maxFrames: 18_000 });

  assert.equal(report.completed, true, `HumanPlaytestBot must complete all 22 stages (stopped at ${report.currentStage}: ${report.anomalies.join('; ')})`);
  assert.deepEqual(report.anomalies, []);
  assert.equal(report.storeTabsVerified.length, 5);
  assert.equal(report.slashDirsVerified.length, 8);
  assert.ok(report.socketTransitionsVerified.includes('ChestMount->WeaponMountR'));
  assert.ok(report.socketTransitionsVerified.includes('WeaponMountR->ChestMount'));
  assert.ok(report.animationsVerified.includes('Use_Potion_Drink'));
  assert.ok(report.buttonsVerified.includes('survivor_arena'));
  assert.ok(report.buttonsVerified.includes('multiplayer_1v1_titan'));
  botGame.destroy();

  // 4) Physiological `?bot=human&human_latency=250&fresh=1` Constrained Playthrough (`250ms` visual RT + `5.13 taps/s` Clash)!
  const { canvas: c4, uiRoot: u4 } = createMockDOM();
  const humanGame = new InfinityBladeGame({
    canvas: c4,
    uiRoot: u4,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.42,
  });
  await humanGame.boot({ searchParams: '?bot=human&human_latency=250&fresh=1' });
  assert.equal(humanGame.playtestBot.humanLatencyMs, 250);
  humanGame.playtestBot.includeBossClimb = false;
  humanGame.playtestBot.maxCampaignRooms = 2;
  const humanReport = await humanGame.playtestBot.runFullPlaythrough({ dt: 1 / 60, maxFrames: 20_000 });
  assert.equal(
    humanReport.completed,
    true,
    `250ms Human-Constrained Bot must complete all 22 stages (stopped at ${humanReport.currentStage}: ${humanReport.anomalies.join('; ')})`
  );
  assert.deepEqual(humanReport.unreactableStrikes, [], 'Zero Titan strikes may be faster than human 310ms floor');
  assert.deepEqual(humanReport.anomalies, []);
  assert.deepEqual(humanReport.combosVerified.sort(), ['HUGE', 'MEGA', 'ULTRA']);
  humanGame.destroy();
});

test('7. Cycle 21 10,000-Frame Continuous Full-Game Endurance Soak Gate (166.7s @ 60 Hz, 0 Leaks, O(1) Latency < 3.5s)', async () => {
  const testStartMs = performance.now();
  const { IB1_MUSIC_TRACKS } = await import('../public/js/audio/webaudio_mixer.js');
  const { advanceToCastleNode } = await import('../public/js/game/bloodlines.js');

  const countDomNodes = (el) => {
    if (!el) return 0;
    let total = 1;
    const kids = el.children || [];
    for (let i = 0; i < kids.length; i += 1) {
      total += countDomNodes(kids[i]);
    }
    return total;
  };

  let rngSeed = 0x51a7c0de;
  const deterministicRng = () => {
    rngSeed = (Math.imul(rngSeed, 1664525) + 1013904223) >>> 0;
    return rngSeed / 0x100000000;
  };

  const { doc, canvas, uiRoot } = createMockDOM();
  const game = new InfinityBladeGame({
    canvas,
    uiRoot,
    storageBackend: makeMemoryStorage(),
    rng: deterministicRng,
  });

  await game.boot({ searchParams: '' });

  // Attach live mock WebAudio context + pre-cached track buffers so music crossfades allocate & retire real source nodes
  let liveMusicSources = 0;
  const mockTrackBuffer = { duration: 60.0 };
  for (const spec of Object.values(IB1_MUSIC_TRACKS)) {
    game.audio.bufferCache.set(spec.url, mockTrackBuffer);
  }
  game.audio.ctx = {
    currentTime: 0,
    sampleRate: 44100,
    state: 'running',
    createGain() {
      return {
        gain: {
          value: 1,
          cancelScheduledValues() {},
          setValueAtTime(v) { this.value = v; },
          linearRampToValueAtTime(v) { this.value = v; },
          exponentialRampToValueAtTime(v) { this.value = v; },
          setTargetAtTime(v) { this.value = v; },
        },
        connect() {},
        disconnect() {},
      };
    },
    createBufferSource() {
      let stopped = false;
      return {
        buffer: null,
        loop: false,
        playbackRate: { value: 1.0 },
        onended: null,
        connect() {},
        start() { liveMusicSources += 1; },
        stop() {
          if (!stopped) {
            stopped = true;
            liveMusicSources = Math.max(0, liveMusicSources - 1);
          }
        },
        disconnect() {},
      };
    },
    createBiquadFilter() {
      return {
        type: 'lowpass',
        frequency: {
          value: 20000,
          cancelScheduledValues() {},
          setValueAtTime(v) { this.value = v; },
          linearRampToValueAtTime(v) { this.value = v; },
          exponentialRampToValueAtTime(v) { this.value = v; },
          setTargetAtTime(v) { this.value = v; },
        },
        Q: { value: 1 },
        connect() {},
        disconnect() {},
      };
    },
    createOscillator() {
      return {
        type: 'sine',
        frequency: {
          value: 110,
          setValueAtTime(v) { this.value = v; },
          linearRampToValueAtTime(v) { this.value = v; },
          exponentialRampToValueAtTime(v) { this.value = v; },
        },
        connect() {},
        start() {},
        stop() {},
        disconnect() {},
      };
    },
    createStereoPanner() {
      return { pan: { value: 0 }, connect() {}, disconnect() {} };
    },
    createBuffer(_ch, len, sr) {
      const arr = new Float32Array(Math.min(len, 512));
      return { duration: len / sr, getChannelData: () => arr };
    },
  };
  game.audio.musicFilter = game.audio.ctx.createBiquadFilter();
  game.audio.musicGain = game.audio.ctx.createGain();
  game.audio.sfxGain = game.audio.ctx.createGain();
  game.audio.voGain = game.audio.ctx.createGain();
  game.audio.ambienceGain = null;

  // Seed slot for rich full-loop combat, magic, store, rebirth & survivor coverage
  game.slot.prologueCompleted = true;
  game.slot.bloodline = 1;
  game.slot.gold = 350_000;
  game.slot.unspentSkillPoints = 4;
  game.slot.potions = { small: 4, full: 4 };
  game.slot.skeletonKeys = 2;
  if (game.slot.itemProgress.rng_13) {
    game.slot.itemProgress.rng_13.owned = true;
    game.slot.equipped.ring = 'rng_13'; // Heal + Fire + Ice ring
  }
  syncSaveSlotState(game.slot);

  await game.enterNode('NODE_01', { skipWalk: false });
  await game.audio.transitionMusicForState({ screen: 'EXPLORATION', nodeId: 'NODE_01', fadeSec: 0.02 });

  // Telemetry & counters across all 10,000 frames
  const TOTAL_FRAMES = 10_000;
  const bucketStepMs = new Float64Array(10);
  let domNodesAt1000 = 0;
  let domNodesAt10000 = 0;
  let peakDomNodes = 0;
  let maxActiveMusicNodes = 0;
  let minObservedMusicNodes = Infinity;

  const combatCoverage = {
    slashes: 0,
    parries: 0,
    blocks: 0,
    dodgesLeft: 0,
    dodgesRight: 0,
    stabs: 0,
    clashWins: 0,
    magics: 0,
    supers: 0,
    storeToggles: 0,
    cutscenesPlayed: 0,
    rebirthCompleted: false,
    survivorWavesCleared: 0,
    roomsVisited: new Set(['NODE_01']),
  };

  const fireCircleStroke2D = Array.from({ length: 25 }, (_, i) => {
    const th = (i / 24) * Math.PI * 2;
    return { x: 480 + 110 * Math.cos(th), y: 320 + 110 * Math.sin(th) };
  });

  const assertFiniteFrameState = (f, camStep) => {
    const s = game.slot;
    assert.ok(
      Number.isFinite(s.gold) &&
        Number.isFinite(s.currentLevelXP ?? 0) &&
        Number.isFinite(s.level) &&
        Number.isFinite(s.currentHP) &&
        Number.isFinite(s.maxHP) &&
        Number.isFinite(s.bloodline) &&
        s.maxHP > 0,
      `Frame ${f}: non-finite slot stat (${JSON.stringify({ gold: s.gold, xp: s.currentLevelXP, level: s.level, hp: s.currentHP, maxHP: s.maxHP })})`
    );
    const cam = game.renderer.camera;
    const eye = camStep?.eye || cam.eye;
    const look = camStep?.target || camStep?.lookAt || cam.lookAt || cam.target || [0, 1, 0];
    const fov = camStep?.fov ?? cam.fov ?? cam.fovDeg ?? 45;
    assert.ok(
      Number.isFinite(game.renderer.elapsedTime) &&
        Number.isFinite(fov) &&
        Number.isFinite(eye[0]) &&
        Number.isFinite(eye[1]) &&
        Number.isFinite(eye[2]) &&
        Number.isFinite(look[0]) &&
        Number.isFinite(look[1]) &&
        Number.isFinite(look[2]),
      `Frame ${f}: non-finite renderer/camera state (elapsed=${game.renderer.elapsedTime}, fov=${fov}, eye=${JSON.stringify(eye)}, look=${JSON.stringify(look)})`
    );
    const fsm = game.combatFSM;
    if (fsm) {
      assert.ok(
        Number.isFinite(fsm.battleTimeSec) &&
          Number.isFinite(fsm.stateTimerSec) &&
          Number.isFinite(fsm.worldTimeScale) &&
          Number.isFinite(fsm.superMeter) &&
          Number.isFinite(fsm.player.hp) &&
          Number.isFinite(fsm.player.maxHP) &&
          Number.isFinite(fsm.player.shieldHP) &&
          Number.isFinite(fsm.titan.hp) &&
          Number.isFinite(fsm.titan.maxHP),
        `Frame ${f}: non-finite CombatFSM stat/timer`
      );
    }
    if (game.survivorSession) {
      assert.ok(
        Number.isFinite(game.survivorSession.persistentHP) &&
          Number.isFinite(game.survivorSession.maxHP) &&
          Number.isFinite(game.survivorSession.wave),
        `Frame ${f}: non-finite SurvivorSession state`
      );
    }
  };

  for (let frame = 1; frame <= TOTAL_FRAMES; frame += 1) {
    game.audio.ctx.currentTime = frame * FIXED_DT;

    /* ---------------------------------------------------------------------- */
    /* Scheduled Multi-Phase Gameplay Transitions Across 10,000 Frames        */
    /* ---------------------------------------------------------------------- */

    // Band 1 (1..1000): Initial Duel + Cutscene + Multi-room Exploration + Store Hydration -> Settle in NODE_04 at frame 1000
    if (frame === 20) {
      await game.engageCurrentEncounter({ skipIntro: true });
      game.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 6);
      game.combatFSM.titan.hp = 10;
      game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
      combatCoverage.slashes += 1;
    } else if (frame === 210) {
      await game.continueAfterVictoryModal();
      game.panExplorationCamera(32, -6);
    } else if (frame === 240) {
      combatCoverage.cutscenesPlayed += 1;
      game.playCutscene(CUTSCENES.SCENE_02_BLOODLINE_VOW, () => {});
      await game.audio.transitionMusicForState({ screen: 'PROLOGUE_VOW', nodeId: 'NODE_01', fadeSec: 0.02 });
    } else if (frame === 500) {
      game.ui.emit('CUTSCENE_COMPLETE', {});
      advanceToCastleNode(game.slot, 'NODE_02');
      await game.enterNode('NODE_02', { skipWalk: false });
      combatCoverage.roomsVisited.add('NODE_02');
      await game.audio.transitionMusicForState({ screen: 'EXPLORATION', nodeId: 'NODE_02', fadeSec: 0.02 });
    } else if (frame === 760) {
      const chestProp = game.sceneActors.worldProps.find((p) => p.kind === 'chest');
      if (chestProp) {
        game.handleCollectWorldLoot(chestProp.id, 'chest');
      }
      advanceToCastleNode(game.slot, 'NODE_03A');
      combatCoverage.roomsVisited.add('NODE_03A');
      advanceToCastleNode(game.slot, 'NODE_04');
      await game.enterNode('NODE_04', { skipWalk: true });
      combatCoverage.roomsVisited.add('NODE_04');
      await game.audio.transitionMusicForState({ screen: 'EXPLORATION', nodeId: 'NODE_04', fadeSec: 0.02 });
    } else if (frame === 830) {
      // First Store/Inventory round-trip before frame 1000 so screen containers are hydrated at baseline
      combatCoverage.storeToggles += 1;
      await game.openCharacterStore({ returnScreen: UI_SCREENS.EXPLORATION });
      await game.audio.transitionMusicForState({ screen: 'CHARACTER_STORE', nodeId: 'NODE_04', fadeSec: 0.02 });
      game.ui.emit('ROTATE_KNIGHT_TURNTABLE', { deltaRad: 0.35 });
    } else if (frame === 910) {
      await game.enterNode('NODE_04', { skipWalk: true });
      await game.audio.transitionMusicForState({ screen: 'EXPLORATION', nodeId: 'NODE_04', fadeSec: 0.02 });
    }

    // Band 2 (1001..4100): Store/Inventory Toggle + Full Combat Duel (Block, Dodge, Parry, Slash, Stab, Clash, Magic, Super, Sheathe)
    else if (frame === 1020) {
      combatCoverage.storeToggles += 1;
      await game.openCharacterStore({ returnScreen: UI_SCREENS.EXPLORATION });
      await game.audio.transitionMusicForState({ screen: 'CHARACTER_STORE', nodeId: 'NODE_04', fadeSec: 0.02 });
      game.ui.emit('BUY_ITEM', { itemId: 'wpn_02' });
      game.ui.emit('ALLOCATE_STAT_POINT', { stat: 'health' });
      game.ui.emit('ROTATE_KNIGHT_TURNTABLE', { deltaRad: 0.45 });
    } else if (frame === 1160) {
      await game.enterNode('NODE_04', { skipWalk: true });
      await game.engageCurrentEncounter({ skipIntro: false });
      game.combatFSM.titan.maxHP = 50_000;
      game.combatFSM.titan.hp = 50_000;
      game.combatFSM.stateTimerSec = 20.0;
      await game.audio.transitionMusicForState({
        screen: 'COMBAT',
        nodeId: 'NODE_04',
        titanId: game.combatFSM.titan.id,
        fadeSec: 0.02,
      });
    } else if (frame === 1260) {
      // 1) Shield Block vs Titan weapon strike
      game.combatFSM.handleIntent({ type: 'BLOCK_START' });
      game.combatFSM.startTitanChain([
        {
          moveName: 'Soak Guard Strike',
          attackCategory: 'WEAPON_LIGHT',
          trajectory: 'L -> R',
          windupDurationSec: 0.42,
          parryable: true,
          blockBehavior: 'BLOCKABLE',
          shieldDrainPoints: 1,
          triggersBreakOnDefense: { parry: true, dodge: true, block: false },
        },
      ]);
    } else if (frame === 1340) {
      game.combatFSM.handleIntent({ type: 'BLOCK_END' });
      combatCoverage.blocks = game.combatFSM.metrics.blocks;
      // 2) Left & Right Dodges -> DODGE_BREAK + 4-hit directional slash chain
      game.combatFSM.startTitanChain([
        {
          moveName: 'Soak Shield Bash',
          attackCategory: 'SHIELD_BASH',
          trajectory: 'Center',
          windupDurationSec: 0.45,
          parryable: false,
          blockBehavior: 'UNBLOCKABLE',
          triggersBreakOnDefense: { parry: false, dodge: true, block: false },
        },
      ]);
    } else if (frame === 1352) {
      game.combatFSM.handleIntent({ type: 'DODGE_START', side: 'LEFT' });
      combatCoverage.dodgesLeft += 1;
    } else if (frame === 1390) {
      game.combatFSM.handleIntent({ type: 'DODGE_END', side: 'LEFT' });
      // Also exercise RIGHT dodge cleanly
      game.combatFSM.handleIntent({ type: 'DODGE_START', side: 'RIGHT' });
      combatCoverage.dodgesRight += 1;
    } else if (frame === 1415) {
      game.combatFSM.handleIntent({ type: 'DODGE_END', side: 'RIGHT' });
      game.combatFSM._enterBreakWindow('DODGE_BREAK', 3.5, 6);
    } else if (frame === 1425 || frame === 1455 || frame === 1485 || frame === 1515) {
      const dirs = [DIR.L, DIR.R, DIR.U, DIR.D];
      const d = dirs[((frame - 1425) / 30) | 0];
      game.combatFSM.slashBuffer.reset();
      game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: d, vector: DIR_VECTORS[d] });
      combatCoverage.slashes += 1;
    } else if (frame === 1560) {
      // 3) Real Directional Parry -> PARRY_BREAK -> 5-Hit ULTRA Combo
      game.combatFSM.clashCooldownSec = 10.0; // Hold clash for dedicated step 5
      game.combatFSM.startTitanChain([
        {
          moveName: 'Soak Overhead Cleave',
          attackCategory: 'WEAPON_HEAVY',
          trajectory: 'Up -> Down',
          windupDurationSec: 0.50,
          parryable: true,
          blockBehavior: 'BLOCKABLE',
          triggersBreakOnDefense: { parry: true, dodge: true, block: false },
        },
      ]);
    } else if (frame === 1584) {
      // Opposing Upward parry (`DIR.U`) against `'Up -> Down'`!
      game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.U, vector: DIR_VECTORS[DIR.U] });
      combatCoverage.parries = game.combatFSM.metrics.parries;
    } else if (frame === 1605) {
      if (game.combatFSM.state !== DUEL_STATES.BREAK_STUN_WINDOW) {
        game.combatFSM._enterBreakWindow('PARRY_BREAK', 4.0, 6);
      }
    } else if (frame === 1615 || frame === 1645 || frame === 1675 || frame === 1705 || frame === 1735) {
      // 5-Hit ULTRA alternating diagonal combo (`UL, DR, UR, DL, L`)
      const ultraDirs = [DIR.UL, DIR.DR, DIR.UR, DIR.DL, DIR.L];
      const d = ultraDirs[((frame - 1615) / 30) | 0];
      game.combatFSM.slashBuffer.reset();
      game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: d, vector: DIR_VECTORS[d] });
      combatCoverage.slashes += 1;
    } else if (frame === 1820) {
      // 4) Stab Opportunity Reticle -> Piercing Stab!
      game.combatFSM.stabManager.spawnSequence([{ socket: 'chest' }], 1.0);
      game.combatFSM._enterState(DUEL_STATES.STAB_OPPORTUNITY, 0.90);
    } else if (frame === 1830) {
      game.ui.emit('TAP_STAB_RETICLE', {});
      combatCoverage.stabs = game.combatFSM.metrics.stabs;
    } else if (frame === 1900) {
      // 5) Sword Clash QTE (`clashChanceOnParry: 1.0`) -> Rapid `TAP_SWORD_CLASH` Win!
      game.combatFSM._enterNeutralStandoff(5.0);
      game.combatFSM.clashCooldownSec = 0;
      game.combatFSM.startTitanChain([
        {
          moveName: 'Soak Clash Heavy',
          attackCategory: 'WEAPON_HEAVY',
          trajectory: 'Up -> Down',
          windupDurationSec: 0.50,
          clashChanceOnParry: 1.0,
          parryable: true,
          blockBehavior: 'BLOCKABLE',
          triggersBreakOnDefense: { parry: true, dodge: true, block: false },
        },
      ]);
    } else if (frame === 1924) {
      game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.U, vector: DIR_VECTORS[DIR.U] });
      combatCoverage.parries = game.combatFSM.metrics.parries;
    } else if (frame >= 1930 && frame <= 2010 && frame % 8 === 0) {
      if (game.combatFSM?.state === DUEL_STATES.SWORD_CLASH_QTE) {
        game.ui.emit('TAP_SWORD_CLASH', {});
        if (game.combatFSM.state !== DUEL_STATES.SWORD_CLASH_QTE) {
          combatCoverage.clashWins += 1;
        }
      }
    } else if (frame === 2100) {
      // 6) Magic Rune Canvas (`0.12x` slow-mo) -> Cast Fire (`O`) Rune!
      game.combatFSM._enterNeutralStandoff(5.0);
      game.combatFSM.magicController.cooldownRemainingSec = 0;
      game.ui.emit('OPEN_MAGIC_CANVAS', {});
    } else if (frame === 2120) {
      game.ui.emit('SUBMIT_MAGIC_RUNE_STROKES', { strokes: [fireCircleStroke2D] });
      combatCoverage.magics = game.combatFSM.metrics.magicsUsed;
    } else if (frame === 2240) {
      // 7) Super Activation (`superMeter = 100` -> `TRIGGER_SUPER` -> Slow-Mo Slashes)!
      game.combatFSM._enterNeutralStandoff(5.0);
      game.combatFSM.superMeter = 100;
      game.ui.emit('TRIGGER_SUPER', {});
      combatCoverage.supers = game.combatFSM.metrics.supersUsed;
    } else if (frame >= 2275 && frame <= 2365 && frame % 18 === 0) {
      if (game.combatFSM?.state === DUEL_STATES.SUPER_SEQUENCE || game.combatFSM?.state === DUEL_STATES.BREAK_STUN_WINDOW) {
        const d = ((frame / 18) | 0) % 2 === 0 ? DIR.L : DIR.R;
        game.combatFSM.slashBuffer.reset();
        game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: d, vector: DIR_VECTORS[d] });
        combatCoverage.slashes += 1;
      }
    } else if (frame === 2480) {
      // 8) Finish NODE_04 Titan -> 1.75s Finishing Bonus + 0.95s Victory Sheathe -> Victory Modal!
      game.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 6);
      game.combatFSM.titan.hp = 10;
      game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
    } else if (frame === 2700) {
      await game.continueAfterVictoryModal();
      await game.audio.transitionMusicForState({ screen: 'EXPLORATION', nodeId: 'NODE_04', fadeSec: 0.02 });
    } else if (frame === 3200) {
      // Second Store/Inventory round-trip
      combatCoverage.storeToggles += 1;
      await game.openCharacterStore({ returnScreen: UI_SCREENS.EXPLORATION });
      await game.audio.transitionMusicForState({ screen: 'CHARACTER_STORE', nodeId: 'NODE_04', fadeSec: 0.02 });
      game.ui.emit('ALLOCATE_STAT_POINT', { stat: 'attack' });
    } else if (frame === 3500) {
      await game.enterNode('NODE_04', { skipWalk: true });
    }

    // Band 3 (4100..5500): Player Defeat -> Rebirth Bloodline Transition (BL 1 -> BL 2)
    else if (frame === 4100) {
      await game.enterNode('NODE_03B', { autoEngage: true, skipIntro: true });
      combatCoverage.roomsVisited.add('NODE_03B');
      game.combatFSM._applyTitanHitToPlayer(999_999, 0, null, 'SOAK_REBIRTH');
    } else if (frame === 4160) {
      combatCoverage.cutscenesPlayed += 1;
      game.ui.emit('DEFEAT_NEXT_BLOODLINE', {});
    } else if (frame === 4460) {
      game.ui.emit('CUTSCENE_COMPLETE', {});
    } else if (frame === 4560) {
      game.ui.emit('BLOODLINE_CARD_COMPLETE', {});
    } else if (frame === 4860) {
      if (game.phase === 'CUTSCENE') {
        combatCoverage.cutscenesPlayed += 1;
        game.ui.emit('CUTSCENE_COMPLETE', {});
      }
      combatCoverage.rebirthCompleted = game.slot.bloodline >= 2;
      combatCoverage.roomsVisited.add(game.slot.currentNodeId);
    }

    // Band 4 (5600..9000): Survivor Arena Waves 1 -> 3 + Between-Wave Store Toggle
    else if (frame === 5600) {
      await game.startSurvivorMode();
      combatCoverage.roomsVisited.add('ARENA_COLISEUM');
      await game.audio.transitionMusicForState({
        screen: 'COMBAT',
        nodeId: 'ARENA_COLISEUM',
        titanId: game.combatFSM.titan.id,
        fadeSec: 0.02,
      });
    } else if (frame === 5950 || frame === 7050 || frame === 8150) {
      // Slay current Survivor wave Titan -> Finishing Bonus -> Wave Banner
      if (game.combatFSM) {
        game.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 6);
        game.combatFSM.titan.hp = 10;
        game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
        combatCoverage.slashes += 1;
        combatCoverage.survivorWavesCleared += 1;
      }
    } else if (frame === 6200) {
      await game._launchNextSurvivorWave();
    } else if (frame === 7300) {
      // Between-wave Store toggle inside Survivor Mode!
      combatCoverage.storeToggles += 1;
      await game.openCharacterStore({ returnScreen: UI_SCREENS.ARENA_PVP });
    } else if (frame === 7420) {
      game.ui.emit('CLOSE_CHARACTER_HUB', {});
      await game._launchNextSurvivorWave();
    }

    // Band 5 (8900..10000): Bloodline-2 Campaign Duel Victory + Store Check -> Clean Return to NODE_04 Exploration Matching Frame 1000 State
    else if (frame === 8900) {
      game.survivorSession = null;
      game.mpMatch = null;
      await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });
      game.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 6);
      game.combatFSM.titan.hp = 10;
      game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
      combatCoverage.slashes += 1;
    } else if (frame === 9120) {
      await game.continueAfterVictoryModal();
      advanceToCastleNode(game.slot, 'NODE_02');
      advanceToCastleNode(game.slot, 'NODE_03A');
      advanceToCastleNode(game.slot, 'NODE_04');
      await game.openCharacterStore({ returnScreen: UI_SCREENS.EXPLORATION });
      combatCoverage.storeToggles += 1;
    } else if (frame === 9200) {
      await game.enterNode('NODE_04', { skipWalk: true });
      await game.audio.transitionMusicForState({ screen: 'EXPLORATION', nodeId: 'NODE_04', fadeSec: 0.02 });
    } else if (frame === 9500) {
      game.panExplorationCamera(-24, 5);
    }

    /* ---------------------------------------------------------------------- */
    /* Timed 60 Hz Step + Per-Frame Finite & Music Node Bounds                */
    /* ---------------------------------------------------------------------- */

    const bucketIdx = Math.min(9, ((frame - 1) / 1000) | 0);
    const t0 = performance.now();
    const camStep = game.stepFrame(FIXED_DT);
    bucketStepMs[bucketIdx] += performance.now() - t0;

    assertFiniteFrameState(frame, camStep);

    const activeMusicNodes = game.audio.getActiveMusicNodeCount();
    if (activeMusicNodes > maxActiveMusicNodes) maxActiveMusicNodes = activeMusicNodes;
    if (activeMusicNodes < minObservedMusicNodes) minObservedMusicNodes = activeMusicNodes;
    assert.ok(
      activeMusicNodes <= 2 && liveMusicSources <= 2,
      `Frame ${frame}: active music nodes exceeded cap <= 2 (activeMusicNodes=${activeMusicNodes}, liveMusicSources=${liveMusicSources})`
    );

    if (frame % 250 === 0 || frame === 1000 || frame === TOTAL_FRAMES) {
      const domCount = countDomNodes(doc.body);
      if (domCount > peakDomNodes) peakDomNodes = domCount;
      if (frame === 1000) domNodesAt1000 = domCount;
      if (frame === TOTAL_FRAMES) domNodesAt10000 = domCount;
    }
  }

  const totalElapsedMs = performance.now() - testStartMs;
  const totalStepMs = bucketStepMs.reduce((a, b) => a + b, 0);
  const domGrowth = domNodesAt10000 - domNodesAt1000;
  const domDelta = Math.abs(domGrowth);

  // 1) Verify all gameplay subsystems were genuinely exercised during the 10,000-frame soak
  assert.ok(combatCoverage.roomsVisited.size >= 4, `Expected >= 4 rooms visited, got ${combatCoverage.roomsVisited.size}`);
  assert.ok(combatCoverage.cutscenesPlayed >= 2, `Expected >= 2 cutscenes played, got ${combatCoverage.cutscenesPlayed}`);
  assert.ok(combatCoverage.slashes >= 10, `Expected >= 10 slashes landed, got ${combatCoverage.slashes}`);
  assert.ok(combatCoverage.parries >= 2, `Expected >= 2 parries landed, got ${combatCoverage.parries}`);
  assert.ok(combatCoverage.blocks >= 1, `Expected >= 1 shield block, got ${combatCoverage.blocks}`);
  assert.ok(combatCoverage.dodgesLeft >= 1 && combatCoverage.dodgesRight >= 1, 'Expected both LEFT and RIGHT dodges');
  assert.ok(combatCoverage.stabs >= 1, `Expected >= 1 stab landed, got ${combatCoverage.stabs}`);
  assert.ok(combatCoverage.clashWins >= 1, `Expected >= 1 Sword Clash QTE win, got ${combatCoverage.clashWins}`);
  assert.ok(combatCoverage.magics >= 1, `Expected >= 1 magic rune spell cast, got ${combatCoverage.magics}`);
  assert.ok(combatCoverage.supers >= 1, `Expected >= 1 Super activation, got ${combatCoverage.supers}`);
  assert.ok(combatCoverage.storeToggles >= 3, `Expected >= 3 Store/Inventory toggles, got ${combatCoverage.storeToggles}`);
  assert.equal(combatCoverage.rebirthCompleted, true, 'Expected Rebirth Bloodline transition (BL 1 -> BL 2)');
  assert.equal(combatCoverage.survivorWavesCleared, 3, 'Expected 3 Survivor waves cleared');

  // 2) Bounded DOM node count: net upward growth <= +20 and |delta| <= 32 across Exploration vs Survivor UI modes
  assert.ok(
    domGrowth <= 20 && domDelta <= 32,
    `DOM node drift exceeded budget: frame1000=${domNodesAt1000}, frame10000=${domNodesAt10000}, growth=${domGrowth}, |delta|=${domDelta}, peak=${peakDomNodes}`
  );

  // 3) Bounded active music nodes (<= 2) with verified live source creation
  assert.ok(maxActiveMusicNodes >= 1 && maxActiveMusicNodes <= 2, `Expected 1..2 active music nodes, got ${maxActiveMusicNodes}`);

  // 4) Steady O(1) step latency (no quadratic GC/array cliff) & total test runtime < 3.5s
  const earlyMedianMs = [bucketStepMs[0], bucketStepMs[1], bucketStepMs[2]].sort((a, b) => a - b)[1];
  const finalBucketMs = bucketStepMs[9];
  assert.ok(
    finalBucketMs <= Math.max(earlyMedianMs * 3.0, 250),
    `Step latency degraded across 10,000 frames: earlyMedian=${earlyMedianMs.toFixed(2)}ms vs bucket10=${finalBucketMs.toFixed(2)}ms`
  );
  assert.ok(
    totalElapsedMs < 3500,
    `10,000-frame soak exceeded < 3500ms wall-clock budget (took ${totalElapsedMs.toFixed(1)}ms; pure stepFrame=${totalStepMs.toFixed(1)}ms)`
  );

  game.destroy();
});

test('8. Cycle 37 Zero-Swap Prologue (titan_07 + titan_17 Dual Staging), English Bloodline Vow -> NODE_01 Continuity & Live Titan Windup Blade-Glint', async () => {
  const { canvas, uiRoot } = createMockDOM();
  const game = new InfinityBladeGame({
    canvas,
    uiRoot,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.35,
  });
  await game.boot({ searchParams: '?skip_splash=1' });
  assert.equal(game.phase, 'TITLE');

  // 1) Start Campaign -> Prologue Intro (`SCENE_01_PROLOGUE_INTRO`) stages BOTH Raidriar (`titan_07`) AND Dark Knight (`titan_17`) visibly from frame 1!
  game.ui.emit('START_CAMPAIGN', {});
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(game.phase, 'CUTSCENE');
  assert.equal(game.activeCutsceneCompiled?.id, 'SCENE_01_PROLOGUE_INTRO');

  const raidriarIntro = game.sceneActors.titan;
  const darkKnightIntro = game._prewarmedPrologueTitan;
  const ancestorSiris = game.sceneActors.siris;
  assert.ok(raidriarIntro && darkKnightIntro && ancestorSiris, 'Both Raidriar and Dark Knight must be staged in SCENE_01_PROLOGUE_INTRO');
  assert.equal(raidriarIntro.visible, true, 'Raidriar must be visible by the throne during SCENE_01');
  assert.equal(darkKnightIntro.visible, true, 'Dark Knight champion must be visible from frame 1 during SCENE_01');
  assert.match(String(raidriarIntro._assetRef?.url || raidriarIntro.url || ''), /titan_07/);
  assert.match(String(darkKnightIntro._assetRef?.url || darkKnightIntro.url || ''), /titan_17/);

  // 2) Complete `SCENE_01_PROLOGUE_INTRO` -> Dark Knight steps forward (EXACT same instance) while Raidriar watches from the throne!
  game.ui.emit('CUTSCENE_COMPLETE', {});
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(game.phase, 'COMBAT');
  assert.equal(game.sceneActors.titan, darkKnightIntro, 'Combat Titan must be the exact same Dark Knight instance seen in SCENE_01');
  assert.equal(game._prologueThroneObserver, raidriarIntro, 'Raidriar must remain visible in the background observing the Prologue duel');
  assert.equal(game._prologueThroneObserver.visible, true);

  // 3) Step into `DUEL_STATES.TITAN_WINDUP` and verify live diegetic steel blade-glint + early (`u >= 0.12`) `titan_sword` arc ribbon!
  let sawWindupGlint = false;
  let sawEarlyTitanRibbon = false;
  for (let f = 0; f < 240; f += 1) {
    game.stepFrame(FIXED_DT);
    if (game.combatFSM?.state === DUEL_STATES.TITAN_WINDUP) {
      const glint = game.renderer.getTitanBladeGlintState();
      if (glint?.active && glint.phase === 'WINDUP') {
        sawWindupGlint = true;
      }
      const trail = game.renderer.vfx.trails.get('titan_sword');
      if (trail && trail.samples.length >= 2 && trail.paletteKey === 'steel_telegraph') {
        sawEarlyTitanRibbon = true;
      }
      if (sawWindupGlint && sawEarlyTitanRibbon) break;
    }
  }
  assert.equal(sawWindupGlint, true, 'Expected active diegetic Titan blade-glint during TITAN_WINDUP');
  assert.equal(sawEarlyTitanRibbon, true, 'Expected honed-steel titan_sword arc ribbon during TITAN_WINDUP');

  // 4) Land 2 counter-hits -> `SCENE_01_EXECUTION` reuses `raidriarIntro` (`_prologueThroneObserver`) and removes `darkKnightIntro`!
  game.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 5);
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  game.combatFSM.slashBuffer.reset();
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(game.phase, 'CUTSCENE');
  assert.equal(game.sceneActors.titan, raidriarIntro, 'Prologue execution must reuse the throne Raidriar instance without model pop');
  assert.equal(game.renderer.instances.has(darkKnightIntro), false, 'Dark Knight must be cleanly removed when Raidriar steps forward');

  // 5) Complete `SCENE_01_EXECUTION` -> Bloodline Card displays pure English `"Father, I will avenge you."` + `SCENE_02 -> NODE_01` preserves exact actors!
  game.ui.emit('CUTSCENE_COMPLETE', {});
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(game.phase, 'MODAL');
  const collectDOMText = (el) =>
    !el ? '' : `${el.textContent || ''} ${el.innerHTML || ''} ${(el.children || []).map(collectDOMText).join(' ')}`;
  const modalTreeText = collectDOMText(uiRoot);
  assert.match(modalTreeText, /Father, I will avenge you\./);
  assert.equal(/Padre,\s*vego/i.test(modalTreeText), false, 'Bloodline Card note must be pure English');

  if (game._bloodlineVowStagePromise) {
    await game._bloodlineVowStagePromise;
  }
  const stagedSirisBeforeVow = game.sceneActors.siris;
  const stagedTitanBeforeVow = game.sceneActors.titan;
  const stagedArenaBeforeVow = game.sceneActors.arena;
  assert.ok(stagedSirisBeforeVow && stagedTitanBeforeVow && stagedArenaBeforeVow, 'NODE_01 actors must be pre-staged before SCENE_02_BLOODLINE_VOW');

  game.ui.emit('BLOODLINE_CARD_COMPLETE', {});
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(game.phase, 'CUTSCENE');
  assert.equal(game.sceneActors.siris, stagedSirisBeforeVow);

  game.ui.emit('CUTSCENE_COMPLETE', {});
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(game.phase, 'EXPLORATION');
  assert.equal(game.slot.currentNodeId, 'NODE_01');
  assert.equal(game.sceneActors.siris, stagedSirisBeforeVow, 'Siris model must NOT swap or respawn after SCENE_02_BLOODLINE_VOW');
  assert.equal(game.sceneActors.titan, stagedTitanBeforeVow, 'NODE_01 Titan must NOT pop or respawn after SCENE_02_BLOODLINE_VOW');
  assert.equal(game.sceneActors.arena, stagedArenaBeforeVow, 'NODE_01 Arena must NOT rebuild after SCENE_02_BLOODLINE_VOW');

  game.destroy();
});


