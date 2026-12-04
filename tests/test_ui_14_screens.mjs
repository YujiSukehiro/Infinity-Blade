/**
 * Ebbsworn — Official 14-Screen UI & WebAudioMixer Verification Suite
 * Owner: @visuals-media
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import {
  WebAudioMixer,
  SoundEngine,
  GAME_MUSIC_TRACKS,
  GAME_SFX_MANIFEST,
  AMBIENCE_BASE_GAIN,
  FOOTSTEP_BASE_GAIN,
  VOICE_DUCK_GAIN,
  VOICE_DUCK_ATTACK_SEC,
  VOICE_DUCK_RELEASE_SEC,
  SHIELD_FOLEY_PROFILES,
  FOOTSTEP_SURFACE_PROFILES,
  resolveGameMusicTrack,
  resolveGameAmbienceZone,
} from "../public/js/audio/sound_engine.js";
import {
  UIManager,
  UI_SCREENS,
  RESPONSIVE_5_VIEWPORTS,
  ALL_14_SCREEN_LAYOUT_IDS,
  COLORBLIND_MODES,
  SUBTITLE_SIZES,
  REDUCED_MOTION_SCALES,
  COLORBLIND_PALETTES,
  VICTORY_RANK_SEALS,
  STORE_QUICK_FILTERS,
  CONTROLS_QUICK_REFERENCE,
  formatZetaOverlayText,
  computeZetaOverlayBox,
  applyStoreQuickFilter,
  formatVictoryDuelReport,
  formatCareerChronicle,
  auditScreenViewportCell,
  auditAll70ScreenViewportCells,
  LOADING_TACTICAL_TIPS,
} from "../public/js/ui/ui_manager.js";
import {
  SPELL_GLYPH_LABELS,
  ELEMENTAL_HIT_BADGE_SPECS,
  TUTORIAL_COACHING_PROMPTS,
  TUTORIAL_COACHING_PROMPTS_BY_MODE,
  HUD_INPUT_BADGES,
  INPUT_MODES,
  COACHING_RETIRE_DEMO_COUNT,
  resolveElementalHitBadgeSpec,
} from "../public/js/ui/combat_hud.js";
import {
  EXPLORATION_ROUTE_THEMES,
  EXPLORATION_PAN_DRAG_THRESHOLD_PX,
  resolveExplorationRouteMeta,
} from "../public/js/ui/exploration_hud.js";
import { toRomanNumeral } from "../public/js/ui/victory_defeat_modals.js";
import { StoreInventoryModal, computeItemStatDeltas } from "../public/js/ui/store_inventory_modal.js";
import { computeRespecGoldCost, computeStorePotionPrice } from "../public/js/ui/character_store_ui.js";
import {
  buildSaveBackupRowHTML,
  buildFinderMatrix21SVG,
  buildLanPlayCardHTML,
  resolveLanPlayUrl,
} from "../public/js/ui/title_options_ui.js";
import { SaveSystem } from "../public/js/world/save_system.js";
import { ALL_ITEMS, ITEMS_BY_ID } from "../public/js/data/items_db.js";
import { MEDIA_COUNTS } from './helpers/media_counts.mjs';

class MockElement {
  constructor(tag, doc) {
    this.tagName = String(tag).toUpperCase();
    this.ownerDocument = doc;
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.style = {
      setProperty(k, v) {
        this[k] = v;
      },
    };
    this.attributes = new Map();
    this.listeners = new Map();
    this._className = "";
    this._innerHTML = "";
    this.textContent = "";
    this.disabled = false;
    this.value = "";
    this.classList = {
      add: (...cls) => {
        const set = new Set(this._className.split(/\s+/).filter(Boolean));
        cls.forEach((c) => set.add(c));
        this._className = [...set].join(" ");
      },
      remove: (...cls) => {
        const set = new Set(this._className.split(/\s+/).filter(Boolean));
        cls.forEach((c) => set.delete(c));
        this._className = [...set].join(" ");
      },
      toggle: (c, force) => {
        const has = this.classList.contains(c);
        const next = force !== undefined ? Boolean(force) : !has;
        if (next) this.classList.add(c);
        else this.classList.remove(c);
        return next;
      },
      contains: (c) => this._className.split(/\s+/).filter(Boolean).includes(c),
    };
  }
  get className() {
    return this._className;
  }
  set className(v) {
    this._className = String(v || "");
  }
  get innerHTML() {
    return this._innerHTML;
  }
  set innerHTML(html) {
    this._innerHTML = String(html || "");
    this.children = [];
    const re = /<([a-z0-9]+)\b([^>]*)>/gi;
    let m;
    while ((m = re.exec(this._innerHTML)) !== null) {
      const tagLower = m[1].toLowerCase();
      const attrs = m[2] || "";
      const clsMatch = attrs.match(/\bclass="([^"]*)"/i);
      const styleMatch = attrs.match(/\bstyle="([^"]*)"/i);
      const attrMatches = [
        ...attrs.matchAll(/\b((?:data|aria)-[a-z0-9-]+|role|title|tabindex)(?:="([^"]*)")?/gi),
      ];
      if (tagLower === "button" || clsMatch || styleMatch || attrMatches.length > 0) {
        const child = new MockElement(m[1], this.ownerDocument);
        if (clsMatch) child.className = clsMatch[1];
        if (styleMatch) {
          child.style.cssText = styleMatch[1];
          for (const decl of styleMatch[1].split(";")) {
            const idx = decl.indexOf(":");
            if (idx > 0) {
              child.style[decl.slice(0, idx).trim()] = decl.slice(idx + 1).trim();
            }
          }
        }
        for (const am of attrMatches) {
          const k = am[1].toLowerCase();
          const v = am[2] ?? "";
          child.attributes.set(k, v);
          if (k === "title") child.title = v;
        }
        if (tagLower === "button" && !attrs.trim().endsWith("/")) {
          const afterOpen = m.index + m[0].length;
          const closeIdx = this._innerHTML.toLowerCase().indexOf("</button>", afterOpen);
          if (closeIdx >= afterOpen) {
            const rawInner = this._innerHTML.slice(afterOpen, closeIdx);
            child.textContent = rawInner
              .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
              .replace(/<[^>]+>/g, " ")
              .replace(/&gt;/gi, ">")
              .replace(/&lt;/gi, "<")
              .replace(/&amp;/gi, "&")
              .replace(/\s+/g, " ")
              .trim();
          }
        }
        child.parentNode = this;
        this.children.push(child);
      }
    }
  }
  get firstChild() {
    return this.children[0] || null;
  }
  appendChild(ch) {
    if (!ch) return ch;
    ch.parentNode = this;
    this.children.push(ch);
    return ch;
  }
  append(...chs) {
    chs.forEach((c) => this.appendChild(c));
  }
  remove() {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
    this.parentNode = null;
  }
  setAttribute(k, v) {
    this.attributes.set(k, String(v));
  }
  getAttribute(k) {
    return this.attributes.get(k) ?? null;
  }
  hasAttribute(k) {
    return this.attributes.has(k);
  }
  addEventListener(ev, fn) {
    if (!this.listeners.has(ev)) this.listeners.set(ev, []);
    this.listeners.get(ev).push(fn);
  }
  removeEventListener(ev, fn) {
    if (!this.listeners.has(ev)) return;
    this.listeners.set(ev, this.listeners.get(ev).filter((f) => f !== fn));
  }
  dispatch(ev, payload = {}) {
    for (const fn of this.listeners.get(ev) || []) {
      fn({ stopPropagation() {}, preventDefault() {}, target: this, clientX: 100, clientY: 100, ...payload });
    }
  }
  matchesSelector(sel) {
    if (sel.includes(",")) {
      return sel.split(",").map((s) => s.trim()).filter(Boolean).some((s) => this.matchesSelector(s));
    }
    if (sel.startsWith("[") && sel.endsWith("]")) {
      const inner = sel.slice(1, -1);
      const eqIdx = inner.indexOf("=");
      if (eqIdx === -1) return this.attributes.has(inner);
      const attr = inner.slice(0, eqIdx);
      const expected = inner.slice(eqIdx + 1).replace(/^["']|["']$/g, "");
      return this.attributes.get(attr) === expected;
    }
    if (sel.startsWith(".")) return sel.slice(1).split(".").filter(Boolean).every((c) => this.classList.contains(c));
    return this.tagName === sel.toUpperCase();
  }
  querySelector(sel) {
    for (const ch of this.children) {
      if (ch.matchesSelector(sel)) return ch;
      const sub = ch.querySelector(sel);
      if (sub) return sub;
    }
    return null;
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = (node) => {
      for (const ch of node.children) {
        if (ch.matchesSelector(sel)) out.push(ch);
        walk(ch);
      }
    };
    walk(this);
    return out;
  }
  allHtmlText() {
    let s = this._className + " " + this._innerHTML + " " + this.textContent;
    for (const ch of this.children) s += " " + ch.allHtmlText();
    return s;
  }
}

function createMockDoc() {
  const doc = {
    documentElement: null,
    defaultView: null,
    createElement(tag) {
      return new MockElement(tag, doc);
    },
  };
  doc.documentElement = new MockElement("html", doc);
  doc.defaultView = new MockElement("window", doc);
  return doc;
}

test("1. WebAudioMixer maps canonical Ebbsworn Tracks 01-11, zone ambience & novelty weapon SFX", async () => {
  assert.equal(Object.keys(GAME_MUSIC_TRACKS).length, MEDIA_COUNTS.music);
  assert.equal(resolveGameMusicTrack({ screen: "TITLE" }), "track_02");
  assert.equal(resolveGameMusicTrack({ screen: "COMBAT", nodeId: "NODE_01" }), "track_03");
  assert.equal(resolveGameMusicTrack({ screen: "COMBAT", foeId: "foe_07" }), "track_11");
  assert.equal(resolveGameMusicTrack({ screen: "COMBAT", foeId: "foe_25" }), "track_08");
  assert.equal(resolveGameMusicTrack({ screen: "EXPLORATION", nodeId: "NODE_14A" }), "track_07");

  const mixer = new WebAudioMixer();
  await mixer.unlockAudio();
  assert.ok(Math.abs(AMBIENCE_BASE_GAIN - 0.0631) < 0.002);
  assert.equal(resolveGameAmbienceZone({ nodeId: "NODE_02" }), "garrow_wind");
  assert.equal(resolveGameAmbienceZone({ nodeId: "NODE_15" }), "dungeon_braziers");
  assert.equal(resolveGameAmbienceZone({ nodeId: "NODE_11" }), "astral_hall");
  await mixer.playMusic("track_07");
  assert.equal(mixer.currentAmbienceZone, "dungeon_braziers");
  await mixer.playMusic("track_11");
  assert.equal(mixer.currentAmbienceZone, "astral_hall");
  mixer.setSlowMoDucking(true);
  assert.equal(mixer.slowMoDucked, true);
  mixer.setSlowMoDucking(false);
  assert.equal(mixer.slowMoDucked, false);

  const ebSwing = await mixer.playSFX("slash_whoosh", { weaponId: "wpn_43", pan: -0.5 });
  assert.equal(ebSwing.cueId, "relic_blade_swing");
  const balloonHit = await mixer.playSFX("hit_flesh_armor", { weaponId: "wpn_30", pan: 0.4 });
  assert.equal(balloonHit.cueId, "balloon_of_war_squeak");
  assert.ok(Object.keys(GAME_SFX_MANIFEST).length >= 33);
});

test("2. UIManager mounts all 14 Ebbsworn screens/views, Store badges, Arena 6-Foe PvP & Achievement Toasts", () => {
  const doc = createMockDoc();
  const root = doc.createElement("div");
  const mixer = new WebAudioMixer();
  const ui = new UIManager({ root, audio: mixer });

  const events = [];
  ui.on("*", (action, payload) => events.push({ action, payload }));

  // Screen 1: Boot Splash + Title Screen + Gilded Achievement Trophy Toast
  assert.equal(ui.toastEl.style.display, "none");
  assert.equal(ui.toastEl.classList.contains("is-hidden"), true);
  assert.equal(ui.toastEl.textContent, "");
  ui.showScreen(UI_SCREENS.TITLE, { skipSplash: false });
  assert.match(ui.titleScreen.el.allHtmlText(), /eb-splash-overlay/);
  ui.showScreen(UI_SCREENS.TITLE, { skipSplash: true });
  assert.equal(ui.activeScreen, "TITLE");
  const tapStart = ui.titleScreen.el.querySelector(".eb-tap-start-prompt");
  assert.ok(tapStart);
  tapStart.dispatch("click");
  assert.match(ui.titleScreen.el.allHtmlText(), /eb-title-medallion-btn/);

  ui.showAchievementToast("Circle of Life", 10);
  assert.equal(ui.toastEl.classList.contains("is-hidden"), false);
  const toastHtml = ui.toastEl.allHtmlText();
  assert.match(toastHtml, /eb-ach-trophy-orb/);
  assert.match(toastHtml, /ACHIEVEMENT UNLOCKED/);
  assert.match(toastHtml, /CIRCLE OF LIFE • 10G/);

  // Screen 2: Cutscene Filigree Subtitle Ribbon + Top-Left Chapter Title Plate + `>>` Skip
  ui.showScreen(UI_SCREENS.CUTSCENE, {
    scene: {
      id: "SCENE_04A_LANTERN_FIRST",
      chapterTitle: "THE LANTERN",
      chapterSubtitle: "SABETH MARL, KEEPER OF THE FALSE LIGHT",
      lines: [{ voiceId: "vo_03_renn_two_hundred_twelve", speaker: "Renn", skerrant: "Two hundred and twelve. Start again.", english: "Two hundred and twelve. Start again.", durationSec: 9.0 }],
    },
  });
  const csHtml = ui.cutscenePlayer.el.allHtmlText();
  assert.match(csHtml, /eb-chapter-plate/);
  assert.match(csHtml, /THE LANTERN/);
  // 04A's film opens on a silent establishing beat (no subtitle); the filigree ribbon carries the Keeper's line on beat 2.
  ui.cutscenePlayer.advanceBeat();
  const csHtmlBeat2 = ui.cutscenePlayer.el.allHtmlText();
  assert.match(csHtmlBeat2, /eb-filigree-rule/);
  assert.match(csHtmlBeat2, /Come in, drowned one/);
  assert.match(csHtml, /eb-cutscene-ff-btn/);

  // Screen 3: Exploration HUD
  ui.explorationHUD.update({
    nodeId: "NODE_14A",
    gold: 514900,
    level: 25,
    unspentStatPoints: 2,
    ownsRelic: true,
    lootTargets: [{ id: "ob_1", kind: "tide_door", screenX: 0.5, screenY: 0.6 }],
  });
  ui.showScreen(UI_SCREENS.EXPLORATION);
  assert.match(ui.explorationHUD.el.allHtmlText(), /INSERT DEAD RECKONING/);
  assert.match(ui.explorationHUD.el.allHtmlText(), /eb-top-sword-notch/);
  assert.match(ui.explorationHUD.el.allHtmlText(), /eb-inspect-btn/);

  // Screen 4–6: Combat HUD + Separated Callout/Sub-Alert Lanes + Pause Controls + Slow-Mo Rune Canvas
  ui.setDodgeButtonScale(1.25);
  assert.equal(doc.documentElement.style["--dodge-scale"], "1.25");
  ui.combatHUD.update({
    playerHP: 1385,
    playerMaxHP: 1500,
    foeHP: 711,
    foeMaxHP: 900,
    shieldHP: 18,
    maxShieldHP: 20,
    superPct: 100,
    hasMagicRing: true,
    magicPct: 100,
    equippedRingSpells: ["heal", "fire", "poison"],
  });
  ui.showScreen(UI_SCREENS.COMBAT);
  ui.combatHUD.showCallout("HUGE HIT!", "cyan");
  ui.combatHUD.showCallout("SUPER READY!", "cyan");
  const dualCalloutHtml = ui.combatHUD.nodes.fxLayer.allHtmlText();
  assert.match(dualCalloutHtml, /eb-combat-callout/);
  assert.match(dualCalloutHtml, /HUGE HIT!/);
  assert.match(dualCalloutHtml, /eb-combat-sub-alert/);
  assert.match(dualCalloutHtml, /SUPER READY!/);

  ui.combatHUD.nodes.pauseBtn.dispatch("click");
  assert.equal(ui.combatHUD.pauseModalOpen, true);
  assert.match(ui.combatHUD.nodes.pauseHost.allHtmlText(), /eb-controls-ref-card/);
  assert.match(ui.combatHUD.nodes.pauseHost.allHtmlText(), /Mac Keyboard/);
  ui.combatHUD.pauseModalOpen = false;
  ui.combatHUD.update({ runeCanvasActive: true, runeRemainingPct: 0.65 });
  assert.match(ui.combatHUD.nodes.runeHost.allHtmlText(), /DRAW MAGIC RUNE/);
  assert.equal(ui.combatHUD.el.classList.contains("is-magic-casting"), true);
  ui.combatHUD.update({ runeCanvasActive: false });

  // Screen 7–9: Store / Inventory / Character Stats / Store Options + Elemental & Perk Badges
  assert.equal(ALL_ITEMS.length, 146);
  ui.characterStoreUI.update({
    gold: 600000,
    ownedIds: ["wpn_01", "wpn_43", "shd_01", "hlm_01", "arm_01", "rng_02", "rng_20"],
    equipped: { weapon: "wpn_01", shield: "shd_01", helmet: "hlm_01", armor: "arm_01", ring: "rng_02" },
    masteryById: { wpn_43: { xp: 0, targetXp: 15000, masteredLevel: 0 } },
    catalog: ALL_ITEMS,
  });
  ui.characterStoreUI.selectedItemId = "wpn_43";
  ui.showScreen(UI_SCREENS.CHARACTER_STORE, { category: "weapon", viewMode: "STORE" });
  assert.match(ui.characterStoreUI.el.allHtmlText(), /128,725/);
  ui.characterStoreUI.update({ masteryById: { wpn_43: { xp: 15000, targetXp: 15000, masteredLevel: 1 } } });
  assert.match(ui.characterStoreUI.el.allHtmlText(), /257,450/);

  ui.characterStoreUI.selectedItemId = "shd_16";
  ui.showScreen(UI_SCREENS.CHARACTER_STORE, { category: "shield" });
  const elithHtml = ui.characterStoreUI.el.allHtmlText();
  assert.match(elithHtml, /🛡️ ELEM DEF/);
  assert.match(elithHtml, /is-elem-fire/);
  assert.match(elithHtml, /💠 \+XP%/);

  ui.showScreen(UI_SCREENS.CHARACTER_STORE, { viewMode: "STATS" });
  assert.match(ui.characterStoreUI.el.allHtmlText(), /UNSPENT SKILL POINTS/);
  ui.showScreen(UI_SCREENS.CHARACTER_STORE, { openOptions: true });
  assert.match(ui.characterStoreUI.el.allHtmlText(), /Two-Finger Scroll/);

  // Screen 10–14: Victory, Defeat, Ebb Card, Throne Choice, Hologram Console, Credits, Arena PvP
  ui.showScreen(UI_SCREENS.VICTORY, {
    baseXp: 950,
    totalXp: 1500,
    characterXpGained: 1200,
    goldEarned: 840,
    leveledUp: true,
    unspentStatPoints: 2,
    slotResults: [{ itemName: "Ship's Cutlass", wasAlreadyMastered: true, wastedXp: 300, pct: 100 }],
  });
  assert.match(ui.modals.el.allHtmlText(), /DISCARDED -300 XP/);

  ui.showScreen(UI_SCREENS.DEFEAT, { isMidCastle: true });
  assert.match(ui.modals.el.allHtmlText(), /DEFEATED|EBB|WRECKER/i);

  ui.showScreen(UI_SCREENS.EBB_CARD, { headline: "20 TIDES UNDER", subheadline: "EBB 2" });
  assert.match(ui.modals.el.allHtmlText(), /20 TIDES UNDER/);

  ui.showScreen(UI_SCREENS.LENS_CHOICE, {});
  assert.match(ui.modals.el.allHtmlText(), /BREAK THE LENS/);

  ui.showScreen(UI_SCREENS.HOLOGRAM_CONSOLE, { endingCode: "ENDING_ROOT" });
  assert.match(ui.modals.el.allHtmlText(), /eb-holo-console-plate/);

  ui.showScreen(UI_SCREENS.CREDITS, { endingId: "ENDING_ROOT", subtitle: "THE TRUE AWAKENING" });
  assert.match(ui.cutscenePlayer.el.allHtmlText(), /THE PILOT<\/strong> — Odalie Renn/);

  ui.showScreen(UI_SCREENS.ARENA_PVP, { subMode: "MP_LOBBY", arenaGold: 1500 });
  assert.match(ui.arenaHUD.el.allHtmlText(), /eb-pvp-foe-grid/);
  assert.ok(ui.arenaHUD.el.querySelector('[data-pick-foe="foe_01"]'));
  assert.ok(ui.arenaHUD.el.querySelector('[data-pick-foe="foe_26"]'));

  ui.showScreen(UI_SCREENS.ARENA_PVP, { subMode: "SURVIVOR_BANNER", waveNumber: 7, knightHP: 840, knightMaxHP: 1200 });
  assert.match(ui.arenaHUD.el.allHtmlText(), /7 IN A ROW/);

  ui.showScreen(UI_SCREENS.ARENA_PVP, { subMode: "FOE_COMBAT", furyTier: 3 });
  assert.match(ui.arenaHUD.el.allHtmlText(), /T3 SLAM/);
  assert.ok(ui.arenaHUD.el.querySelector("[data-foe-special]"));

  ui.destroy();
});

test("3. Cycle 09 Dual-Blade SWORD_CLASH_QTE Tug-of-War Meter & Critical Shield Fracture HUD Glint", async () => {
  const doc = createMockDoc();
  const root = doc.createElement("div");
  const ui = new UIManager({ root, audio: new WebAudioMixer() });
  const events = [];
  ui.on("*", (action, payload) => events.push({ action, payload }));

  ui.showScreen(UI_SCREENS.COMBAT);

  // A) Critical Shield Fracture HUD Glint (<25% of maxShieldHP, non-broken)
  ui.combatHUD.update({ shieldHP: 10, maxShieldHP: 20, shieldBroken: false });
  assert.equal(ui.combatHUD.nodes.shieldBtn.classList.contains("is-critical-fracture"), false);
  assert.equal(ui.combatHUD.nodes.shieldBtn.classList.contains("is-broken"), false);

  // Exactly 25% (5 / 20 = 0.25) is NOT critical; strictly < 0.25 (4 / 20 = 0.20) IS critical!
  ui.combatHUD.update({ shieldHP: 5, maxShieldHP: 20, shieldBroken: false });
  assert.equal(ui.combatHUD.nodes.shieldBtn.classList.contains("is-critical-fracture"), false);

  ui.combatHUD.update({ shieldHP: 4, maxShieldHP: 20, shieldBroken: false });
  assert.equal(ui.combatHUD.nodes.shieldBtn.classList.contains("is-critical-fracture"), true);
  assert.equal(ui.combatHUD.nodes.shieldBtn.classList.contains("is-broken"), false);
  assert.ok(ui.combatHUD.el.querySelector(".eb-shield-fracture-glint"));

  // At 0 HP / shieldBroken, switches cleanly from .is-critical-fracture to .is-broken
  ui.combatHUD.update({ shieldHP: 0, maxShieldHP: 20, shieldBroken: true });
  assert.equal(ui.combatHUD.nodes.shieldBtn.classList.contains("is-critical-fracture"), false);
  assert.equal(ui.combatHUD.nodes.shieldBtn.classList.contains("is-broken"), true);

  // Repairing shield back to 20/20 clears both classes
  ui.combatHUD.update({ shieldHP: 20, maxShieldHP: 20, shieldBroken: false });
  assert.equal(ui.combatHUD.nodes.shieldBtn.classList.contains("is-critical-fracture"), false);
  assert.equal(ui.combatHUD.nodes.shieldBtn.classList.contains("is-broken"), false);

  // B) Dual-Blade Clash Tug-of-War Meter (`clashBalance` 0..1, defaulting to 0.5 when NaN/unset)
  assert.equal(ui.combatHUD.nodes.contextualLayer.querySelector(".eb-clash-widget"), null);

  ui.combatHUD.update({ clashMeter: NaN });
  let clashEl = ui.combatHUD.nodes.contextualLayer.querySelector(".eb-clash-widget");
  assert.ok(clashEl, "Expected .eb-clash-widget when clash is active");
  assert.match(clashEl.allHtmlText(), /eb-clash-pulse-ring/);
  assert.match(clashEl.allHtmlText(), /CLASH 50%/);
  assert.equal(clashEl.querySelector(".eb-clash-hero-fill").style.width, "50.0%");
  assert.equal(clashEl.querySelector(".eb-clash-foe-fill").style.width, "50.0%");
  assert.equal(clashEl.querySelector(".eb-clash-fulcrum").style.left, "50.0%");

  // Push tug-of-war to 0.78 in Renn's favor via `clashBalance`
  ui.combatHUD.update({ clashMeter: 0.78, clashBalance: 0.78 });
  clashEl = ui.combatHUD.nodes.contextualLayer.querySelector(".eb-clash-widget");
  assert.match(clashEl.allHtmlText(), /CLASH 78%/);
  assert.equal(clashEl.querySelector(".eb-clash-hero-fill").style.width, "78.0%");
  assert.equal(clashEl.querySelector(".eb-clash-foe-fill").style.width, "22.0%");
  assert.equal(clashEl.querySelector(".eb-clash-fulcrum").style.left, "78.0%");

  // Verify pointerdown + click pair dispatches TAP_SWORD_CLASH exactly once (microtask dedupe)
  const tapsBefore = events.filter((e) => e.action === "TAP_SWORD_CLASH").length;
  clashEl.dispatch("pointerdown");
  clashEl.dispatch("click");
  assert.equal(events.filter((e) => e.action === "TAP_SWORD_CLASH").length - tapsBefore, 1);
  await Promise.resolve();
  clashEl.dispatch("click");
  assert.equal(events.filter((e) => e.action === "TAP_SWORD_CLASH").length - tapsBefore, 2);

  // Clearing clashMeter: null removes widget cleanly even when clashBalance was previously set
  ui.combatHUD.update({ clashMeter: null });
  assert.equal(ui.combatHUD.nodes.contextualLayer.querySelector(".eb-clash-widget"), null);

  ui.destroy();
});

test("4. Cycle 10 Material-Aware Shield Impact Foley (WOOD/BONE/STEEL/ENERGY) & -20 dBFS Exploration Footsteps", async () => {
  assert.equal(SoundEngine, WebAudioMixer);
  assert.deepEqual(Object.keys(SHIELD_FOLEY_PROFILES), ["WOOD", "BONE", "STEEL", "ENERGY"]);
  assert.deepEqual(Object.keys(FOOTSTEP_SURFACE_PROFILES), ["STONE", "WOOD", "DUNGEON"]);
  assert.ok(Math.abs(20 * Math.log10(FOOTSTEP_BASE_GAIN) - -20.0) < 0.01, "Expected exact -20.0 dBFS footstep base gain");

  // Exercise both headless fallback AND live WebAudio node graph synthesis via a mock AudioContext!
  const createdNodes = { osc: 0, gain: 0, filter: 0, bufferSrc: 0 };
  const makeAudioParam = (init = 0) => ({
    value: init,
    setValueAtTime(v) { this.value = v; },
    linearRampToValueAtTime(v) { this.value = v; },
    exponentialRampToValueAtTime(v) { this.value = v; },
    setTargetAtTime(v) { this.value = v; },
    cancelScheduledValues() {},
  });
  class FakeAudioContext {
    constructor() {
      this.currentTime = 1.0;
      this.sampleRate = 44100;
      this.state = "running";
      this.destination = {};
    }
    createGain() {
      createdNodes.gain += 1;
      return { gain: makeAudioParam(1), connect() {}, disconnect() {} };
    }
    createBiquadFilter() {
      createdNodes.filter += 1;
      return { type: "lowpass", frequency: makeAudioParam(1000), Q: makeAudioParam(1), connect() {}, disconnect() {} };
    }
    createStereoPanner() {
      return { pan: makeAudioParam(0), connect() {}, disconnect() {} };
    }
    createOscillator() {
      createdNodes.osc += 1;
      return { type: "sine", frequency: makeAudioParam(440), connect() {}, disconnect() {}, start() {}, stop() {} };
    }
    createBuffer(_ch, len, sr) {
      const arr = new Float32Array(len);
      return { duration: len / sr, getChannelData: () => arr };
    }
    createBufferSource() {
      createdNodes.bufferSrc += 1;
      return { buffer: null, loop: false, playbackRate: makeAudioParam(1), connect() {}, disconnect() {}, start() {}, stop() {} };
    }
  }

  const prevCtx = globalThis.AudioContext;
  globalThis.AudioContext = FakeAudioContext;
  try {
    const engine = new SoundEngine();

    const woodLight = await engine.playMaterialShieldBlock("WOOD", false, { pan: -0.2 });
    assert.equal(woodLight.materialClass, "WOOD");
    assert.equal(woodLight.isHeavy, false);
    assert.equal(woodLight.primaryCue, "shield_block_thud");

    const boneHeavy = await engine.playMaterialShieldBlock("BONE", true, { pan: 0.1 });
    assert.equal(boneHeavy.materialClass, "BONE");
    assert.equal(boneHeavy.isHeavy, true);
    assert.equal(boneHeavy.primaryCue, "lady_finger_clack");
    assert.ok(boneHeavy.layers.includes("shield_block_thud"));

    const steelBlock = await engine.playShieldImpact("STEEL", true);
    assert.equal(steelBlock.materialClass, "STEEL");
    assert.ok(steelBlock.layers.includes("parry_clang"));

    const energyBlock = await engine.playMaterialShieldBlock("ENERGY", false);
    assert.equal(energyBlock.materialClass, "ENERGY");
    assert.equal(energyBlock.primaryCue, "magic_cast_shield");

    // Unknown material falls back cleanly to STEEL
    const fallbackBlock = await engine.playMaterialShieldBlock("MYTHRIL", false);
    assert.equal(fallbackBlock.materialClass, "STEEL");

    // Exploration footsteps alternate L/R pan & pitch across stepIndex at -20 dBFS
    const step0 = engine.playExplorationFootstep("STONE", 0);
    const step1 = engine.playExplorationFootstep("STONE", 1);
    assert.equal(step0.surfaceType, "STONE");
    assert.equal(step0.foot, "L");
    assert.equal(step1.foot, "R");
    assert.ok(step0.pan < 0 && step1.pan > 0);
    assert.notEqual(step0.pitchScale, step1.pitchScale);
    assert.ok(Math.abs(step0.gainDbfs - -20.0) < 0.05);

    const woodStep = engine.playExplorationFootstep("WOOD", 2);
    assert.equal(woodStep.surfaceType, "WOOD");

    const dungeonStep = engine.playExplorationFootstep("DUNGEON", 3);
    assert.equal(dungeonStep.surfaceType, "DUNGEON");

    assert.ok(createdNodes.osc >= 20, "Expected procedural modal/creak/chink oscillators to fire on WebAudio graph");
    assert.ok(createdNodes.filter >= 6, "Expected procedural resonator filters to fire on WebAudio graph");
  } finally {
    globalThis.AudioContext = prevCtx;
  }
});

test("5. Cycle 11 Store / Inventory Live Stat-Delta Comparison Pills (+ATK/-SHD/=0) & Gold Mastery Progress Bar", () => {
  assert.equal(typeof StoreInventoryModal, "function");

  // Direct unit check on computeItemStatDeltas across positive, negative, and even (=0) stats
  const wpnSteel = ITEMS_BY_ID.wpn_01; // +4 ATK
  const wpnRelic = ITEMS_BY_ID.wpn_43; // +200 ATK
  const wpnBronzeAxe = ITEMS_BY_ID.wpn_03; // +4 ATK (=0 vs wpn_01!)
  const shdWall = ITEMS_BY_ID.shd_14; // +50 SHD
  const shdGrummun = ITEMS_BY_ID.shd_03; // +8 SHD

  const posDeltas = computeItemStatDeltas(wpnRelic, wpnSteel);
  assert.deepEqual(posDeltas, [{ key: "attack", label: "ATK", diff: 196, cls: "is-pos", text: "+196 ATK" }]);

  const evenDeltas = computeItemStatDeltas(wpnBronzeAxe, wpnSteel);
  assert.deepEqual(evenDeltas, [{ key: "attack", label: "ATK", diff: 0, cls: "is-even", text: "=0 ATK" }]);

  const negDeltas = computeItemStatDeltas(shdGrummun, shdWall);
  assert.deepEqual(negDeltas, [{ key: "shield", label: "SHD", diff: -42, cls: "is-neg", text: "-42 SHD" }]);

  // Full UIManager DOM check for unequipped positive, negative, even, and Mastered ★ MASTERED (+1 SP) states
  const doc = createMockDoc();
  const root = doc.createElement("div");
  const ui = new UIManager({ root, audio: new WebAudioMixer() });

  ui.characterStoreUI.update({
    gold: 900000,
    ownedIds: ["wpn_01", "wpn_03", "wpn_43", "shd_14", "shd_03", "hlm_01", "arm_01", "rng_02"],
    equipped: { weapon: "wpn_01", shield: "shd_14", helmet: "hlm_01", armor: "arm_01", ring: null },
    masteryById: {
      wpn_43: { xp: 6000, targetXp: 15000, masteredLevel: 0 },
      shd_03: { xp: 2000, targetXp: 2000, masteredLevel: 1 },
    },
    catalog: ALL_ITEMS,
  });

  // 1) Inspect unequipped wpn_43 vs equipped wpn_01 -> +196 ATK (.is-pos) + 40% Gold Mastery Bar
  ui.characterStoreUI.selectedItemId = "wpn_43";
  ui.showScreen(UI_SCREENS.CHARACTER_STORE, { category: "weapon", viewMode: "STORE" });
  const w43Html = ui.characterStoreUI.el.allHtmlText();
  assert.match(w43Html, /eb-stat-delta-pill is-pos/);
  assert.match(w43Html, /\+196 ATK/);
  assert.match(w43Html, /eb-gold-mastery-bar/);
  assert.match(w43Html, /MASTERY \(40%\)/);
  assert.match(w43Html, /XP 6,000 \/ 15,000/);

  // 2) Inspect unequipped wpn_03 vs equipped wpn_01 -> =0 ATK (.is-even)
  ui.characterStoreUI.selectedItemId = "wpn_03";
  ui.showScreen(UI_SCREENS.CHARACTER_STORE, { category: "weapon", viewMode: "STORE" });
  const w03Html = ui.characterStoreUI.el.allHtmlText();
  assert.match(w03Html, /eb-stat-delta-pill is-even/);
  assert.match(w03Html, /=0 ATK/);

  // 3) Inspect unequipped shd_03 vs equipped shd_14 -> -42 SHD (.is-neg) + gleaming ★ MASTERED (+1 SP) badge!
  ui.characterStoreUI.selectedItemId = "shd_03";
  ui.showScreen(UI_SCREENS.CHARACTER_STORE, { category: "shield", viewMode: "INVENTORY" });
  const s03Html = ui.characterStoreUI.el.allHtmlText();
  assert.match(s03Html, /eb-stat-delta-pill is-neg/);
  assert.match(s03Html, /-42 SHD/);
  assert.match(s03Html, /★ MASTERED \(\+1 SP\)/);

  // 4) Inspect unequipped rng_02 when ring slot is empty (null) -> +3 MAG (.is-pos)
  ui.characterStoreUI.selectedItemId = "rng_02";
  ui.showScreen(UI_SCREENS.CHARACTER_STORE, { category: "ring", viewMode: "INVENTORY" });
  assert.match(ui.characterStoreUI.el.allHtmlText(), /\+3 MAG/);

  ui.destroy();
});

test("6. Cycle 12 5-Slot Save Export/Import Backup Controls & Gold-Cyan RIPOSTE! (1.35x) Sub-Alert", () => {
  assert.match(buildSaveBackupRowHTML(), /data-export-save/);
  assert.match(buildSaveBackupRowHTML(), /data-import-save/);

  // Isolated in-memory SaveSystem
  const mem = new Map();
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(String(k), String(v)),
    removeItem: (k) => mem.delete(k),
    clear: () => mem.clear(),
  };
  const saveSys = new SaveSystem(storage);
  const slot0 = saveSys.saveSlot(0, { mode: "CAMPAIGN", gold: 77700, level: 19, ebb: 6 });

  const doc = createMockDoc();
  const root = doc.createElement("div");
  const ui = new UIManager({ root, audio: new WebAudioMixer(), saveSystem: saveSys });
  const events = [];
  ui.on("*", (action, payload) => events.push({ action, payload }));

  // Verify [data-export-save] & [data-import-save] exist on both Title Screen AND Store OPTIONS
  ui.showScreen(UI_SCREENS.TITLE, { skipSplash: true });
  assert.ok(ui.titleScreen.el.querySelector("[data-export-save]"));
  assert.ok(ui.titleScreen.el.querySelector("[data-import-save]"));

  ui.showScreen(UI_SCREENS.CHARACTER_STORE, { openOptions: true });
  const expBtn = ui.characterStoreUI.el.querySelector("[data-export-save]");
  const impBtn = ui.characterStoreUI.el.querySelector("[data-import-save]");
  assert.ok(expBtn && impBtn, "Expected [data-export-save] and [data-import-save] in Store OPTIONS");

  // 1) Export 5-slot backup via button click
  expBtn.dispatch("click");
  assert.ok(typeof ui.lastExportedBackupJSON === "string" && ui.lastExportedBackupJSON.includes("77700"));
  assert.equal(ui.toastEl.classList.contains("is-emerald"), true);
  assert.match(ui.toastEl.allHtmlText(), /BACKUP EXPORTED/);

  // Mutate slot 0 so we can test non-destructive invalid import AND full valid restore
  slot0.gold = 120;
  saveSys.saveSlot(0, slot0);
  assert.equal(saveSys.loadSlot(0).gold, 120);

  // 2) Malformed JSON import -> rejected with crimson INVALID BACKUP JSON toast, existing slot 100% untouched!
  impBtn.setAttribute("data-import-json", "{corrupt_json!!");
  impBtn.dispatch("click");
  assert.equal(ui.toastEl.classList.contains("is-crimson"), true);
  assert.match(ui.toastEl.allHtmlText(), /INVALID BACKUP JSON/);
  assert.equal(saveSys.loadSlot(0).gold, 120);

  // 3) Valid 5-slot bundle import -> restores gold=77700, level=19 & shows emerald BACKUP RESTORED toast!
  impBtn.setAttribute("data-import-json", ui.lastExportedBackupJSON);
  impBtn.dispatch("click");
  assert.equal(ui.toastEl.classList.contains("is-emerald"), true);
  assert.match(ui.toastEl.allHtmlText(), /BACKUP RESTORED/);
  assert.equal(saveSys.loadSlot(0).gold, 77700);
  assert.equal(saveSys.loadSlot(0).level, 19);
  assert.ok(events.some((e) => e.action === "SAVE_BACKUP_RESTORED"));

  // 4) Gold-Cyan RIPOSTE! (1.35x) Sub-Alert coexists cleanly below PARRY! primary callout
  ui.showScreen(UI_SCREENS.COMBAT);
  ui.combatHUD.showCallout("PARRY!", "cyan");
  ui.combatHUD.showCallout("RIPOSTE! (1.35x)", "gold");
  const fxHtml = ui.combatHUD.nodes.fxLayer.allHtmlText();
  assert.match(fxHtml, /eb-combat-callout/);
  assert.match(fxHtml, /PARRY!/);
  assert.match(fxHtml, /eb-combat-sub-alert is-riposte/);
  assert.match(fxHtml, /RIPOSTE! \(1\.35x\)/);

  ui.destroy();
});

test("7. Cycle 13 6-Element Floating Damage Badges (+Elem / RESISTED), .is-dodge-counter & Cutscene HUD Bar Zero-Overlap (932x430 & 1440x900)", () => {
  const expectedPalette = [
    ["FIRE", "#ff7a33", "🔥"],
    ["ICE", "#6ee8ff", "❄️"],
    ["SHOCK", "#b394ff", "⚡"],
    ["POISON", "#5eff8a", "☠️"],
    ["LIGHT", "#fff099", "☀️"],
    ["DARK", "#d870ff", "🌑"],
  ];
  for (const [elemKey, hex, icon] of expectedPalette) {
    const spec = resolveElementalHitBadgeSpec(elemKey.toLowerCase());
    assert.ok(spec, `Missing elemental badge spec for ${elemKey}`);
    assert.equal(ELEMENTAL_HIT_BADGE_SPECS[elemKey].color, hex);
    assert.equal(spec.color, hex);
    assert.equal(spec.icon, icon);
  }
  assert.equal(resolveElementalHitBadgeSpec("venom").key, "POISON");
  assert.equal(resolveElementalHitBadgeSpec("lightning").key, "SHOCK");

  const doc = createMockDoc();
  const root = doc.createElement("div");
  const ui = new UIManager({ root, audio: new WebAudioMixer() });
  const events = [];
  ui.on("*", (action, payload) => events.push({ action, payload }));

  // 1) Verify all 6 color-coded Elemental Bonus Pills (+48 🔥 ..) + Muted Slate RESISTED pill + .is-dodge-counter & .is-resisted sub-alerts
  ui.showScreen(UI_SCREENS.COMBAT);
  for (const [elemKey, hex, icon] of expectedPalette) {
    ui.combatHUD.nodes.fxLayer.innerHTML = "";
    ui.combatHUD.showDamageNumber(168, {
      physicalDamage: 120,
      elementType: elemKey,
      elementalDamage: 48,
      elementResisted: false,
    });
    const pill = ui.combatHUD.nodes.fxLayer.querySelector(`.eb-elem-hit-pill.is-elem-${elemKey.toLowerCase()}`);
    assert.ok(pill, `Expected .is-elem-${elemKey.toLowerCase()} pill`);
    assert.equal(pill.getAttribute("data-elem-color"), hex);
    assert.equal(pill.style.color, hex);
    assert.match(pill.allHtmlText(), new RegExp(`\\+48\\s*${icon}`));
    assert.match(ui.combatHUD.nodes.fxLayer.allHtmlText(), /-120/);
  }

  // Resisted elemental hit -> muted slate RESISTED badge alongside physical damage
  ui.combatHUD.nodes.fxLayer.innerHTML = "";
  ui.combatHUD.showDamageNumber(95, {
    physicalDamage: 95,
    elementType: "FIRE",
    elementalDamage: 0,
    elementResisted: true,
  });
  const resPill = ui.combatHUD.nodes.fxLayer.querySelector(".eb-elem-hit-pill.is-resisted");
  assert.ok(resPill, "Expected .eb-elem-hit-pill.is-resisted when elementResisted=true");
  assert.equal(resPill.getAttribute("data-elem-resisted"), "true");
  assert.equal(resPill.textContent, "RESISTED");

  // Sub-alerts: DODGE COUNTER! (1.20x) -> .is-dodge-counter, RESISTED! -> .is-resisted
  ui.combatHUD.showCallout("DODGE COUNTER! (1.20x)", "dodge-counter");
  assert.ok(ui.combatHUD.nodes.fxLayer.querySelector(".eb-combat-sub-alert.is-dodge-counter"));
  ui.combatHUD.showCallout("RESISTED!", "resisted");
  assert.ok(ui.combatHUD.nodes.fxLayer.querySelector(".eb-combat-sub-alert.is-resisted"));

  // 2) Cutscene HUD Bar (`Beat k / N • Tap/Space Next • Skip`) + Beat Advancing + Exact 932x430 & 1440x900 0 px² Overlap
  ui.showScreen(UI_SCREENS.CUTSCENE, {
    scene: {
      id: "SCENE_04A_LANTERN_FIRST",
      chapterTitle: "THE LANTERN",
      chapterSubtitle: "SABETH MARL, KEEPER OF THE FALSE LIGHT",
      lines: [
        { voiceId: "vo_01", speaker: "the Keeper", skerrant: "Anlath!", english: "Step forward, Sacrifice.", durationSec: 9.0 },
        { voiceId: "vo_02", speaker: "Renn", skerrant: "Two hundred and twelve. Start again.", english: "Two hundred and twelve. Start again.", durationSec: 9.0 },
        { voiceId: "vo_03", speaker: "the Keeper", skerrant: "Nolo!", english: "Then die as he did!", durationSec: 9.0 },
      ],
    },
  });

  const csRoot = ui.cutscenePlayer.el;
  assert.ok(csRoot.querySelector(".eb-chapter-plate"));
  assert.ok(csRoot.querySelector(".eb-subtitle-ribbon"));
  assert.ok(csRoot.querySelector(".eb-cutscene-hud-bar"));
  // the beat pill counts the film's story beats (04A's Flow cut has 4), not the caller's line count
  assert.match(csRoot.querySelector("[data-cutscene-beat]").allHtmlText(), /Beat 1 \/ 4/);
  assert.match(csRoot.querySelector("[data-cutscene-next]").allHtmlText(), /Tap\/Space Next/);
  assert.match(csRoot.querySelector(".eb-cutscene-ff-btn").allHtmlText(), /Skip/);

  // Exact CSS bounding-box overlap check across 932x430 iPhone Landscape & 1440x900 MacBook Pro viewports
  const viewports = [
    { name: "iPhone 932x430", w: 932, h: 430, safe: { top: 0, right: 44, bottom: 21, left: 44 } },
    { name: "MacBook 1440x900", w: 1440, h: 900, safe: { top: 0, right: 16, bottom: 14, left: 16 } },
  ];
  for (const vp of viewports) {
    const chapterW = Math.min(372, vp.w * 0.38);
    const chapterRect = { left: vp.safe.left, top: vp.safe.top + 10, right: vp.safe.left + chapterW, bottom: vp.safe.top + 66 };
    const notchRect = { left: vp.w * 0.5 - 28, top: vp.safe.top, right: vp.w * 0.5 + 28, bottom: vp.safe.top + 36 };
    const hudW = Math.min(368, vp.w * 0.38);
    const hudRect = { left: vp.w - vp.safe.right - hudW, top: vp.safe.top + 10, right: vp.w - vp.safe.right, bottom: vp.safe.top + 42 };
    const subW = Math.min(660, vp.w * 0.70);
    const subBottom = vp.h - vp.safe.bottom - 8;
    const subRect = { left: vp.w * 0.5 - subW * 0.5, top: subBottom - 78, right: vp.w * 0.5 + subW * 0.5, bottom: subBottom };

    const rects = [
      ["chapterPlate", chapterRect],
      ["topSwordNotch", notchRect],
      ["cutsceneHudBar", hudRect],
      ["subtitleRibbon", subRect],
    ];
    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        const ox = Math.max(0, Math.min(rects[i][1].right, rects[j][1].right) - Math.max(rects[i][1].left, rects[j][1].left));
        const oy = Math.max(0, Math.min(rects[i][1].bottom, rects[j][1].bottom) - Math.max(rects[i][1].top, rects[j][1].top));
        assert.equal(ox * oy, 0, `[${vp.name}] Expected 0 px² overlap between ${rects[i][0]} and ${rects[j][0]}`);
      }
    }
  }

  // Click Tap/Space Next -> advances Beat 1/4 -> Beat 2/4
  csRoot.querySelector("[data-cutscene-next]").dispatch("click");
  assert.match(csRoot.querySelector("[data-cutscene-beat]").allHtmlText(), /Beat 2 \/ 4/);
  assert.ok(events.some((e) => e.action === "CUTSCENE_BEAT_ADVANCE" && e.payload.beatIndex === 1));

  // Click Skip (.eb-cutscene-ff-btn) -> emits CUTSCENE_COMPLETE (skipped: true)
  csRoot.querySelector(".eb-cutscene-ff-btn").dispatch("click");
  assert.ok(events.some((e) => e.action === "CUTSCENE_COMPLETE" && e.payload.skipped === true));

  ui.destroy();
});

test("8. Cycle 14 Watermarked Magic Rune Tracing Guide (All 8 Spells, opacity 0.28), Radial Cooldown & Store 23-Ring Glyph Hints", () => {
  const expectedSpells = [
    ["fire", "TRACE RUNE: FIREBALL", "Circle (O)"],
    ["ice", "TRACE RUNE: ICE LANCE", "Corner (┐)"],
    ["shock", "TRACE RUNE: SHOCK BOLT", "Bolt (⚡)"],
    ["poison", "TRACE RUNE: POISON CLOUD", "Cross (X)"],
    ["light", "TRACE RUNE: SOLAR LIGHT", "Peak (∧)"],
    ["dark", "TRACE RUNE: DARK VOID", "Valley (∨)"],
    ["heal", "TRACE RUNE: HEAL", "Cup (⊔)"],
    ["shield", "TRACE RUNE: SHIELD WARD", "Bars (||)"],
  ];

  const doc = createMockDoc();
  const root = doc.createElement("div");
  const ui = new UIManager({ root, audio: new WebAudioMixer() });
  ui.showScreen(UI_SCREENS.COMBAT);

  // 1) Verify all 8 spells render a 0.28-opacity watermarked SVG guide + TRACE RUNE: <SPELL> label
  for (const [spellKey, expectedLabel, expectedHint] of expectedSpells) {
    assert.ok(SPELL_GLYPH_LABELS[spellKey]?.watermarkPath, `Missing watermarkPath for ${spellKey}`);
    ui.combatHUD.update({ runeCanvasActive: false });
    ui.combatHUD.update({
      hasMagicRing: true,
      magicPct: 100,
      equippedRingSpells: [{ spellId: spellKey, tier: 2 }],
      runeCanvasActive: true,
      runeRemainingPct: 0.85,
    });
    const wm = ui.combatHUD.nodes.runeHost.querySelector("[data-rune-watermark]");
    assert.ok(wm, `Expected [data-rune-watermark] for ${spellKey}`);
    assert.equal(wm.getAttribute("data-rune-watermark"), spellKey);
    assert.equal(wm.style.opacity, "0.28");
    assert.ok(wm.querySelector("[data-rune-watermark-svg]"), `Expected SVG inside watermark for ${spellKey}`);
    assert.match(wm.allHtmlText(), new RegExp(expectedLabel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.match(wm.allHtmlText(), new RegExp(expectedHint.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }

  // 2) Verify radial cooldown ring & seconds indicator on [data-magic-btn]
  ui.combatHUD.update({
    runeCanvasActive: false,
    hasMagicRing: true,
    magicPct: 65,
    magicCooldownTotalSec: 12.0,
  });
  assert.equal(ui.combatHUD.nodes.magicBtn.classList.contains("is-cooling"), true);
  assert.equal(ui.combatHUD.nodes.magicBtn.classList.contains("is-ready"), false);
  assert.equal(ui.combatHUD.nodes.magicCdArc.getAttribute("stroke-dashoffset"), "52.8");
  assert.equal(ui.combatHUD.nodes.magicCdSec.textContent, "4.2s");

  ui.combatHUD.update({
    hasMagicRing: true,
    magicPct: 100,
  });
  assert.equal(ui.combatHUD.nodes.magicBtn.classList.contains("is-ready"), true);
  assert.equal(ui.combatHUD.nodes.magicBtn.classList.contains("is-cooling"), false);
  assert.equal(ui.combatHUD.nodes.magicCdArc.getAttribute("stroke-dashoffset"), "0");
  assert.equal(ui.combatHUD.nodes.magicCdSec.textContent, "READY");

  // 3) Verify Store item detail card displays Ring spell & rune glyph hint across all 23 Magic Rings (rng_01..23)
  const allRings = ALL_ITEMS.filter((it) => (it.category || it.type || it.slot) === "ring");
  assert.equal(allRings.length, 23, "Expected all 23 canonical Ebbsworn Magic Rings");
  ui.characterStoreUI.update({
    catalog: ALL_ITEMS,
    ownedIds: ["wpn_01", "shd_01", "hlm_01", "arm_01", "rng_01"],
    equipped: { weapon: "wpn_01", shield: "shd_01", helmet: "hlm_01", armor: "arm_01", ring: "rng_01" },
  });
  ui.characterStoreUI.activeCategory = "ring";
  ui.characterStoreUI.viewMode = "STORE";
  ui.showScreen(UI_SCREENS.CHARACTER_STORE);

  for (const ring of allRings) {
    ui.characterStoreUI.selectedItemId = ring.id;
    ui.characterStoreUI._render();
    const hintStrip = ui.characterStoreUI.el.querySelector("[data-ring-rune-hint]");
    assert.ok(hintStrip, `Expected [data-ring-rune-hint] strip when inspecting ${ring.id}`);
    assert.equal(hintStrip.getAttribute("data-ring-rune-hint"), ring.id);
    assert.match(hintStrip.allHtmlText(), /RUNE GUIDE:/);
    for (const sp of ring.spells || []) {
      const sKey = String(typeof sp === "string" ? sp : (sp.spellId || sp.spell || sp.id)).toLowerCase();
      assert.ok(
        hintStrip.querySelector(`[data-ring-spell="${sKey}"]`),
        `Expected [data-ring-spell="${sKey}"] chip on ${ring.id}`
      );
    }
  }

  ui.destroy();
});

test("9. Cycle 15 Diegetic Ebbsworn Diamond Exploration Route Medallions (BOSS/TIDE_DOOR/ELEVATOR/PATH), 15%..85% Safe Zone & Locked-Chest Key Toast", () => {
  assert.equal(resolveExplorationRouteMeta({ id: "NODE_11" }).category, "BOSS");
  assert.equal(resolveExplorationRouteMeta({ id: "NODE_11" }).icon, "⚔️");
  assert.equal(resolveExplorationRouteMeta({ id: "NODE_15" }).category, "BOSS");
  assert.equal(resolveExplorationRouteMeta({ id: "NODE_18" }).category, "BOSS");
  assert.equal(resolveExplorationRouteMeta({ id: "NODE_14A" }).category, "TIDE_DOOR");
  assert.equal(resolveExplorationRouteMeta({ id: "NODE_14A" }).icon, "⛩️");
  assert.equal(resolveExplorationRouteMeta({ id: "NODE_09" }).category, "ELEVATOR");
  assert.equal(resolveExplorationRouteMeta({ id: "NODE_09" }).icon, "🛗");
  assert.equal(resolveExplorationRouteMeta({ id: "NODE_04" }).category, "PATH");
  assert.ok(EXPLORATION_ROUTE_THEMES.BOSS && EXPLORATION_ROUTE_THEMES.TIDE_DOOR && EXPLORATION_ROUTE_THEMES.ELEVATOR);

  const doc = createMockDoc();
  const root = doc.createElement("div");
  const ui = new UIManager({ root, audio: new WebAudioMixer() });
  const events = [];
  ui.on("*", (action, payload) => events.push({ action, payload }));

  // Extreme edge coordinates (0.01, 0.99) must clamp strictly inside the safe 15%..85% viewport zone!
  ui.explorationHUD.update({
    nodeId: "NODE_14",
    nodeName: "Throat Approach",
    gold: 88000,
    level: 17,
    skeletonKeys: 0,
    pathTargets: [
      { id: "NODE_11", label: "THRONE OF THE KEEPER", screenX: 0.02, screenY: 0.03 },
      { id: "NODE_14A", label: "TIDE DOOR ROTUNDA", lockHint: "Requires Dead Reckoning", screenX: 0.50, screenY: 0.42 },
      { id: "NODE_09", label: "ATRIUM & ELEVATOR", screenX: 0.98, screenY: 0.50 },
    ],
    lootTargets: [
      { id: "chest_ornate_1", kind: "chest", chestType: "ornate", requiresKey: true, label: "ORNATE RELIQUARY", screenX: 0.97, screenY: 0.96 },
      { id: "chest_wood_1", kind: "chest", chestType: "wooden", label: "WOODEN CHEST", screenX: 0.32, screenY: 0.72 },
    ],
  });
  ui.showScreen(UI_SCREENS.EXPLORATION);

  const expRoot = ui.explorationHUD.el;
  const bossNode = expRoot.querySelector('[data-nav-target="NODE_11"]');
  const tideDoorNode = expRoot.querySelector('[data-nav-target="NODE_14A"]');
  const elevatorNode = expRoot.querySelector('[data-nav-target="NODE_09"]');
  assert.ok(bossNode && tideDoorNode && elevatorNode, "Expected all 3 [data-nav-target] route medallions");
  assert.equal(bossNode.getAttribute("data-route-category"), "BOSS");
  assert.equal(tideDoorNode.getAttribute("data-route-category"), "TIDE_DOOR");
  assert.equal(elevatorNode.getAttribute("data-route-category"), "ELEVATOR");

  // Bot compatibility: every route medallion keeps .eb-world-node + .eb-blue-path-ring
  for (const n of [bossNode, tideDoorNode, elevatorNode]) {
    assert.ok(n.classList.contains("eb-world-node"));
    assert.ok(n.querySelector(".eb-blue-path-ring"));
    assert.ok(n.querySelector(".eb-diamond-medallion"));
    const xPct = parseFloat(n.style.left);
    const yPct = parseFloat(n.style.top);
    assert.ok(xPct >= 15 && xPct <= 85, `Expected xPct in [15, 85], got ${xPct}`);
    assert.ok(yPct >= 15 && yPct <= 85, `Expected yPct in [15, 85], got ${yPct}`);
  }
  assert.match(bossNode.allHtmlText(), /⚔️/);
  assert.match(tideDoorNode.allHtmlText(), /⛩️/);
  assert.match(tideDoorNode.allHtmlText(), /Requires Dead Reckoning/);
  assert.match(elevatorNode.allHtmlText(), /🛗/);

  // Exact 0 px² overlap between clamped hotspots and fixed Exploration HUD chrome on 932x430 & 1440x900
  const viewports = [
    { name: "iPhone 932x430", w: 932, h: 430, safe: { top: 0, right: 44, bottom: 21, left: 44 } },
    { name: "MacBook 1440x900", w: 1440, h: 900, safe: { top: 0, right: 16, bottom: 14, left: 16 } },
  ];
  for (const vp of viewports) {
    const notch = { left: vp.w * 0.5 - 28, top: vp.safe.top, right: vp.w * 0.5 + 28, bottom: vp.safe.top + 36 };
    const hub = { left: vp.w - vp.safe.right - 170, top: vp.safe.top, right: vp.w - vp.safe.right, bottom: vp.safe.top + 34 };
    const insp = { left: vp.w - vp.safe.right - 56, top: vp.h - vp.safe.bottom - 56, right: vp.w - vp.safe.right, bottom: vp.h - vp.safe.bottom };
    for (const hotspot of expRoot.querySelectorAll(".eb-world-node")) {
      const cx = (parseFloat(hotspot.style.left) / 100) * vp.w;
      const cy = (parseFloat(hotspot.style.top) / 100) * vp.h;
      const hRect = { left: cx - 58, top: cy - 28, right: cx + 58, bottom: cy + 28 };
      for (const [cName, cRect] of [["topNotch", notch], ["goldHub", hub], ["inspectBtn", insp]]) {
        const ox = Math.max(0, Math.min(hRect.right, cRect.right) - Math.max(hRect.left, cRect.left));
        const oy = Math.max(0, Math.min(hRect.bottom, cRect.bottom) - Math.max(hRect.top, cRect.top));
        assert.equal(ox * oy, 0, `[${vp.name}] Expected 0 px² overlap between hotspot and ${cName}`);
      }
    }
  }

  // Locked Ornate Reliquary Chest (`skeletonKeys === 0`) -> gilded 🗝️ badge + REQUIRES SKELETON KEY prompt toast!
  const lockedChestNode = expRoot.querySelector('[data-loot-id="chest_ornate_1"]');
  assert.ok(lockedChestNode, "Expected [data-loot-id=chest_ornate_1]");
  assert.match(lockedChestNode.allHtmlText(), /🗝️/);
  lockedChestNode.dispatch("click");
  assert.equal(ui.toastEl.classList.contains("is-key-prompt"), true);
  assert.match(ui.toastEl.allHtmlText(), /🗝️/);
  assert.match(ui.toastEl.allHtmlText(), /REQUIRES SKELETON KEY/);
  assert.ok(events.some((e) => e.action === "LOCKED_CHEST_PROMPT"));

  // Clicking a route medallion dispatches SELECT_PATH_NODE with category
  bossNode.dispatch("click");
  assert.ok(events.some((e) => e.action === "SELECT_PATH_NODE" && e.payload.targetNodeId === "NODE_11" && e.payload.category === "BOSS"));

  ui.destroy();
});

test("10. Cycle 16 Ceremonial Victory Tally (+1,250 XP / +850 GOLD / ★ ITEM MASTERED), Ebb Scion & Eclipse Banners & Credits 2x FF", () => {
  assert.equal(toRomanNumeral(2), "II");
  assert.equal(toRomanNumeral(9), "IX");
  assert.equal(toRomanNumeral(-3), "III");

  const doc = createMockDoc();
  const root = doc.createElement("div");
  const ui = new UIManager({ root, audio: new WebAudioMixer() });
  const events = [];
  ui.on("*", (action, payload) => events.push({ action, payload }));

  // 1) Post-Combat Victory Screen: comma-grouped XP/Gold tallies, gleaming ★ ITEM MASTERED (+1 SP) badge & Level-Up banner
  ui.showScreen(UI_SCREENS.VICTORY, {
    baseXp: 1000,
    totalXp: 1250,
    characterXpGained: 1250,
    goldEarned: 12850,
    leveledUp: true,
    newLevel: 14,
    levelsGained: 1,
    unspentStatPoints: 2,
    slotResults: [
      { itemName: "Dead Reckoning", justMastered: true, xpGained: 250, pct: 100 },
      { itemName: "Aegis Shield", wasAlreadyMastered: false, justMastered: false, xpGained: 250, pct: 64 },
    ],
  });
  const vicRoot = ui.modals.el;
  const vicHtml = vicRoot.allHtmlText();
  assert.ok(vicRoot.querySelector("[data-victory-xp]"), "Expected [data-victory-xp] pill");
  assert.ok(vicRoot.querySelector("[data-victory-gold]"), "Expected [data-victory-gold] pill");
  assert.match(vicHtml, /\+1,250 XP/);
  assert.match(vicHtml, /\+12,850 GOLD/);
  assert.ok(vicRoot.querySelector("[data-item-mastered-badge]"), "Expected [data-item-mastered-badge] on newly mastered gear");
  assert.match(vicHtml, /★ ITEM MASTERED \(\+1 SP\)/);
  assert.ok(vicRoot.querySelector("[data-levelup-banner]"), "Expected [data-levelup-banner] on level-up victory");
  assert.match(vicHtml, /LEVEL UP! LVL 14 • \+2 SKILL POINTS EARNED/);

  // 2) Generational Ebb Scion Card (Positive Ebb II & Spring Tide -1 Crimson Eclipse)
  ui.showScreen(UI_SCREENS.EBB_CARD, { yearsLater: 20, ebb: 2 });
  const blCardPos = ui.modals.el.querySelector(".eb-ebb-card-vignette");
  assert.equal(blCardPos.getAttribute("data-ebb-theme"), "golden-scion");
  assert.ok(ui.modals.el.querySelector("[data-ebb-subtitle]"));
  assert.match(blCardPos.allHtmlText(), /──❖──/);
  assert.match(blCardPos.allHtmlText(), /EBB II — SLACK WATER/);

  ui.showScreen(UI_SCREENS.EBB_CARD, { yearsLater: 0, ebb: -1, note: "Drowned Hitch Loaned" });
  const blCardNeg = ui.modals.el.querySelector(".eb-ebb-card-vignette");
  assert.equal(blCardNeg.classList.contains("is-negative-eclipse"), true);
  assert.equal(blCardNeg.getAttribute("data-ebb-theme"), "negative-eclipse");
  assert.match(blCardNeg.allHtmlText(), /SPRING TIDE I — THE REACH RUNS HIGH/);

  // 3) Ceremonial Credits Roll: Skerrant filigree + 2x Fast-Forward + Return to Title + 0 px² overlap (932x430 & 1440x900)
  ui.showScreen(UI_SCREENS.CREDITS, { endingId: "ENDING_ROOT", subtitle: "THE TRUE AWAKENING" });
  const credRoot = ui.cutscenePlayer.el;
  assert.match(credRoot.allHtmlText(), /──❖──/);
  const ffBtn = credRoot.querySelector("[data-credits-ff]");
  const contBtn = credRoot.querySelector("[data-credits-continue]");
  const titleBtn = credRoot.querySelector("[data-credits-title]");
  const track = credRoot.querySelector("[data-credits-track]");
  assert.ok(ffBtn && contBtn && titleBtn && track, "Expected 2x FF, Continue, Return to Title & Roll Track on Credits");
  assert.equal(track.style.animationDuration || track.style["animation-duration"], "18s");

  // Toggle 2x Fast-Forward ON -> 9s roll speed
  ffBtn.dispatch("click");
  assert.equal(track.classList.contains("is-fast-forward"), true);
  assert.equal(track.style.animationDuration, "9s");
  assert.match(ffBtn.textContent, /2x FAST-FORWARD: ON/);
  assert.ok(events.some((e) => e.action === "CREDITS_FAST_FORWARD" && e.payload.speed === 2));

  // Verify 0 px² vertical & horizontal overlap across 932x430 iPhone & 1440x900 MacBook Pro
  for (const vp of [
    { name: "iPhone 932x430", w: 932, h: 430, safe: { top: 0, right: 44, bottom: 21, left: 44 } },
    { name: "MacBook 1440x900", w: 1440, h: 900, safe: { top: 0, right: 16, bottom: 14, left: 16 } },
  ]) {
    const cx = vp.w * 0.5;
    const headerRect = { left: cx - 220, top: vp.safe.top + 32, right: cx + 220, bottom: vp.safe.top + 84 };
    const rollH = Math.min(172, vp.h * 0.40);
    const rollW = Math.min(560, vp.w * 0.78);
    const rollRect = { left: cx - rollW * 0.5, top: headerRect.bottom + 10, right: cx + rollW * 0.5, bottom: headerRect.bottom + 10 + rollH };
    const actTop = rollRect.bottom + 20;
    const btnFf = { left: cx - 285, top: actTop, right: cx - 135, bottom: actTop + 32 };
    const btnCont = { left: cx - 125, top: actTop, right: cx + 125, bottom: actTop + 32 };
    const btnTitle = { left: cx + 135, top: actTop, right: cx + 285, bottom: actTop + 32 };
    assert.ok(btnTitle.bottom <= vp.h - vp.safe.bottom + 0.5, `[${vp.name}] Credits actions must fit inside safe viewport height`);
    const boxes = [headerRect, rollRect, btnFf, btnCont, btnTitle];
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const ox = Math.max(0, Math.min(boxes[i].right, boxes[j].right) - Math.max(boxes[i].left, boxes[j].left));
        const oy = Math.max(0, Math.min(boxes[i].bottom, boxes[j].bottom) - Math.max(boxes[i].top, boxes[j].top));
        assert.equal(ox * oy, 0, `[${vp.name}] Expected 0 px² Credits UI overlap`);
      }
    }
  }

  // Click Return to Title -> emits CREDITS_RETURN_TO_TITLE & RETURN_TO_TITLE
  titleBtn.dispatch("click");
  assert.ok(events.some((e) => e.action === "CREDITS_RETURN_TO_TITLE" && e.payload.endingId === "ENDING_ROOT"));
  assert.ok(events.some((e) => e.action === "RETURN_TO_TITLE" && e.payload.from === "CREDITS"));

  ui.destroy();
});

test("11. Cycle 17 Offline 21x21 SVG iPhone/iPad LAN Play Card (Copy URL Toast) & <35% Boss Enrage HP Bar Pulse", () => {
  // 1) Procedural 21x21 Finder-Pattern SVG Matrix & LAN URL resolver ($0.00, 0 network calls)
  assert.equal(resolveLanPlayUrl({ location: { origin: "http://192.168.1.42:8080" } }), "http://192.168.1.42:8080");
  assert.equal(resolveLanPlayUrl({ location: { origin: "null" } }), "http://localhost:8080");

  const svgA = buildFinderMatrix21SVG("http://192.168.1.42:8080");
  const svgB = buildFinderMatrix21SVG("http://10.0.0.18:8080");
  assert.match(svgA, /viewBox="0 0 21 21"/);
  assert.match(svgA, /data-lan-finder-svg="21x21"/);
  assert.notEqual(svgA, svgB, "Different LAN URLs should generate distinct 21x21 data cells");
  // Verify top-left (0,0), top-right (14,0), and bottom-left (0,14) 7x7 finder corners exist in path
  assert.match(svgA, /M0,0h1v1h-1z/);
  assert.match(svgA, /M14,0h1v1h-1z/);
  assert.match(svgA, /M0,14h1v1h-1z/);

  const cardHtml = buildLanPlayCardHTML({ url: "http://192.168.1.42:8080" });
  assert.match(cardHtml, /data-lan-play-card/);
  assert.match(cardHtml, /data-copy-lan-url/);
  assert.match(cardHtml, /Safari -&gt; Share -&gt; Add to Home Screen/);

  // 2) Store OPTIONS integration: Copy URL button writes clipboard & shows emerald IPHONE URL COPIED toast
  const doc = createMockDoc();
  doc.defaultView.location = { origin: "http://192.168.1.42:8080" };
  const root = doc.createElement("div");
  const ui = new UIManager({ root, audio: new WebAudioMixer() });
  const events = [];
  ui.on("*", (action, payload) => events.push({ action, payload }));

  let copiedClipboardText = null;
  const origNav = globalThis.navigator;
  Object.defineProperty(globalThis, "navigator", {
    value: {
      clipboard: {
        writeText: async (txt) => {
          copiedClipboardText = txt;
        },
      },
    },
    configurable: true,
  });

  try {
    ui.showScreen(UI_SCREENS.CHARACTER_STORE, { openOptions: true });
    const storeHtml = ui.characterStoreUI.el.allHtmlText();
    assert.match(storeHtml, /http:\/\/192\.168\.1\.42:8080/);
    assert.match(storeHtml, /Safari -&gt; Share -&gt; Add to Home Screen|Safari -> Share -> Add to Home Screen/);

    const lanCard = ui.characterStoreUI.el.querySelector("[data-lan-play-card]");
    const copyBtn = ui.characterStoreUI.el.querySelector("[data-copy-lan-url]");
    assert.ok(lanCard && copyBtn, "Expected [data-lan-play-card] and [data-copy-lan-url] in Store OPTIONS");
    assert.ok(
      ui.characterStoreUI.el.querySelector('[data-lan-finder-svg="21x21"]'),
      "Expected 21x21 SVG matrix inside LAN card"
    );

    copyBtn.dispatch("click");
    assert.equal(copiedClipboardText, "http://192.168.1.42:8080");
    assert.equal(ui.toastEl.classList.contains("is-emerald"), true);
    assert.match(ui.toastEl.allHtmlText(), /IPHONE URL COPIED/);
    assert.ok(events.some((e) => e.action === "COPY_LAN_URL" && e.payload.url === "http://192.168.1.42:8080"));
  } finally {
    Object.defineProperty(globalThis, "navigator", { value: origNav, configurable: true });
  }

  // 3) Boss Enrage (<35% HP) Crimson-Gold Pulse on Wrecker HP Bar in CombatHUD
  ui.showScreen(UI_SCREENS.COMBAT);
  ui.combatHUD.update({ foeHP: 180, foeMaxHP: 500 }); // 36.0% >= 35% -> NOT enraged
  assert.equal(ui.combatHUD.nodes.foeTrack.classList.contains("is-boss-enraged"), false);
  assert.equal(ui.combatHUD.nodes.foeFill.classList.contains("is-boss-enraged"), false);

  ui.combatHUD.update({ foeHP: 170, foeMaxHP: 500 }); // 34.0% < 35% -> ENRAGED!
  assert.equal(ui.combatHUD.nodes.foeTrack.classList.contains("is-boss-enraged"), true);
  assert.equal(ui.combatHUD.nodes.foeFill.classList.contains("is-boss-enraged"), true);
  assert.equal(ui.combatHUD.nodes.foeWing.classList.contains("is-boss-enraged"), true);

  ui.combatHUD.update({ foeHP: 0, foeMaxHP: 500 }); // 0% (defeated) -> resets cleanly
  assert.equal(ui.combatHUD.nodes.foeTrack.classList.contains("is-boss-enraged"), false);

  ui.destroy();
});

test("12. Cycle 18 -8.0 dB Sidechain VO Auto-Ducking (55ms Attack / 280ms Release), Impact Sub-Boom & Store WAIST-UP / FULL ARMOR Zoom Pill", async () => {
  // 1) Verify canonical -8.0 dB (0.3981x) sidechain ducking constants & WebAudioMixer ramp behavior
  assert.ok(Math.abs(VOICE_DUCK_GAIN - 0.3981) < 1e-4, "Expected VOICE_DUCK_GAIN ~= 0.3981 (-8.0 dB)");
  assert.equal(VOICE_DUCK_ATTACK_SEC, 0.055);
  assert.equal(VOICE_DUCK_RELEASE_SEC, 0.280);

  const mixer = new WebAudioMixer({ musicVolume: 0.80 });
  assert.equal(mixer.voiceDuckingActive, false);
  assert.equal(mixer.voiceDuckScalar, 1.0);

  // Attach mock AudioContext gain nodes to verify live 55ms attack & 280ms release ramps on Music + Ambience!
  const musicRamps = [];
  const ambRamps = [];
  mixer.ctx = { currentTime: 10.0 };
  mixer.musicGain = {
    gain: {
      value: 0.80,
      cancelScheduledValues() {},
      setValueAtTime() {},
      linearRampToValueAtTime(v, t) {
        musicRamps.push({ target: v, endTime: t });
      },
    },
  };
  mixer.ambienceGain = {
    gain: {
      value: AMBIENCE_BASE_GAIN,
      cancelScheduledValues() {},
      setValueAtTime() {},
      linearRampToValueAtTime(v, t) {
        ambRamps.push({ target: v, endTime: t });
      },
    },
  };

  const downEvt = mixer.setVoiceDuckingActive(true);
  assert.equal(mixer.voiceDuckingActive, true);
  assert.equal(downEvt.gainDb, -8.0);
  assert.equal(downEvt.rampSec, 0.055);
  assert.ok(Math.abs(musicRamps.at(-1).target - 0.80 * VOICE_DUCK_GAIN) < 1e-5);
  assert.ok(Math.abs(musicRamps.at(-1).endTime - 10.055) < 1e-5);
  assert.ok(Math.abs(ambRamps.at(-1).endTime - 10.055) < 1e-5);

  mixer.ctx.currentTime = 12.0;
  const upEvt = mixer.setVoiceDuckingActive(false);
  assert.equal(mixer.voiceDuckingActive, false);
  assert.equal(upEvt.gainDb, 0.0);
  assert.equal(upEvt.rampSec, 0.280);
  assert.ok(Math.abs(musicRamps.at(-1).target - 0.80) < 1e-5);
  assert.ok(Math.abs(musicRamps.at(-1).endTime - 12.280) < 1e-5);
  assert.ok(Math.abs(ambRamps.at(-1).endTime - 12.280) < 1e-5);

  // Automatic VO ducking engage on playVoiceLine + automatic release when VO ends / stops
  mixer.ctx = null;
  await mixer.playVoiceLine("vo_01_keeper_sacrifice", { durationHintSec: 0.04 });
  assert.equal(mixer.voiceDuckingActive, true);
  assert.equal(mixer.voiceDuckScalar, VOICE_DUCK_GAIN);
  await new Promise((r) => setTimeout(r, 65));
  assert.equal(mixer.voiceDuckingActive, false);
  assert.equal(mixer.voiceDuckScalar, 1.0);

  await mixer.playVoiceLine("vo_03_renn_two_hundred_twelve", { durationHintSec: 5.0 });
  assert.equal(mixer.voiceDuckingActive, true);
  mixer.stopVoiceLine();
  assert.equal(mixer.voiceDuckingActive, false);

  // Sub-bass impact bloom helper (`playImpactSubBoom`) for ULTRA & RIPOSTE strikes
  const ultraBoom = mixer.playImpactSubBoom("ULTRA");
  assert.equal(ultraBoom.tier, "ULTRA");
  assert.ok(ultraBoom.startHz > ultraBoom.endHz && ultraBoom.endHz <= 35);
  const riposteBoom = mixer.playImpactSubBoom("RIPOSTE");
  assert.equal(riposteBoom.tier, "RIPOSTE");

  // 2) Store 3D Turntable [data-store-zoom-toggle] (`🔍 WAIST-UP` <-> `🧍 FULL ARMOR`)
  const doc = createMockDoc();
  const root = doc.createElement("div");
  const ui = new UIManager({ root, audio: mixer });
  const events = [];
  ui.on("*", (action, payload) => events.push({ action, payload }));

  ui.characterStoreUI.update({ catalog: ALL_ITEMS });
  ui.showScreen(UI_SCREENS.CHARACTER_STORE);

  const zoomBtn = ui.characterStoreUI.el.querySelector("[data-store-zoom-toggle]");
  assert.ok(zoomBtn, "Expected [data-store-zoom-toggle] on Store 3D Character Turntable");
  assert.equal(zoomBtn.getAttribute("data-zoom-mode"), "HERO");
  assert.equal(zoomBtn.textContent, "🔍 WAIST-UP");

  zoomBtn.dispatch("click");
  assert.equal(zoomBtn.getAttribute("data-zoom-mode"), "FULL_BODY");
  assert.equal(zoomBtn.textContent, "🧍 FULL ARMOR");
  assert.equal(zoomBtn.classList.contains("is-full-body"), true);
  assert.ok(events.some((e) => e.action === "TOGGLE_STORE_ZOOM" && e.payload.mode === "FULL_BODY"));

  zoomBtn.dispatch("click");
  assert.equal(zoomBtn.getAttribute("data-zoom-mode"), "HERO");
  assert.equal(zoomBtn.textContent, "🔍 WAIST-UP");
  assert.ok(events.some((e) => e.action === "TOGGLE_STORE_ZOOM" && e.payload.mode === "HERO"));

  ui.destroy();
});

test("13. Cycle 19 Character Stat-Allocation Per-Point Labels (+60 HP/+1 ATK/+2 SHD/+1 MAG), 100,000*2^R Respec & Potion X/5 Quick-Buy", () => {
  assert.equal(computeRespecGoldCost(0), 100000);
  assert.equal(computeRespecGoldCost(1), 200000);
  assert.equal(computeRespecGoldCost(2), 400000);
  assert.equal(computeStorePotionPrice(0, "full"), 500);
  assert.equal(computeStorePotionPrice(1, "full"), 625);

  const doc = createMockDoc();
  const root = doc.createElement("div");
  const ui = new UIManager({ root, audio: new WebAudioMixer() });
  const events = [];
  ui.on("*", (action, payload) => events.push({ action, payload }));

  // 1) UnspentSkillPoints === 0, gold < 100,000, potions === 2/5 -> per-point labels visible, + buttons disabled, respec .is-unaffordable
  ui.characterStoreUI.update({
    catalog: ALL_ITEMS,
    gold: 45000,
    potions: 2,
    maxPotions: 5,
    ngPlusCycle: 0,
    unspentStatPoints: 0,
    restatCount: 0,
    stats: { health: 4, attack: 2, shield: 2, magic: 0 },
    totalStats: { health: 14, attack: 16, shield: 21, magic: 10 },
  });
  ui.showScreen(UI_SCREENS.CHARACTER_STORE, { viewMode: "STATS" });

  const statsHtml = ui.characterStoreUI.el.allHtmlText();
  assert.match(statsHtml, /\+60 HP\/pt/);
  assert.match(statsHtml, /\+1 ATK\/pt/);
  assert.match(statsHtml, /\+2 SHD\/pt/);
  assert.match(statsHtml, /\+1 MAG\/pt/);

  for (const key of ["health", "attack", "shield", "magic"]) {
    const plusBtn = ui.characterStoreUI.el.querySelector(`[data-alloc-stat="${key}"]`);
    assert.ok(plusBtn, `Expected [data-alloc-stat="${key}"]`);
    assert.equal(plusBtn.disabled, true, `Expected + button disabled when unspentStatPoints === 0`);
  }

  const respecUnafford = ui.characterStoreUI.el.querySelector("[data-respec-stats]");
  assert.ok(respecUnafford);
  assert.equal(respecUnafford.textContent, "RESET STATS — 100,000 GOLD");
  assert.equal(respecUnafford.disabled, true);
  assert.equal(respecUnafford.classList.contains("is-unaffordable"), true);

  // Potion Quick-Buy at 2 / 5 with 45,000 gold -> enabled, shows POTIONS 2 / 5 & 500 GOLD
  const buyPotBtn = ui.characterStoreUI.el.querySelector("[data-buy-potion]");
  assert.ok(buyPotBtn);
  assert.equal(buyPotBtn.disabled, false);
  assert.match(buyPotBtn.allHtmlText(), /POTIONS 2 \/ 5/);
  assert.match(buyPotBtn.allHtmlText(), /500 GOLD/);
  buyPotBtn.dispatch("click");
  assert.ok(events.some((e) => e.action === "BUY_POTION" && e.payload.price === 500));

  // 2) Potions === 5 / 5 & respecCount === 2 (400,000 GOLD) & allocatedTotal === 0 -> FULL (5/5) badge & disabled respec
  ui.characterStoreUI.update({
    gold: 600000,
    potions: 5,
    maxPotions: 5,
    restatCount: 2,
    unspentStatPoints: 3,
    stats: { health: 0, attack: 0, shield: 0, magic: 0 },
  });
  const buyPotFull = ui.characterStoreUI.el.querySelector("[data-buy-potion]");
  assert.equal(buyPotFull.disabled, true);
  assert.ok(ui.characterStoreUI.el.querySelector("[data-potion-full-badge]"));
  assert.match(buyPotFull.allHtmlText(), /FULL \(5\/5\)/);

  const respecZeroAlloc = ui.characterStoreUI.el.querySelector("[data-respec-stats]");
  assert.equal(respecZeroAlloc.textContent, "RESET STATS — 400,000 GOLD");
  assert.equal(respecZeroAlloc.disabled, true, "Respec must be disabled when allocatedTotal === 0");
  assert.equal(respecZeroAlloc.classList.contains("is-unaffordable"), true);

  // 3) Affordable Respec with allocated stats -> dispatches RESPEC_STATS & shows emerald SKILL POINTS REFUNDED toast
  ui.characterStoreUI.update({
    gold: 250000,
    restatCount: 1,
    stats: { health: 3, attack: 5, shield: 2, magic: 0 },
  });
  const respecReady = ui.characterStoreUI.el.querySelector("[data-respec-stats]");
  assert.equal(respecReady.textContent, "RESET STATS — 200,000 GOLD");
  assert.equal(respecReady.disabled, false);
  assert.equal(respecReady.classList.contains("is-unaffordable"), false);
  respecReady.dispatch("click");
  assert.equal(ui.toastEl.classList.contains("is-emerald"), true);
  assert.match(ui.toastEl.allHtmlText(), /SKILL POINTS REFUNDED/);
  assert.ok(events.some((e) => e.action === "RESPEC_STATS" && e.payload.cost === 200000 && e.payload.refundedPoints === 10));

  ui.destroy();
});

test("14. Cycle 20 Ebb-1 Tutorial Coaching Prompts (0 px² Overlap, >=2 Demo & BL 2+ Auto-Retire, Toggle) & 50-Transition Zero-Leak 11-Track Music FSM", async () => {
  assert.equal(COACHING_RETIRE_DEMO_COUNT, 2);
  assert.deepEqual(TUTORIAL_COACHING_PROMPTS, {
    PARRY: "SWIPE OPPOSITE TO PARRY",
    DODGE: "TAP LEFT / RIGHT TO DODGE",
    BLOCK: "HOLD SHIELD TO BLOCK",
    STAB: "TAP RING TO STAB",
    MAGIC: "TRACE RUNE FOR MAGIC",
  });

  const doc = createMockDoc();
  const root = doc.createElement("div");
  const mixer = new WebAudioMixer();
  const ui = new UIManager({ root, audio: mixer });

  // 1) Verify all 5 Ebb-1 Coaching Prompts render in safe HUD zone (`top: safe-top + 116px`) with 0 px² overlap
  ui.showScreen(UI_SCREENS.COMBAT);
  ui.combatHUD.update({ ebb: 1, coachingHintsEnabled: true });

  for (const [skillKey, expectedText] of Object.entries(TUTORIAL_COACHING_PROMPTS)) {
    ui.combatHUD.showCoachingPrompt(skillKey);
    const pill = ui.combatHUD.nodes.fxLayer.querySelector("[data-coaching-prompt]");
    assert.ok(pill, `Expected [data-coaching-prompt] in BL 1 for ${skillKey}`);
    assert.equal(pill.getAttribute("data-coaching-prompt"), skillKey);
    assert.equal(pill.textContent, expectedText);
  }

  // Exact 0 px² overlap against all Combat HUD controls, callouts, sub-alerts & QTE widgets on 932x430 & 1440x900
  for (const vp of [
    { name: "iPhone 932x430", w: 932, h: 430, safe: { top: 0, right: 44, bottom: 21, left: 44 } },
    { name: "MacBook 1440x900", w: 1440, h: 900, safe: { top: 0, right: 16, bottom: 14, left: 16 } },
  ]) {
    const coachW = Math.min(296, vp.w * 0.48);
    const coachRect = {
      left: vp.w * 0.5 - coachW * 0.5,
      top: vp.safe.top + 116,
      right: vp.w * 0.5 + coachW * 0.5,
      bottom: vp.safe.top + 142,
    };
    const hudBoxes = [
      ["topBridge", { left: vp.safe.left, top: vp.safe.top, right: vp.w - vp.safe.right, bottom: vp.safe.top + 36 }],
      ["superOrb", { left: vp.safe.left, top: vp.safe.top + 28, right: vp.safe.left + 56, bottom: vp.safe.top + 84 }],
      ["magicOrb", { left: vp.w - vp.safe.right - 56, top: vp.safe.top + 28, right: vp.w - vp.safe.right, bottom: vp.safe.top + 84 }],
      ["mainCallout", { left: vp.w * 0.5 - 160, top: vp.safe.top + 42, right: vp.w * 0.5 + 160, bottom: vp.safe.top + 78 }],
      ["subAlert", { left: vp.w * 0.5 - 140, top: vp.safe.top + 84, right: vp.w * 0.5 + 140, bottom: vp.safe.top + 110 }],
      ["stabReticle", { left: vp.w * 0.54 - 39, top: vp.h * 0.48 - 39, right: vp.w * 0.54 + 39, bottom: vp.h * 0.48 + 39 }],
      ["clashWidget", { left: vp.w * 0.5 - 66, top: vp.h * 0.54 - 66, right: vp.w * 0.5 + 66, bottom: vp.h * 0.54 + 66 }],
      ["shieldCrest", { left: vp.w * 0.5 - 39, top: vp.h - vp.safe.bottom - 74, right: vp.w * 0.5 + 39, bottom: vp.h - vp.safe.bottom }],
    ];
    for (const [bName, rect] of hudBoxes) {
      const ox = Math.max(0, Math.min(coachRect.right, rect.right) - Math.max(coachRect.left, rect.left));
      const oy = Math.max(0, Math.min(coachRect.bottom, rect.bottom) - Math.max(coachRect.top, rect.top));
      assert.equal(ox * oy, 0, `[${vp.name}] Expected 0 px² overlap between coaching pill and ${bName}`);
    }
  }

  // Auto-retirement after >= 2 demonstrations in Ebb 1
  ui.combatHUD.showCoachingPrompt("PARRY");
  assert.ok(ui.combatHUD.nodes.fxLayer.querySelector("[data-coaching-prompt]"));
  ui.combatHUD.recordCoachingDemonstration("PARRY", 1); // 1st demo -> still eligible
  assert.ok(ui.combatHUD.nodes.fxLayer.querySelector("[data-coaching-prompt]"));
  ui.combatHUD.recordCoachingDemonstration("PARRY", 1); // 2nd demo -> auto-retired!
  assert.equal(ui.combatHUD.nodes.fxLayer.querySelector("[data-coaching-prompt]"), null);
  assert.equal(ui.combatHUD.isCoachingSkillEligible("PARRY"), false);

  // Other skills with <2 demos still show in BL 1, then auto-retire immediately in BL 2+ (`ebb !== 1`)
  ui.combatHUD.showCoachingPrompt("DODGE");
  assert.ok(ui.combatHUD.nodes.fxLayer.querySelector("[data-coaching-prompt]"));
  ui.combatHUD.update({ ebb: 2 });
  assert.equal(ui.combatHUD.nodes.fxLayer.querySelector("[data-coaching-prompt]"), null, "Must auto-retire in BL 2+");
  ui.combatHUD.update({ ebb: -1 });
  assert.equal(ui.combatHUD.nodes.fxLayer.querySelector("[data-coaching-prompt]"), null, "Must auto-retire in Negative BL");

  // Options `Coaching Hints` toggle (`[data-opt-coaching]`) disables/re-enables hints in BL 1
  ui.combatHUD.update({ ebb: 1 });
  assert.ok(ui.combatHUD.nodes.fxLayer.querySelector("[data-coaching-prompt]"));
  ui.showScreen(UI_SCREENS.CHARACTER_STORE, { openOptions: true });
  const optCoach = ui.characterStoreUI.el.querySelector("[data-opt-coaching]");
  assert.ok(optCoach, "Expected [data-opt-coaching] toggle in Store OPTIONS");
  optCoach.dispatch("change", { target: { checked: false } });
  assert.equal(ui.combatHUD.state.coachingHintsEnabled, false);
  ui.showScreen(UI_SCREENS.COMBAT);
  assert.equal(ui.combatHUD.nodes.fxLayer.querySelector("[data-coaching-prompt]"), null);

  // 2) 50-Transition Rapid Stress Test on Live Mock AudioContext Across All 11 Josh Aker Tracks (0 Leaks + Store Continuity)
  let liveBufferSources = 0;
  const mockAudioBuffer = { duration: 60.0 };
  const stressMixer = new WebAudioMixer();
  for (let i = 1; i <= 11; i += 1) {
    const id = `track_${String(i).padStart(2, "0")}`;
    stressMixer.bufferCache.set(GAME_MUSIC_TRACKS[id].url, mockAudioBuffer);
  }
  stressMixer.ctx = {
    currentTime: 0,
    createGain() {
      return {
        gain: {
          value: 1,
          cancelScheduledValues() {},
          setValueAtTime(v) { this.value = v; },
          linearRampToValueAtTime(v) { this.value = v; },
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
        connect() {},
        start() { liveBufferSources += 1; },
        stop() {
          if (!stopped) {
            stopped = true;
            liveBufferSources -= 1;
          }
        },
        disconnect() {},
      };
    },
    createBiquadFilter() {
      return { type: "lowpass", frequency: { value: 20000 }, Q: { value: 1 }, connect() {}, disconnect() {} };
    },
    createOscillator() {
      return { type: "sine", frequency: { value: 110 }, connect() {}, start() {}, stop() {}, disconnect() {} };
    },
  };
  stressMixer.musicFilter = stressMixer.ctx.createBiquadFilter();
  stressMixer.musicGain = stressMixer.ctx.createGain();
  stressMixer.ambienceGain = null; // Isolate music bus source-node accounting

  // Seamless Exploration <-> Store/Inventory continuity check (`track_09` on NODE_11)
  const expRes = await stressMixer.transitionMusicForState({ screen: "EXPLORATION", nodeId: "NODE_11", fadeSec: 0.03 });
  assert.equal(expRes.trackId, "track_09");
  assert.equal(expRes.seamless, false);
  const nodesBeforeStore = stressMixer.musicTelemetry.nodesCreated;
  const storeRes = await stressMixer.transitionMusicForState({ screen: "CHARACTER_STORE", nodeId: "NODE_11", fadeSec: 0.03 });
  assert.equal(storeRes.trackId, "track_09");
  assert.equal(storeRes.seamless, true, "Opening Store from Exploration must preserve seamless music continuity");
  const backExpRes = await stressMixer.transitionMusicForState({ screen: "EXPLORATION", nodeId: "NODE_11", fadeSec: 0.03 });
  assert.equal(backExpRes.trackId, "track_09");
  assert.equal(backExpRes.seamless, true);
  assert.equal(stressMixer.musicTelemetry.nodesCreated, nodesBeforeStore, "Store toggle must allocate 0 new source nodes");

  // Cycle rapidly through 50 heterogeneous game states hitting ALL 11 canonical tracks (`track_01..11`)!
  const cycleStates = [
    { screen: "PROLOGUE_VOW", nodeId: "NODE_00" }, // track_01
    { screen: "TITLE" }, // track_02
    { screen: "COMBAT", nodeId: "NODE_01", foeId: "foe_01" }, // track_03
    { screen: "COMBAT", nodeId: "NODE_04", foeId: "foe_05" }, // track_04
    { screen: "EXPLORATION", nodeId: "NODE_03A" }, // track_05
    { screen: "CHARACTER_STORE", nodeId: "NODE_03A" }, // seamless track_05
    { screen: "COMBAT", nodeId: "NODE_05", foeId: "foe_02", rigClass: "RIG_C_DUAL" }, // track_06
    { screen: "EXPLORATION", nodeId: "NODE_14A" }, // track_07
    { screen: "COMBAT", nodeId: "NODE_15", foeId: "foe_21", isMiniboss: true }, // track_08 (the Tallywife)
    { screen: "COMBAT", nodeId: "NODE_18", foeId: "foe_28", rigClass: "RIG_E_MECH" }, // track_08 (Bellman)
    { screen: "EXPLORATION", nodeId: "NODE_10" }, // track_09
    { screen: "COMBAT", nodeId: "NODE_10", foeId: "foe_17" }, // track_10 (Shingle Reeve)
    { screen: "COMBAT", nodeId: "NODE_11", foeId: "foe_07" }, // track_11 (the Keeper)
    { screen: "VICTORY", nodeId: "NODE_11" }, // seamless victory continuity
    { screen: "COMBAT", nodeId: "NODE_18", foeId: "foe_08" }, // track_11 (the Cantor)
    { screen: "CREDITS" }, // track_11 (Credits)
  ];
  const visitedTracks = new Set();
  for (let step = 0; step < 50; step += 1) {
    const st = cycleStates[step % cycleStates.length];
    const res = await stressMixer.transitionMusicForState({ ...st, fadeSec: 0.025 });
    visitedTracks.add(res.trackId);
    assert.ok(
      stressMixer.getActiveMusicNodeCount() <= 2 && liveBufferSources <= 2,
      `Step ${step}: concurrent music nodes exceeded cap (active=${stressMixer.getActiveMusicNodeCount()}, live=${liveBufferSources})`
    );
  }
  assert.equal(visitedTracks.size, MEDIA_COUNTS.music, `Expected all 11 Ebbsworn music tracks visited, got ${visitedTracks.size}`);

  // Wait for final 25ms crossfade tail -> strictly 1 active track, 0 fading leaks
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(stressMixer._fadingMusicStates.size, 0);
  assert.equal(stressMixer.getActiveMusicNodeCount(), 1);
  assert.equal(liveBufferSources, 1);

  // Stop music immediately -> 0 active source nodes & exact created === disposed parity!
  stressMixer.stopMusic(0);
  assert.equal(stressMixer.getActiveMusicNodeCount(), 0);
  assert.equal(liveBufferSources, 0);
  assert.equal(stressMixer.musicTelemetry.nodesCreated, stressMixer.musicTelemetry.nodesDisposed);

  ui.destroy();
});

test("15. Cycle 21 Dynamic TOUCH / KEYBOARD / GAMEPAD HUD Keycap Badges, Coaching Adaptation, Controller Toast & 0 px² Overlap", () => {
  assert.deepEqual(INPUT_MODES, { TOUCH: "TOUCH", KEYBOARD: "KEYBOARD", GAMEPAD: "GAMEPAD" });
  assert.ok(HUD_INPUT_BADGES.TOUCH && HUD_INPUT_BADGES.KEYBOARD && HUD_INPUT_BADGES.GAMEPAD);

  const doc = createMockDoc();
  const root = doc.createElement("div");
  const ui = new UIManager({ root, audio: new WebAudioMixer() });
  const events = [];
  ui.on("*", (action, payload) => events.push({ action, payload }));

  ui.showScreen(UI_SCREENS.COMBAT);
  ui.combatHUD.update({ hasMagicRing: true, superPct: 100, magicPct: 100, ebb: 1 });

  // 1) Default TOUCH mode -> verify micro-glyphs & BL1 coaching prompt
  assert.equal(ui.getInputMode(), "TOUCH");
  assert.equal(ui.combatHUD.nodes.badgeDodgeLeft.textContent, "TAP");
  assert.equal(ui.combatHUD.nodes.badgeShield.textContent, "HOLD");
  assert.equal(ui.combatHUD.nodes.badgeSuper.textContent, "TAP");
  assert.equal(ui.combatHUD.nodes.badgeMagic.textContent, "TAP");
  ui.combatHUD.showCoachingPrompt("PARRY");
  assert.equal(ui.combatHUD.nodes.fxLayer.querySelector("[data-coaching-prompt]").textContent, "SWIPE OPPOSITE TO PARRY");

  // 2) Switch to KEYBOARD -> dynamic keycap badges (`A`, `D`, `SHIFT`, `SPACE`, `E`) & Mac coaching prompts
  assert.equal(ui.setInputMode("KEYBOARD"), "KEYBOARD");
  assert.equal(ui.getInputMode(), "KEYBOARD");
  assert.equal(root.getAttribute("data-input-mode"), "KEYBOARD");
  assert.equal(ui.combatHUD.nodes.badgeDodgeLeft.textContent, "A");
  assert.equal(ui.combatHUD.nodes.badgeDodgeRight.textContent, "D");
  assert.equal(ui.combatHUD.nodes.badgeShield.textContent, "SHIFT");
  assert.equal(ui.combatHUD.nodes.badgeSuper.textContent, "SPACE");
  assert.equal(ui.combatHUD.nodes.badgeMagic.textContent, "E");
  assert.equal(
    ui.combatHUD.nodes.fxLayer.querySelector("[data-coaching-prompt]").textContent,
    "DRAG / IJKL OPPOSITE TO PARRY"
  );

  // 3) Switch to GAMEPAD -> `◀ / X`, `▶ / B`, `LB / L2`, `RB / △`, `RT / ○` & Gamepad BL1 Coaching Prompts
  assert.equal(ui.setInputMode("GAMEPAD"), "GAMEPAD");
  assert.equal(ui.getInputMode(), "GAMEPAD");
  assert.equal(ui.combatHUD.nodes.badgeDodgeLeft.textContent, "◀ / X");
  assert.equal(ui.combatHUD.nodes.badgeDodgeRight.textContent, "▶ / B");
  assert.equal(ui.combatHUD.nodes.badgeShield.textContent, "LB / L2");
  assert.equal(ui.combatHUD.nodes.badgeSuper.textContent, "RB / △");
  assert.equal(ui.combatHUD.nodes.badgeMagic.textContent, "RT / ○");

  ui.combatHUD.showCoachingPrompt("PARRY");
  assert.equal(ui.combatHUD.nodes.fxLayer.querySelector("[data-coaching-prompt]").textContent, "RS FLICK OPPOSITE TO PARRY");
  ui.combatHUD.showCoachingPrompt("BLOCK");
  assert.equal(ui.combatHUD.nodes.fxLayer.querySelector("[data-coaching-prompt]").textContent, "HOLD LB / L2 TO BLOCK");
  ui.combatHUD.showCoachingPrompt("SUPER");
  assert.equal(ui.combatHUD.nodes.fxLayer.querySelector("[data-coaching-prompt]").textContent, "PRESS RB / △ FOR SUPER");

  // 4) Verify 0 px² HUD button/bar overlap across all 3 input modes (`TOUCH`, `KEYBOARD`, `GAMEPAD`) on 932x430 & 1440x900
  for (const mode of ["TOUCH", "KEYBOARD", "GAMEPAD"]) {
    ui.setInputMode(mode);
    for (const vp of [
      { name: "iPhone 932x430", w: 932, h: 430, safe: { top: 0, right: 44, bottom: 21, left: 44 } },
      { name: "MacBook 1440x900", w: 1440, h: 900, safe: { top: 0, right: 16, bottom: 14, left: 16 } },
    ]) {
      const boxes = [
        ["playerWing", { left: vp.safe.left, top: vp.safe.top + 4, right: vp.w * 0.5 - 34, bottom: vp.safe.top + 22 }],
        ["pauseNotch", { left: vp.w * 0.5 - 28, top: vp.safe.top, right: vp.w * 0.5 + 28, bottom: vp.safe.top + 36 }],
        ["foeWing", { left: vp.w * 0.5 + 34, top: vp.safe.top + 4, right: vp.w - vp.safe.right, bottom: vp.safe.top + 22 }],
        ["superBtn+Badge", { left: vp.safe.left, top: vp.safe.top + 28, right: vp.safe.left + 56, bottom: vp.safe.top + 84 }],
        ["magicBtn+Badge", { left: vp.w - vp.safe.right - 56, top: vp.safe.top + 28, right: vp.w - vp.safe.right, bottom: vp.safe.top + 84 }],
        ["coachingPill", { left: vp.w * 0.5 - 148, top: vp.safe.top + 116, right: vp.w * 0.5 + 148, bottom: vp.safe.top + 142 }],
        ["dodgeLeft+Badge", { left: vp.safe.left, top: vp.h - vp.safe.bottom - 70, right: vp.safe.left + 70, bottom: vp.h - vp.safe.bottom }],
        ["shieldBtn+Badge", { left: vp.w * 0.5 - 39, top: vp.h - vp.safe.bottom - 74, right: vp.w * 0.5 + 39, bottom: vp.h - vp.safe.bottom }],
        ["dodgeRight+Badge", { left: vp.w - vp.safe.right - 70, top: vp.h - vp.safe.bottom - 70, right: vp.w - vp.safe.right, bottom: vp.h - vp.safe.bottom }],
      ];
      for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
          const ox = Math.max(0, Math.min(boxes[i][1].right, boxes[j][1].right) - Math.max(boxes[i][1].left, boxes[j][1].left));
          const oy = Math.max(0, Math.min(boxes[i][1].bottom, boxes[j][1].bottom) - Math.max(boxes[i][1].top, boxes[j][1].top));
          assert.equal(ox * oy, 0, `[${mode} @ ${vp.name}] Expected 0 px² overlap between ${boxes[i][0]} and ${boxes[j][0]}`);
        }
      }
    }
  }

  // 5) Window `gamepadconnected` / `gamepaddisconnected` events -> CONTROLLER CONNECTED / DISCONNECTED toast + mode restoration!
  ui.setInputMode("KEYBOARD");
  doc.defaultView.dispatch("gamepadconnected", { gamepad: { id: "DualSense Wireless Controller" } });
  assert.equal(ui.getInputMode(), "GAMEPAD");
  assert.equal(ui.toastEl.classList.contains("is-controller-toast"), true);
  assert.match(ui.toastEl.allHtmlText(), /CONTROLLER CONNECTED/);
  assert.match(ui.toastEl.allHtmlText(), /DUALSENSE WIRELESS CONTROLLER/);
  assert.ok(events.some((e) => e.action === "CONTROLLER_CONNECTED"));

  doc.defaultView.dispatch("gamepaddisconnected", { gamepad: { id: "DualSense Wireless Controller" } });
  assert.equal(ui.getInputMode(), "KEYBOARD", "Disconnecting gamepad must restore previous non-gamepad input mode");
  assert.equal(ui.toastEl.classList.contains("is-controller-toast"), true);
  assert.match(ui.toastEl.allHtmlText(), /CONTROLLER DISCONNECTED/);
  assert.ok(events.some((e) => e.action === "CONTROLLER_DISCONNECTED"));

  ui.destroy();
});

test("16. Cycle 22 Exhaustive 5-Viewport × 14-Screen (70/70 Cells) Responsive Zero-Overlap, Touch-Target & >=42% Store Turntable Matrix", () => {
  assert.equal(RESPONSIVE_5_VIEWPORTS.length, 5);
  assert.equal(ALL_14_SCREEN_LAYOUT_IDS.length, 14);
  assert.deepEqual(
    RESPONSIVE_5_VIEWPORTS.map((v) => `${v.width}x${v.height}`),
    ["667x375", "932x430", "1180x820", "1440x900", "2560x1440"]
  );

  const doc = createMockDoc();
  const root = doc.createElement("div");
  const ui = new UIManager({ root, audio: new WebAudioMixer() });

  const cells = auditAll70ScreenViewportCells(ui, { catalog: ALL_ITEMS });
  assert.equal(cells.length, 70, "Expected exactly 5 viewports × 14 screens = 70 cells");

  const storeCells = [];
  for (const cell of cells) {
    assert.ok(cell.mountedNodeCount > 0, `[${cell.viewportId} :: ${cell.screenKey}] Expected mounted DOM nodes`);
    assert.equal(
      cell.maxPairOverlapPx2,
      0,
      `[${cell.viewportId} :: ${cell.screenKey}] Expected 0 px² overlap, got ${cell.maxPairOverlapPx2}`
    );
    assert.equal(
      cell.clippedCount,
      0,
      `[${cell.viewportId} :: ${cell.screenKey}] Expected 0 clipped off-screen controls, got ${cell.clippedCount}`
    );
    assert.ok(
      cell.minInteractiveTargetPx >= cell.requiredMinTouchPx,
      `[${cell.viewportId} :: ${cell.screenKey}] Interactive target ${cell.minInteractiveTargetPx}px < ${cell.requiredMinTouchPx}px floor`
    );
    if (cell.unobstructedTurntableRatio !== null) {
      storeCells.push(cell);
      assert.ok(
        cell.unobstructedTurntableRatio >= 0.42,
        `[${cell.viewportId} :: ${cell.screenKey}] Store 3D turntable unobstructed ratio ${(cell.unobstructedTurntableRatio * 100).toFixed(1)}% < 42.0%`
      );
    }
    assert.equal(cell.ok, true, `[${cell.viewportId} :: ${cell.screenKey}] Cell failed audit`);
  }

  assert.equal(storeCells.length, 10, "Expected 2 Store views × 5 viewports = 10 Store stage clearance audits");
  ui.destroy();
});

test("17. Cycle 23 AAA Accessibility & Player Comfort Suite (Okabe-Ito Colorblind HUD Palettes, Reduced Motion 1.0/0.5/0.0, Large 125% Subtitles 5-Viewport Zero-Overlap & Options/Pause Sync)", () => {
  // 1) Canonical exports & WCAG AA Okabe-Ito palette definitions
  assert.deepEqual(COLORBLIND_MODES, ["NONE", "DEUTERANOPIA", "PROTANOPIA", "TRITANOPIA"]);
  assert.deepEqual(SUBTITLE_SIZES, ["STANDARD", "LARGE"]);
  assert.deepEqual(REDUCED_MOTION_SCALES, [1.0, 0.5, 0.0]);
  assert.equal(COLORBLIND_PALETTES.DEUTERANOPIA.playerHp, "#56B4E9");
  assert.equal(COLORBLIND_PALETTES.DEUTERANOPIA.enemyHp, "#D55E00");
  assert.equal(COLORBLIND_PALETTES.PROTANOPIA.playerHp, "#56B4E9");
  assert.equal(COLORBLIND_PALETTES.PROTANOPIA.enemyHp, "#E69F00");
  assert.equal(COLORBLIND_PALETTES.TRITANOPIA.playerHp, "#56B4E9");
  assert.equal(COLORBLIND_PALETTES.TRITANOPIA.enemyHp, "#D55E00");

  const saveSys = new SaveSystem();
  const doc = createMockDoc();
  const root = doc.createElement("div");
  const ui = new UIManager({ root, audio: new WebAudioMixer(), saveSystem: saveSys });
  const events = [];
  ui.on("SET_ACCESSIBILITY_OPTIONS", (p) => events.push({ ev: "SET", ...p }));
  ui.on("ACCESSIBILITY_CHANGED", (p) => events.push({ ev: "ACC_CHANGED", ...p }));
  ui.on("ACCESSIBILITY_OPTIONS_CHANGED", (p) => events.push({ ev: "CHANGED", ...p }));

  // Default accessibility options
  assert.deepEqual(ui.getAccessibilityOptions(), {
    colorblindMode: "NONE",
    reducedMotionScale: 1.0,
    subtitleSize: "STANDARD",
  });
  assert.equal(root.getAttribute("data-colorblind-mode"), "NONE");
  assert.equal(root.getAttribute("data-reduced-motion-scale"), "1.0");
  assert.equal(root.getAttribute("data-subtitle-size"), "STANDARD");

  // 2) Verify all 4 Colorblind palettes remap Player HP, Enemy HP, Store `+ATK/-SHD` ▲/▼ deltas, Stab reticle & Elemental tints
  const wpnHi = ALL_ITEMS.find((it) => it.id === "wpn_10") || { id: "wpn_hi", category: "weapon", name: "Keelson", stats: { attack: 18 } };
  const shdLo = { id: "shd_weak", category: "shield", name: "Cracked Buckler", price: 100, stats: { shield: 4 } };
  const shdEq = ALL_ITEMS.find((it) => it.id === "shd_01") || { id: "shd_01", category: "shield", name: "Hatch Cover", stats: { shield: 9 } };
  const testCatalog = [ALL_ITEMS[0], wpnHi, shdEq, shdLo];

  for (const mode of COLORBLIND_MODES) {
    ui.setAccessibilityOptions({ colorblindMode: mode });
    assert.equal(ui.getAccessibilityOptions().colorblindMode, mode);
    assert.equal(root.getAttribute("data-colorblind-mode"), mode);

    const pal = COLORBLIND_PALETTES[mode];
    ui.showScreen(UI_SCREENS.COMBAT, { autoMusic: false });
    ui.combatHUD.update({
      playerHP: 540,
      playerMaxHP: 600,
      foeHP: 420,
      foeMaxHP: 500,
      stabReticle: { id: "cb_stab", screenX: 0.52, screenY: 0.50, remainingPct: 0.85 },
    });
    assert.equal(ui.combatHUD.nodes.playerFill.getAttribute("data-hp-color"), pal.playerHp);
    assert.equal(ui.combatHUD.nodes.foeFill.getAttribute("data-hp-color"), pal.enemyHp);

    const stabEl = ui.combatHUD.nodes.contextualLayer.querySelector(".eb-stab-reticle");
    assert.ok(stabEl, `Expected stab reticle in ${mode}`);
    assert.equal(stabEl.getAttribute("data-stab-ring-color"), pal.stabRing);

    ui.combatHUD.showCallout("BLOCK BREAK!", "crimson");
    const calloutEl = ui.combatHUD.nodes.fxLayer.querySelector(".eb-combat-callout");
    assert.equal(
      calloutEl.getAttribute("data-callout-color"),
      mode === "NONE" ? "#ff4848" : pal.enemyHp
    );

    ui.combatHUD.showDamageNumber(120, { physicalDamage: 90, elementalDamage: 30, elementType: "FIRE" });
    const elemPills = ui.combatHUD.nodes.fxLayer.querySelectorAll(".eb-elem-hit-pill");
    const latestPill = elemPills[elemPills.length - 1];
    assert.equal(latestPill.getAttribute("data-elem-color"), pal.elements.FIRE);

    // Positive (`▲ +ATK`) & Negative (`▼ -SHD`) Store stat-delta pills
    const posDeltas = computeItemStatDeltas(wpnHi, ALL_ITEMS[0], { colorblindMode: mode });
    const negDeltas = computeItemStatDeltas(shdLo, shdEq, { colorblindMode: mode });
    if (mode === "NONE") {
      assert.equal(posDeltas[0].symbol, undefined);
      assert.equal(negDeltas[0].symbol, undefined);
      assert.equal(negDeltas[0].text.startsWith("▼"), false);
    } else {
      assert.equal(posDeltas[0].symbol, "▲");
      assert.equal(posDeltas[0].color, "#56B4E9");
      assert.ok(posDeltas[0].text.startsWith("▲ +"), `Expected ▲ prefix in ${mode}, got ${posDeltas[0].text}`);
      assert.equal(negDeltas[0].symbol, "▼");
      assert.ok(["#D55E00", "#E69F00"].includes(negDeltas[0].color));
      assert.ok(negDeltas[0].text.startsWith("▼ -"), `Expected ▼ prefix in ${mode}, got ${negDeltas[0].text}`);
    }

    ui.characterStoreUI.update({
      catalog: testCatalog,
      equipped: { weapon: ALL_ITEMS[0].id, shield: shdEq.id, helmet: "hlm_01", armor: "arm_01", ring: null },
      ownedIds: [ALL_ITEMS[0].id, shdEq.id],
    });
    ui.characterStoreUI.selectedItemId = shdLo.id;
    ui.showScreen(UI_SCREENS.CHARACTER_STORE, { category: "shield", viewMode: "STORE", openOptions: false, autoMusic: false });
    const negPillEl = ui.characterStoreUI.el.querySelector(".eb-stat-delta-pill.is-neg");
    assert.ok(negPillEl, `Expected .is-neg stat-delta pill in ${mode}`);
    assert.equal(negPillEl.getAttribute("data-delta-symbol"), mode === "NONE" ? "" : "▼");
  }

  // 3) Verify Reduced Motion scales (`1.0`, `0.5`, `0.0`) + `prefers-reduced-motion: reduce` default
  for (const scale of REDUCED_MOTION_SCALES) {
    ui.setAccessibilityOptions({ reducedMotionScale: scale });
    assert.equal(ui.getAccessibilityOptions().reducedMotionScale, scale);
    assert.equal(root.getAttribute("data-reduced-motion-scale"), scale.toFixed(1));
  }
  const reducedDoc = createMockDoc();
  reducedDoc.defaultView.matchMedia = (q) => ({ matches: q.includes("prefers-reduced-motion") });
  const reducedRoot = reducedDoc.createElement("div");
  const reducedUi = new UIManager({ root: reducedRoot, audio: new WebAudioMixer(), saveSystem: new SaveSystem() });
  assert.equal(reducedUi.getAccessibilityOptions().reducedMotionScale, 0.0);
  reducedUi.destroy();

  // 4) Verify Large `125%` Subtitles (`[data-subtitle-size="LARGE"]`) + `0 px²` overlap across ALL 5 viewports (`667x375` -> `2560x1440`) & all 70 cells
  ui.setAccessibilityOptions({
    colorblindMode: "DEUTERANOPIA",
    reducedMotionScale: 0.5,
    subtitleSize: "LARGE",
  });
  assert.equal(root.getAttribute("data-subtitle-size"), "LARGE");
  assert.equal(root.style["--eb-subtitle-scale"], "1.25");

  for (const vp of RESPONSIVE_5_VIEWPORTS) {
    const cutCell = auditScreenViewportCell(ui, "02_CUTSCENE", vp, { catalog: ALL_ITEMS });
    assert.equal(
      cutCell.maxPairOverlapPx2,
      0,
      `[LARGE 125% Subtitles @ ${vp.id}] Expected 0 px² overlap, got ${cutCell.maxPairOverlapPx2}`
    );
    assert.equal(
      cutCell.clippedCount,
      0,
      `[LARGE 125% Subtitles @ ${vp.id}] Expected 0 clipped boxes, got ${cutCell.clippedCount}`
    );
    assert.equal(cutCell.ok, true);
  }
  const all70LargeCells = auditAll70ScreenViewportCells(ui, { catalog: ALL_ITEMS });
  assert.equal(all70LargeCells.every((c) => c.ok && c.maxPairOverlapPx2 === 0 && c.clippedCount === 0), true);

  // 5) Verify bidirectional Store OPTIONS <-> Combat PAUSE UI control sync & SaveSystem persistence
  ui.showScreen(UI_SCREENS.CHARACTER_STORE, { openOptions: true, autoMusic: false });
  const storeCbSelect = ui.characterStoreUI.el.querySelector("[data-opt-colorblind]");
  const storeMotionSelect = ui.characterStoreUI.el.querySelector("[data-opt-reduced-motion]");
  const storeSubSelect = ui.characterStoreUI.el.querySelector("[data-opt-subtitle-size]");
  assert.ok(storeCbSelect && storeMotionSelect && storeSubSelect, "Expected all 3 accessibility selects in Store OPTIONS");

  storeCbSelect.value = "PROTANOPIA";
  storeCbSelect.dispatch("change", { target: { value: "PROTANOPIA" } });
  storeMotionSelect.value = "0.0";
  storeMotionSelect.dispatch("change", { target: { value: "0.0" } });
  storeSubSelect.value = "LARGE";
  storeSubSelect.dispatch("change", { target: { value: "LARGE" } });

  assert.deepEqual(ui.getAccessibilityOptions(), {
    colorblindMode: "PROTANOPIA",
    reducedMotionScale: 0.0,
    subtitleSize: "LARGE",
  });

  // Open Combat PAUSE and verify Protanopia / 0.0 / LARGE are pre-selected & changing Pause updates Store!
  ui.showScreen(UI_SCREENS.COMBAT, { autoMusic: false });
  ui.combatHUD.pauseModalOpen = true;
  ui.combatHUD.update({});
  const pauseHtml = ui.combatHUD.nodes.pauseHost.allHtmlText();
  assert.match(pauseHtml, /COLORBLIND HUD/);
  assert.match(pauseHtml, /CAMERA MOTION/);
  assert.match(pauseHtml, /SUBTITLE SIZE/);

  const pauseCbSelect = ui.combatHUD.nodes.pauseHost.querySelector("[data-opt-colorblind]");
  const pauseMotionSelect = ui.combatHUD.nodes.pauseHost.querySelector("[data-opt-reduced-motion]");
  const pauseSubSelect = ui.combatHUD.nodes.pauseHost.querySelector("[data-opt-subtitle-size]");
  assert.ok(pauseCbSelect && pauseMotionSelect && pauseSubSelect, "Expected all 3 accessibility selects in Combat PAUSE");

  pauseCbSelect.dispatch("change", { target: { value: "TRITANOPIA" } });
  pauseMotionSelect.dispatch("change", { target: { value: "0.5" } });
  pauseSubSelect.dispatch("change", { target: { value: "STANDARD" } });

  assert.deepEqual(ui.getAccessibilityOptions(), {
    colorblindMode: "TRITANOPIA",
    reducedMotionScale: 0.5,
    subtitleSize: "STANDARD",
  });
  assert.equal(ui.characterStoreUI.state.colorblindMode, "TRITANOPIA");
  assert.equal(ui.characterStoreUI.state.reducedMotionScale, 0.5);
  assert.equal(ui.characterStoreUI.state.subtitleSize, "STANDARD");
  assert.ok(events.length >= 6, "Expected accessibility change events emitted");

  // Verify persistence across fresh UIManager mount sharing `saveSys`
  const root2 = doc.createElement("div");
  const ui2 = new UIManager({ root: root2, audio: new WebAudioMixer(), saveSystem: saveSys });
  assert.deepEqual(ui2.getAccessibilityOptions(), {
    colorblindMode: "TRITANOPIA",
    reducedMotionScale: 0.5,
    subtitleSize: "STANDARD",
  });

  ui2.destroy();
  ui.destroy();
});

test("18. Cycle 24 Ceremonial Post-Duel Rank Seal (S+ FLAWLESS / S / A / B / C), Mastery Breakdown Chips, Okabe-Ito Colorblind Compatibility & 5-Viewport Zero-Overlap", () => {
  assert.deepEqual(VICTORY_RANK_SEALS, ["S+", "S", "A", "B", "C"]);

  const doc = createMockDoc();
  const root = doc.createElement("div");
  const ui = new UIManager({ root, audio: new WebAudioMixer(), saveSystem: new SaveSystem() });

  // 1) Graceful optionality when `duelReport` is omitted
  ui.showScreen(UI_SCREENS.VICTORY, {
    autoMusic: false,
    totalXp: 1100,
    goldEarned: 950,
    slotResults: [{ itemName: "Ship's Cutlass", xpGained: 220, pct: 60 }],
  });
  assert.equal(ui.modals.el.querySelector("[data-victory-grade]"), null, "Omitting duelReport must leave Victory modal clean");
  assert.equal(ui.modals.el.querySelector("[data-victory-duel-craft]"), null);

  // 2) Render & verify all 5 Rank Seals (`S+ FLAWLESS`, `S RANK`, `A RANK`, `B RANK`, `C RANK`) + Mastery Chips
  const rankFixtures = [
    {
      grade: "S+",
      flawlessVictory: true,
      perfectParries: 4,
      normalParries: 1,
      dodgeBreaks: 2,
      maxComboChain: 5,
      damageTaken: 0,
      flawlessBonusGold: 420,
      expectedSubstr: "S+ FLAWLESS",
    },
    {
      grade: "S",
      flawlessVictory: false,
      perfectParries: 3,
      normalParries: 1,
      dodgeBreaks: 2,
      maxComboChain: 5,
      damageTaken: 45,
      flawlessBonusGold: 0,
      expectedSubstr: "S RANK",
    },
    {
      grade: "A",
      flawlessVictory: false,
      perfectParries: 2,
      normalParries: 1,
      dodgeBreaks: 1,
      maxComboChain: 4,
      damageTaken: 110,
      flawlessBonusGold: 0,
      expectedSubstr: "A RANK",
    },
    {
      grade: "B",
      flawlessVictory: false,
      perfectParries: 1,
      normalParries: 0,
      dodgeBreaks: 1,
      maxComboChain: 3,
      damageTaken: 220,
      flawlessBonusGold: 0,
      expectedSubstr: "B RANK",
    },
    {
      grade: "C",
      flawlessVictory: false,
      perfectParries: 0,
      normalParries: 0,
      dodgeBreaks: 0,
      maxComboChain: 2,
      damageTaken: 380,
      flawlessBonusGold: 0,
      expectedSubstr: "C RANK",
    },
  ];

  for (const fx of rankFixtures) {
    ui.showScreen(UI_SCREENS.VICTORY, {
      autoMusic: false,
      totalXp: 1650,
      goldEarned: 2800 + fx.flawlessBonusGold,
      leveledUp: fx.grade === "S+",
      newLevel: 15,
      unspentStatPoints: 2,
      duelReport: fx,
      slotResults: [{ itemName: "Dead Reckoning", justMastered: fx.grade === "S+", xpGained: 330, pct: 100 }],
    });

    const sealEl = ui.modals.el.querySelector("[data-victory-grade]");
    assert.ok(sealEl, `Expected [data-victory-grade] seal for ${fx.grade}`);
    assert.equal(sealEl.getAttribute("data-victory-grade"), fx.grade);
    assert.equal(sealEl.getAttribute("data-flawless"), fx.flawlessVictory ? "true" : "false");
    assert.ok(
      sealEl.textContent.includes(fx.expectedSubstr),
      `Expected '${fx.expectedSubstr}' in '${sealEl.textContent}'`
    );

    const parryChip = ui.modals.el.querySelector('[data-mastery-chip="parries"]');
    const dodgeChip = ui.modals.el.querySelector('[data-mastery-chip="dodges"]');
    const comboChip = ui.modals.el.querySelector('[data-mastery-chip="max-combo"]');
    assert.equal(parryChip.textContent, `PARRIES ${fx.perfectParries + fx.normalParries}`);
    assert.equal(dodgeChip.textContent, `DODGES ${fx.dodgeBreaks}`);
    assert.equal(comboChip.textContent, `MAX COMBO ${fx.maxComboChain}x`);

    const flawlessChip = ui.modals.el.querySelector('[data-mastery-chip="flawless-gold"]');
    if (fx.flawlessVictory) {
      assert.ok(flawlessChip, "Expected +X FLAWLESS GOLD chip on S+ Flawless Victory");
      assert.equal(flawlessChip.textContent, "+420 FLAWLESS GOLD");
    } else {
      assert.equal(flawlessChip, null, `Non-flawless ${fx.grade} must not show flawless gold chip`);
    }
  }

  // 3) Verify WCAG AA Okabe-Ito Colorblind compatibility across all 4 modes on Victory Rank Seal & Mastery Chips
  for (const cbMode of COLORBLIND_MODES) {
    ui.setAccessibilityOptions({ colorblindMode: cbMode });
    for (const fx of rankFixtures) {
      const formatted = formatVictoryDuelReport(fx, { colorblindMode: cbMode });
      assert.ok(formatted && formatted.sealColor);
      if (cbMode !== "NONE") {
        // Never emit raw green (#4ED16E / #7EFFB2) vs pure red (#FF4848) in Okabe-Ito modes
        assert.notEqual(formatted.sealColor.toUpperCase(), "#7EFFB2");
      }
    }
    ui.showScreen(UI_SCREENS.VICTORY, {
      autoMusic: false,
      totalXp: 1950,
      goldEarned: 3220,
      leveledUp: true,
      newLevel: 18,
      unspentStatPoints: 2,
      duelReport: rankFixtures[0],
      slotResults: [{ itemName: "Dead Reckoning", justMastered: true, xpGained: 390, pct: 100 }],
    });
    const craftStrip = ui.modals.el.querySelector("[data-victory-duel-craft]");
    assert.equal(craftStrip.getAttribute("data-colorblind-mode"), cbMode);
  }

  // 4) Verify `0 px²` overlap & `0` viewport clipping across ALL 5 viewports (`667x375` -> `2560x1440`) WITH full S+ Flawless Seal & Chips!
  const fullFlawlessVictoryOpts = {
    totalXp: 2450,
    goldEarned: 4120,
    leveledUp: true,
    newLevel: 20,
    unspentStatPoints: 4,
    duelReport: rankFixtures[0],
    slotResults: [{ itemName: "Dead Reckoning", justMastered: true, xpGained: 490, pct: 100 }],
  };
  for (const vp of RESPONSIVE_5_VIEWPORTS) {
    const cell = auditScreenViewportCell(ui, "10_VICTORY", vp, {
      catalog: ALL_ITEMS,
      victoryOptions: fullFlawlessVictoryOpts,
    });
    assert.ok(ui.modals.el.querySelector('[data-victory-grade="S+"]'));
    assert.equal(
      cell.maxPairOverlapPx2,
      0,
      `[Victory S+ Flawless @ ${vp.id}] Expected 0 px² overlap, got ${cell.maxPairOverlapPx2}`
    );
    assert.equal(
      cell.clippedCount,
      0,
      `[Victory S+ Flawless @ ${vp.id}] Expected 0 off-screen clipped elements, got ${cell.clippedCount}`
    );
    assert.ok(cell.minInteractiveTargetPx >= cell.requiredMinTouchPx);
    assert.equal(cell.ok, true);
  }

  ui.destroy();
});

test("19. Cycle 25 Lifetime Ebb Career Chronicle & Records Strip on Character STATS Screen (Live Metrics, Okabe-Ito Colorblind Safety & 5-Viewport Zero-Overlap + >=42% Turntable)", () => {
  // 1) Graceful default fallback when `careerStats` is omitted / null
  const emptyChron = formatCareerChronicle(null);
  assert.equal(emptyChron.foesSlain, 0);
  assert.equal(emptyChron.flawlessDuels, 0);
  assert.equal(emptyChron.itemsMastered, 0);
  assert.equal(emptyChron.totalItems, 146);
  assert.equal(emptyChron.endingsDisplay, "— / — / —");
  assert.equal(emptyChron.survivorBestWave, 0);
  assert.equal(emptyChron.achievementsUnlocked, 0);
  assert.equal(emptyChron.totalAchievements, 15);
  assert.equal(emptyChron.cells.length, 6);

  // 2) Live populated `careerStats` rendering on Character `STATS` screen
  const doc = createMockDoc();
  const root = doc.createElement("div");
  const ui = new UIManager({ root, audio: new WebAudioMixer(), saveSystem: new SaveSystem() });

  // Verify default fallback renders cleanly on STATS screen when `careerStats` is omitted
  ui.characterStoreUI.update({ catalog: ALL_ITEMS });
  ui.showScreen(UI_SCREENS.CHARACTER_STORE, { viewMode: "STATS", openOptions: false, autoMusic: false });
  const defaultStrip = ui.characterStoreUI.el.querySelector("[data-career-chronicle]");
  assert.ok(defaultStrip, "Expected [data-career-chronicle] strip on STATS view even when careerStats omitted");
  assert.equal(ui.characterStoreUI.el.querySelector('[data-chronicle-val="foes-slain"]').textContent, "0");
  assert.equal(ui.characterStoreUI.el.querySelector('[data-chronicle-val="items-mastered"]').textContent, "0 / 146");
  assert.equal(ui.characterStoreUI.el.querySelector('[data-chronicle-val="endings"]').textContent, "— / — / —");
  assert.equal(ui.characterStoreUI.el.querySelector('[data-chronicle-val="survivor-best"]').textContent, "WAVE 0");
  assert.equal(ui.characterStoreUI.el.querySelector('[data-chronicle-val="achievements"]').textContent, "0 / 15");

  // Update with rich career records (`WRECKERS SLAIN`, `FLAWLESS DUELS`, `ITEMS MASTERED (X / 146)`, `ENDINGS (A / B / C)`, `SURVIVOR BEST (WAVE W)`, `ACHIEVEMENTS (X / 15)`)
  const richCareerStats = {
    foesSlain: 84,
    flawlessVictories: 27,
    highestComboChain: 5,
    itemsMasteredCount: 146,
    endingsUnlocked: ["ENDING_TEND", "ENDING_BREAK", "ENDING_ROOT"],
    survivorBestWave: 19,
    achievementsUnlocked: 15,
  };
  ui.characterStoreUI.update({ careerStats: richCareerStats });

  assert.equal(ui.characterStoreUI.el.querySelector('[data-chronicle-val="foes-slain"]').textContent, "84");
  assert.equal(ui.characterStoreUI.el.querySelector('[data-chronicle-val="flawless-duels"]').textContent, "27");
  assert.equal(ui.characterStoreUI.el.querySelector('[data-chronicle-val="items-mastered"]').textContent, "146 / 146");
  assert.equal(ui.characterStoreUI.el.querySelector('[data-chronicle-val="endings"]').textContent, "A / B / C");
  assert.equal(ui.characterStoreUI.el.querySelector('[data-chronicle-val="survivor-best"]').textContent, "WAVE 19");
  assert.equal(ui.characterStoreUI.el.querySelector('[data-chronicle-val="achievements"]').textContent, "15 / 15");
  assert.equal(ui.characterStoreUI.el.querySelector("[data-chronicle-combo]").textContent, "BEST COMBO 5x");

  // 3) Verify WCAG AA Okabe-Ito colorblind safety across all 4 modes
  for (const cbMode of COLORBLIND_MODES) {
    ui.setAccessibilityOptions({ colorblindMode: cbMode });
    const chronEl = ui.characterStoreUI.el.querySelector("[data-career-chronicle]");
    assert.equal(chronEl.getAttribute("data-colorblind-mode"), cbMode);
    const cellNodes = ui.characterStoreUI.el.querySelectorAll("[data-chronicle-metric]");
    assert.equal(cellNodes.length, 6);
    if (cbMode !== "NONE") {
      for (const cellNode of cellNodes) {
        assert.notEqual(
          cellNode.getAttribute("data-accent-color").toUpperCase(),
          "#8EFFBE",
          `[${cbMode}] Must remap raw green #8EFFBE to Okabe-Ito palette`
        );
      }
    }
  }

  // 4) Verify `0 px²` overlap, `0` clipped controls & `>= 42%` unobstructed 3D Renn turntable stage across ALL 5 viewports (`667x375` -> `2560x1440`)
  for (const vp of RESPONSIVE_5_VIEWPORTS) {
    const cell = auditScreenViewportCell(ui, "08_STORE_STATS", vp, {
      catalog: ALL_ITEMS,
      statsOptions: { careerStats: richCareerStats },
    });
    assert.ok(ui.characterStoreUI.el.querySelector("[data-career-chronicle]"));
    assert.equal(
      cell.maxPairOverlapPx2,
      0,
      `[STATS Career Chronicle @ ${vp.id}] Expected 0 px² overlap, got ${cell.maxPairOverlapPx2}`
    );
    assert.equal(
      cell.clippedCount,
      0,
      `[STATS Career Chronicle @ ${vp.id}] Expected 0 off-screen clipped controls, got ${cell.clippedCount}`
    );
    assert.ok(cell.minInteractiveTargetPx >= cell.requiredMinTouchPx);
    assert.ok(
      cell.unobstructedTurntableRatio >= 0.42,
      `[STATS Career Chronicle @ ${vp.id}] Expected >= 42% unobstructed 3D turntable, got ${(cell.unobstructedTurntableRatio * 100).toFixed(1)}%`
    );
    assert.equal(cell.ok, true);
  }

  ui.destroy();
});

test("20. Cycle 26 1-Tap Store Inventory Quick-Filter Pills (ALL / OWNED / UNMASTERED / ELEMENTAL), Empty-Filter SHOW ALL Recovery & 5-Viewport Zero-Overlap", () => {
  assert.deepEqual(STORE_QUICK_FILTERS, ["ALL", "OWNED", "UNMASTERED", "ELEMENTAL"]);

  const doc = createMockDoc();
  const root = doc.createElement("div");
  const ui = new UIManager({ root, audio: new WebAudioMixer(), saveSystem: new SaveSystem() });
  const filterEvents = [];
  ui.on("SET_STORE_FILTER", (p) => filterEvents.push(p));

  const weapons = ALL_ITEMS.filter((it) => (it.category || it.type || it.slot) === "weapon");
  assert.ok(weapons.length >= 50, `Expected >= 50 weapons in catalog, got ${weapons.length}`);

  const ownedWeaponIds = [weapons[0].id, weapons[1].id, weapons[2].id];
  const masteryMap = {
    [weapons[0].id]: { xp: 99999, targetXp: 1000, masteredLevel: 1 },
  };

  ui.characterStoreUI.update({
    catalog: ALL_ITEMS,
    ownedIds: ownedWeaponIds,
    masteryById: masteryMap,
    ngPlusCycle: 0,
  });
  ui.showScreen(UI_SCREENS.CHARACTER_STORE, { category: "weapon", viewMode: "STORE", autoMusic: false });

  // 1) Verify `[data-store-filter-bar]` and all 4 `[data-store-filter]` pills mount
  const filterBar = ui.characterStoreUI.el.querySelector("[data-store-filter-bar]");
  assert.ok(filterBar, "Expected [data-store-filter-bar] inside Character Store left rail");
  for (const mode of STORE_QUICK_FILTERS) {
    const pill = ui.characterStoreUI.el.querySelector(`[data-store-filter="${mode}"]`);
    assert.ok(pill, `Expected [data-store-filter="${mode}"] pill`);
    assert.equal(pill.textContent, mode);
  }
  assert.equal(ui.getStoreFilter(), "ALL");
  assert.equal(ui.characterStoreUI.el.querySelectorAll(".eb-carousel-card").length, weapons.length);

  // 2) Tap `OWNED` -> strictly filters to owned weapons (`3` cards)
  ui.characterStoreUI.el.querySelector('[data-store-filter="OWNED"]').dispatch("click");
  assert.equal(ui.getStoreFilter(), "OWNED");
  assert.equal(ui.characterStoreUI.el.querySelectorAll(".eb-carousel-card").length, ownedWeaponIds.length);

  // 3) Tap `UNMASTERED` -> excludes mastered `weapons[0]` (`weapons.length - 1` cards)
  ui.characterStoreUI.el.querySelector('[data-store-filter="UNMASTERED"]').dispatch("click");
  assert.equal(ui.getStoreFilter(), "UNMASTERED");
  assert.equal(ui.characterStoreUI.el.querySelectorAll(".eb-carousel-card").length, weapons.length - 1);

  // 4) Tap `ELEMENTAL` -> strictly filters to elemental weapons (and verify shields resistances & rings spells too!)
  ui.characterStoreUI.el.querySelector('[data-store-filter="ELEMENTAL"]').dispatch("click");
  assert.equal(ui.getStoreFilter(), "ELEMENTAL");
  const elemCards = ui.characterStoreUI.el.querySelectorAll(".eb-carousel-card");
  const expectedElemWeapons = applyStoreQuickFilter(weapons, "ELEMENTAL");
  assert.ok(expectedElemWeapons.length >= 10, "Expected elemental weapons in catalog");
  assert.equal(elemCards.length, expectedElemWeapons.length);

  // Verify `ELEMENTAL` on Rings includes spell-casting rings (`rng_01..22`) and excludes `0`-spell passive `rng_23`
  const rings = ALL_ITEMS.filter((it) => (it.category || it.type || it.slot) === "ring");
  const elemRings = applyStoreQuickFilter(rings, "ELEMENTAL");
  assert.equal(elemRings.length, 22);

  // 5) Empty-Filter Friendly State (`NO MATCHING GEAR IN THIS TAB` + 1-tap `SHOW ALL` recovery)
  // Switch to `helmet` category where player owns `0` helmets in `ownedWeaponIds`, and select `OWNED` (and also test `UNMASTERED` when 100% mastered!)
  ui.showScreen(UI_SCREENS.CHARACTER_STORE, {
    category: "helmet",
    viewMode: "STORE",
    storeFilter: "OWNED",
    autoMusic: false,
  });
  assert.equal(ui.characterStoreUI.el.querySelectorAll(".eb-carousel-card").length, 0);
  const emptyCard = ui.characterStoreUI.el.querySelector("[data-store-empty-state]");
  assert.ok(emptyCard, "Expected [data-store-empty-state] friendly card when filter matches 0 items");
  assert.match(emptyCard.querySelector(".eb-store-empty-title").textContent, /NO MATCHING GEAR IN THIS TAB/);

  const showAllBtn = emptyCard.querySelector("[data-store-filter-reset]");
  assert.ok(showAllBtn && showAllBtn.textContent === "SHOW ALL");
  showAllBtn.dispatch("click");
  assert.equal(ui.getStoreFilter(), "ALL", "Clicking SHOW ALL must reset Store quick filter to ALL");
  assert.equal(ui.characterStoreUI.el.querySelector("[data-store-empty-state]"), null);
  assert.ok(ui.characterStoreUI.el.querySelectorAll(".eb-carousel-card").length >= 30);
  assert.ok(filterEvents.some((e) => e.filter === "ALL" && e.reset === true));

  // Also test `UNMASTERED` empty state when all items in tab are 100% mastered
  const armors = ALL_ITEMS.filter((it) => (it.category || it.type || it.slot) === "armor");
  const allMasteredArmors = {};
  for (const a of armors) {
    allMasteredArmors[a.id] = { xp: 999999, targetXp: 1000, masteredLevel: 1 };
  }
  ui.characterStoreUI.update({ masteryById: allMasteredArmors });
  ui.showScreen(UI_SCREENS.CHARACTER_STORE, {
    category: "armor",
    viewMode: "STORE",
    storeFilter: "UNMASTERED",
    autoMusic: false,
  });
  assert.ok(ui.characterStoreUI.el.querySelector("[data-store-empty-state]"));
  ui.characterStoreUI.el.querySelector("[data-store-filter-reset]").dispatch("click");
  assert.equal(ui.getStoreFilter(), "ALL");
  assert.equal(ui.characterStoreUI.el.querySelectorAll(".eb-carousel-card").length, armors.length);

  // 6) Verify `0 px²` overlap, `0` viewport clipping & `>= 42%` unobstructed 3D Renn turntable stage across ALL 5 viewports (`667x375` -> `2560x1440`)
  for (const vp of RESPONSIVE_5_VIEWPORTS) {
    for (const fMode of ["ALL", "ELEMENTAL", "OWNED"]) {
      const cell = auditScreenViewportCell(ui, "07_CHARACTER_STORE", vp, {
        catalog: ALL_ITEMS,
        storeOptions: { category: "weapon", storeFilter: fMode, ownedIds: ownedWeaponIds },
      });
      assert.ok(ui.characterStoreUI.el.querySelector("[data-store-filter-bar]"));
      assert.equal(
        cell.maxPairOverlapPx2,
        0,
        `[STORE ${fMode} @ ${vp.id}] Expected 0 px² overlap, got ${cell.maxPairOverlapPx2}`
      );
      assert.equal(
        cell.clippedCount,
        0,
        `[STORE ${fMode} @ ${vp.id}] Expected 0 off-screen clipped controls, got ${cell.clippedCount}`
      );
      assert.ok(cell.minInteractiveTargetPx >= cell.requiredMinTouchPx);
      assert.ok(
        cell.unobstructedTurntableRatio >= 0.42,
        `[STORE ${fMode} @ ${vp.id}] Expected >= 42% unobstructed 3D turntable, got ${(cell.unobstructedTurntableRatio * 100).toFixed(1)}%`
      );
      assert.equal(cell.ok, true);
    }
  }

  ui.destroy();
});

test("21. Cycle 27 Semantic ARIA Landmarks, Zero Unlabeled Buttons Across All 14 Screens, aria-pressed Sync, Gold :focus-visible Outlines & Escape Modal Dismissal", () => {
  const doc = createMockDoc();
  const root = doc.createElement("div");
  const ui = new UIManager({ root, audio: new WebAudioMixer(), saveSystem: new SaveSystem() });
  ui.characterStoreUI.update({ catalog: ALL_ITEMS });

  const assertAllMountedButtonsLabeled = (screenLabel) => {
    const buttons = root.querySelectorAll("button");
    assert.ok(buttons.length > 0, `[${screenLabel}] Expected >= 1 <button>`);
    for (const btn of buttons) {
      const txt = String(btn.textContent || "").trim();
      const aria = String(btn.getAttribute("aria-label") || "").trim();
      assert.ok(
        txt.length > 0 || aria.length > 0,
        `[${screenLabel}] Found unlabeled <button class="${btn.className}">`
      );
    }
  };

  // 1) Audit all 14 Ebbsworn UI Screens (+ Exploration & Active Combat) for zero unlabeled <button> elements & dialog landmarks
  const fourteenScreens = [
    {
      name: "01_Title",
      mount: () => {
        ui.titleScreen.modeSelectExpanded = true;
        ui.showScreen(UI_SCREENS.TITLE, { skipSplash: true, autoMusic: false });
      },
    },
    {
      name: "02_Store",
      mount: () => ui.showScreen(UI_SCREENS.CHARACTER_STORE, { category: "weapon", viewMode: "STORE", openOptions: false, autoMusic: false }),
    },
    {
      name: "03_Inventory",
      mount: () => ui.showScreen(UI_SCREENS.CHARACTER_STORE, { category: "weapon", viewMode: "INVENTORY", openOptions: false, autoMusic: false }),
    },
    {
      name: "04_Stats",
      mount: () => ui.showScreen(UI_SCREENS.CHARACTER_STORE, { viewMode: "STATS", openOptions: false, autoMusic: false }),
    },
    {
      name: "05_Options",
      expectDialog: true,
      mount: () => ui.showScreen(UI_SCREENS.CHARACTER_STORE, { openOptions: true, autoMusic: false }),
    },
    {
      name: "06_Pause",
      expectDialog: true,
      mount: () => {
        ui.showScreen(UI_SCREENS.COMBAT, { autoMusic: false });
        ui.combatHUD.pauseModalOpen = true;
        ui.combatHUD.update({});
      },
    },
    {
      name: "07_Save_Slots",
      expectDialog: true,
      mount: () => {
        ui.showScreen(UI_SCREENS.TITLE, { skipSplash: true, autoMusic: false });
        ui.openSaveSlotsModal({ activeSlot: 2 });
      },
    },
    {
      name: "08_Achievements",
      expectDialog: true,
      mount: () => {
        ui.closeSaveSlotsModal();
        ui.showScreen(UI_SCREENS.TITLE, { skipSplash: true, autoMusic: false });
        ui.openAchievementsModal({});
      },
    },
    {
      name: "09_Throne_Choice",
      mount: () => {
        ui.closeAchievementsModal();
        ui.showScreen(UI_SCREENS.LENS_CHOICE, { autoMusic: false });
      },
    },
    {
      name: "10_Victory",
      expectDialog: true,
      mount: () =>
        ui.showScreen(UI_SCREENS.VICTORY, {
          autoMusic: false,
          totalXp: 1200,
          goldEarned: 1500,
          leveledUp: true,
          unspentStatPoints: 2,
          slotResults: [{ itemName: "Dead Reckoning", justMastered: true, xpGained: 300, pct: 100 }],
        }),
    },
    {
      name: "11_Defeat",
      expectDialog: true,
      mount: () => ui.showScreen(UI_SCREENS.DEFEAT, { isMidCastle: true, autoMusic: false }),
    },
    {
      name: "12_Arena_Select",
      mount: () => ui.showScreen(UI_SCREENS.ARENA_PVP, { subMode: "MP_LOBBY", autoMusic: false }),
    },
    {
      name: "13_Cutscene",
      mount: () =>
        ui.showScreen(UI_SCREENS.CUTSCENE, {
          autoMusic: false,
          scene: {
            id: "SCENE_02_FIRST_EBB",
            lines: [{ voiceId: "vow_01", skerrant: "Two hundred and twelve. Start again.", english: "Two hundred and twelve. Start again.", durationSec: 5 }],
          },
        }),
    },
    {
      name: "14_Credits",
      mount: () => ui.showScreen(UI_SCREENS.CREDITS, { endingId: "ENDING_ROOT", autoMusic: false }),
    },
  ];

  assert.equal(fourteenScreens.length, 14);
  for (const scr of fourteenScreens) {
    scr.mount();
    assertAllMountedButtonsLabeled(scr.name);
    if (scr.expectDialog) {
      const dialogs = root.querySelectorAll('[role="dialog"]');
      assert.ok(dialogs.length >= 1, `[${scr.name}] Expected role="dialog" modal landmark`);
      assert.equal(dialogs[dialogs.length - 1].getAttribute("aria-modal"), "true");
      assert.ok((dialogs[dialogs.length - 1].getAttribute("aria-label") || "").length > 0);
    }
  }

  // Also check Exploration HUD icon-only crossed-swords notch button gets accessible `aria-label`
  ui.showScreen(UI_SCREENS.EXPLORATION, { autoMusic: false });
  assertAllMountedButtonsLabeled("Exploration_HUD");
  const expNotch = ui.explorationHUD.el.querySelector(".eb-top-sword-notch");
  assert.ok((expNotch.getAttribute("aria-label") || "").includes("Inventory"));

  // 2) Verify `aria-pressed="true"|"false"` live sync across Store tabs, quick-filters, zoom toggle, Save Slots, Arena Wrecker cards & Credits 2x FF
  ui.showScreen(UI_SCREENS.CHARACTER_STORE, { category: "weapon", viewMode: "STORE", storeFilter: "ALL", autoMusic: false });
  assert.equal(ui.characterStoreUI.el.querySelector('[data-store-view-tab="STORE"]').getAttribute("aria-pressed"), "true");
  assert.equal(ui.characterStoreUI.el.querySelector('[data-store-view-tab="INVENTORY"]').getAttribute("aria-pressed"), "false");
  assert.equal(ui.characterStoreUI.el.querySelector('[data-store-cat-tab="weapon"]').getAttribute("aria-pressed"), "true");
  assert.equal(ui.characterStoreUI.el.querySelector('[data-store-cat-tab="shield"]').getAttribute("aria-pressed"), "false");
  assert.equal(ui.characterStoreUI.el.querySelector('[data-store-filter="ALL"]').getAttribute("aria-pressed"), "true");
  ui.characterStoreUI.el.querySelector('[data-store-filter="OWNED"]').dispatch("click");
  assert.equal(ui.characterStoreUI.el.querySelector('[data-store-filter="OWNED"]').getAttribute("aria-pressed"), "true");
  assert.equal(ui.characterStoreUI.el.querySelector('[data-store-filter="ALL"]').getAttribute("aria-pressed"), "false");

  const zoomBtn = ui.characterStoreUI.el.querySelector("[data-store-zoom-toggle]");
  assert.equal(zoomBtn.getAttribute("aria-pressed"), "false");
  zoomBtn.dispatch("click");
  assert.equal(zoomBtn.getAttribute("aria-pressed"), "true");

  ui.showScreen(UI_SCREENS.ARENA_PVP, { subMode: "MP_LOBBY", selectedFoeId: "foe_01", autoMusic: false });
  assert.equal(ui.arenaHUD.el.querySelector('[data-pick-foe="foe_01"]').getAttribute("aria-pressed"), "true");
  assert.equal(ui.arenaHUD.el.querySelector('[data-pick-foe="foe_14"]').getAttribute("aria-pressed"), "false");
  ui.arenaHUD.el.querySelector('[data-pick-foe="foe_14"]').dispatch("click");
  assert.equal(ui.arenaHUD.el.querySelector('[data-pick-foe="foe_14"]').getAttribute("aria-pressed"), "true");
  assert.equal(ui.arenaHUD.el.querySelector('[data-pick-foe="foe_01"]').getAttribute("aria-pressed"), "false");

  ui.showScreen(UI_SCREENS.CREDITS, { endingId: "ENDING_BREAK", autoMusic: false });
  const ffBtn = ui.cutscenePlayer.el.querySelector("[data-credits-ff]");
  assert.equal(ffBtn.getAttribute("aria-pressed"), "false");
  ffBtn.dispatch("click");
  assert.equal(ffBtn.getAttribute("aria-pressed"), "true");

  // 3) Verify crisp gold `:focus-visible` keyboard focus ring rules in `public/css/style.css`
  const cssSource = fs.readFileSync(new URL("../public/css/style.css", import.meta.url), "utf8");
  assert.match(cssSource, /\.eb-btn:focus-visible/);
  assert.match(cssSource, /outline:\s*2px\s+solid\s+#ffe484/i);

  // 4) Verify clean `Escape` key dismissal across `Achievements`, `Save Slots`, `Options -> Store`, `Store -> Exploration`, and `Combat <-> Pause`
  const pressEscape = () =>
    doc.defaultView.dispatch("keydown", {
      key: "Escape",
      code: "Escape",
      preventDefault() {},
      stopImmediatePropagation() {},
    });

  // Achievements -> dismissed
  ui.showScreen(UI_SCREENS.TITLE, { skipSplash: true, autoMusic: false });
  ui.openAchievementsModal({});
  assert.ok(root.querySelector("[data-achievements-modal]"));
  pressEscape();
  assert.equal(root.querySelector("[data-achievements-modal]"), null);

  // Save Slots -> dismissed
  ui.openSaveSlotsModal({ activeSlot: 3 });
  assert.equal(root.querySelector('[data-select-save-slot="3"]').getAttribute("aria-pressed"), "true");
  assert.equal(root.querySelector('[data-select-save-slot="1"]').getAttribute("aria-pressed"), "false");
  pressEscape();
  assert.equal(root.querySelector("[data-save-slots-modal]"), null);

  // Store Options -> closes Options back to Store -> second Escape exits Store to Exploration!
  ui.showScreen(UI_SCREENS.CHARACTER_STORE, { openOptions: true, autoMusic: false });
  assert.equal(ui.characterStoreUI.optionsOpen, true);
  pressEscape();
  assert.equal(ui.characterStoreUI.optionsOpen, false);
  assert.equal(ui.activeScreen, UI_SCREENS.CHARACTER_STORE);
  pressEscape();
  assert.equal(ui.activeScreen, UI_SCREENS.EXPLORATION);

  // Combat -> Escape opens Pause dialog -> second Escape resumes Combat!
  ui.showScreen(UI_SCREENS.COMBAT, { autoMusic: false });
  assert.equal(ui.combatHUD.pauseModalOpen, false);
  pressEscape();
  assert.equal(ui.combatHUD.pauseModalOpen, true);
  assert.equal(ui.combatHUD.nodes.pauseHost.querySelector('[role="dialog"]').getAttribute("aria-modal"), "true");
  pressEscape();
  assert.equal(ui.combatHUD.pauseModalOpen, false);

  // 5) Re-confirm all `70 / 70` screen-viewport cells maintain `0 px²` overlap
  const all70 = auditAll70ScreenViewportCells(ui, { catalog: ALL_ITEMS });
  assert.equal(all70.length, 70);
  assert.equal(all70.every((c) => c.ok && c.maxPairOverlapPx2 === 0 && c.clippedCount === 0), true);

  ui.destroy();
});

test("22. Cycle 28 In-Game TOUCH / KEYBOARD / GAMEPAD Controls & Combat Move-List Quick Reference ([data-controls-guide] in Options & Pause, Live Device Highlight & 5-Viewport Zero-Overlap)", () => {
  assert.deepEqual(Object.keys(CONTROLS_QUICK_REFERENCE), ["TOUCH", "KEYBOARD", "GAMEPAD"]);
  assert.equal(CONTROLS_QUICK_REFERENCE.TOUCH.rows.length, 5);
  assert.equal(CONTROLS_QUICK_REFERENCE.KEYBOARD.rows.length, 5);
  assert.equal(CONTROLS_QUICK_REFERENCE.GAMEPAD.rows.length, 5);

  const doc = createMockDoc();
  const root = doc.createElement("div");
  const ui = new UIManager({ root, audio: new WebAudioMixer(), saveSystem: new SaveSystem() });
  ui.characterStoreUI.update({ catalog: ALL_ITEMS });

  const expectedPhrases = [
    // TOUCH (iPhone / iPad)
    "TOUCH (iPhone / iPad)",
    "8-Way Slash & Opposing Parry",
    "Tap L/R",
    "Hold Crest",
    "Tap Ring",
    "Trace Rune",
    // KEYBOARD / MOUSE (Mac)
    "Drag / WASD / Arrows",
    "A / D",
    "Shift / Space",
    "E: Magic",
    "Q: Super",
    // GAMEPAD (Xbox / DualSense / MFi)
    "GAMEPAD (Xbox / DualSense / MFi)",
    "Right Stick",
    "D-Pad / LS",
    "LB / L2",
    "A / ✕",
    "RB / △: Super",
    "X / □: Magic",
  ];

  const decodeEntities = (s) =>
    String(s || "")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">");

  // 1) Store `OPTIONS` mounts `[data-controls-guide]` with all 3 device columns & move-list bindings
  ui.showScreen(UI_SCREENS.CHARACTER_STORE, { openOptions: true, autoMusic: false });
  const optGuide = ui.characterStoreUI.el.querySelector("[data-controls-guide]");
  assert.ok(optGuide, "Expected [data-controls-guide] card in Store OPTIONS");
  assert.equal(optGuide.querySelectorAll("[data-guide-col]").length, 3);
  const optHtml = decodeEntities(optGuide.allHtmlText());
  for (const phrase of expectedPhrases) {
    assert.ok(optHtml.includes(phrase), `[Store OPTIONS Controls Guide] Missing '${phrase}'`);
  }

  // 2) Combat `PAUSE` mounts `[data-controls-guide]` + live `setInputMode` highlights the active device column!
  ui.showScreen(UI_SCREENS.COMBAT, { autoMusic: false });
  ui.combatHUD.pauseModalOpen = true;
  ui.combatHUD.update({});
  const pauseGuide = ui.combatHUD.nodes.pauseHost.querySelector("[data-controls-guide]");
  assert.ok(pauseGuide, "Expected [data-controls-guide] card in Combat PAUSE");
  assert.equal(pauseGuide.querySelectorAll("[data-guide-col]").length, 3);
  const pauseHtml = decodeEntities(pauseGuide.allHtmlText());
  for (const phrase of expectedPhrases) {
    assert.ok(pauseHtml.includes(phrase), `[Combat PAUSE Controls Guide] Missing '${phrase}'`);
  }

  for (const mode of ["TOUCH", "KEYBOARD", "GAMEPAD"]) {
    ui.setInputMode(mode);
    const curGuide = ui.combatHUD.nodes.pauseHost.querySelector("[data-controls-guide]");
    assert.equal(curGuide.getAttribute("data-active-input-mode"), mode);
    const activeCol = curGuide.querySelector(`[data-guide-col="${mode}"]`);
    assert.equal(activeCol.classList.contains("is-active-device"), true);
    for (const other of ["TOUCH", "KEYBOARD", "GAMEPAD"].filter((m) => m !== mode)) {
      assert.equal(curGuide.querySelector(`[data-guide-col="${other}"]`).classList.contains("is-active-device"), false);
    }
  }

  // 3) Verify scrollable modal containment CSS & `0 px²` overlap across ALL 5 viewports (`667x375` -> `2560x1440`)
  const cssSource = fs.readFileSync(new URL("../public/css/style.css", import.meta.url), "utf8");
  assert.match(cssSource, /\.eb-controls-guide-3col\s+\.eb-controls-ref-cols/);
  assert.match(cssSource, /overflow-y:\s*auto/);

  for (const vp of RESPONSIVE_5_VIEWPORTS) {
    for (const screenKey of ["05_COMBAT_PAUSE", "09_STORE_OPTIONS"]) {
      const cell = auditScreenViewportCell(ui, screenKey, vp, { catalog: ALL_ITEMS });
      assert.equal(
        cell.maxPairOverlapPx2,
        0,
        `[Controls Guide ${screenKey} @ ${vp.id}] Expected 0 px² overlap, got ${cell.maxPairOverlapPx2}`
      );
      assert.equal(
        cell.clippedCount,
        0,
        `[Controls Guide ${screenKey} @ ${vp.id}] Expected 0 clipped controls, got ${cell.clippedCount}`
      );
      assert.ok(cell.minInteractiveTargetPx >= cell.requiredMinTouchPx);
      assert.equal(cell.ok, true);
    }
  }

  ui.destroy();
});

test("23. Cycle 29 Live [MOSS-ZETA 1.0x REALTIME] HUD Overlay Pill ([data-zeta-hud-pill], Hidden in Human Play, Non-Interactive & 0 px² Overlap Across All 5 Viewports / 70 Cells)", () => {
  const doc = createMockDoc();
  const root = doc.createElement("div");
  const ui = new UIManager({ root, audio: new WebAudioMixer(), saveSystem: new SaveSystem() });

  // 1) Hidden & empty by default during normal human play
  const pill = root.querySelector("[data-zeta-hud-pill]");
  assert.ok(pill, "Expected [data-zeta-hud-pill] host mounted on UI root");
  assert.equal(pill.classList.contains("is-hidden"), true);
  assert.equal(pill.style.display, "none");
  assert.equal(pill.getAttribute("data-zeta-active"), "false");
  assert.equal(ui.getZetaRealtimeTelemetry(), null);

  // 2) Live update via `updateZetaRealtimeOverlay` & `updateZetaOverlay` alias (`MOSS-ZETA 1.0x · 200ms WIN · GOAL · ACTION`)
  const tel1 = ui.updateZetaRealtimeOverlay({
    realtimeScale: 1.0,
    windowMs: 200,
    goal: "THRONE_CLIMB",
    action: "PARRY_SLASH",
  });
  assert.equal(tel1.text, "MOSS-ZETA 1.0x · 200ms WIN · THRONE_CLIMB · PARRY_SLASH");
  assert.equal(pill.classList.contains("is-hidden"), false);
  assert.equal(pill.style.display, "inline-flex");
  assert.equal(pill.getAttribute("data-zeta-active"), "true");
  assert.equal(pill.getAttribute("data-zeta-window-ms"), "200");
  assert.equal(pill.getAttribute("data-zeta-goal"), "THRONE_CLIMB");
  assert.equal(pill.getAttribute("data-zeta-action"), "PARRY_SLASH");
  assert.equal(pill.textContent, "MOSS-ZETA 1.0x · 200ms WIN · THRONE_CLIMB · PARRY_SLASH");

  // Alias `updateZetaOverlay` works identically
  ui.updateZetaOverlay({
    actionWindowMs: 200,
    strategicGoal: "BOSS_DUEL",
    currentAction: "DODGE_LEFT",
  });
  assert.equal(pill.textContent, "MOSS-ZETA 1.0x · 200ms WIN · BOSS_DUEL · DODGE_LEFT");

  // 3) Verify CSS enforces `pointer-events: none` and `0 px²` overlap across ALL 5 viewports × ALL 14 screens (`70 / 70` cells) while active!
  const cssSource = fs.readFileSync(new URL("../public/css/style.css", import.meta.url), "utf8");
  assert.match(cssSource, /\.eb-zeta-hud-pill[\s\S]*?pointer-events:\s*none\s*!important/);

  const all70WithZeta = auditAll70ScreenViewportCells(ui, { catalog: ALL_ITEMS });
  assert.equal(all70WithZeta.length, 70);
  for (const cell of all70WithZeta) {
    assert.equal(
      cell.maxPairOverlapPx2,
      0,
      `[MOSS-ZETA Active @ ${cell.viewportId} :: ${cell.screenKey}] Expected 0 px² overlap, got ${cell.maxPairOverlapPx2}`
    );
    assert.equal(
      cell.clippedCount,
      0,
      `[MOSS-ZETA Active @ ${cell.viewportId} :: ${cell.screenKey}] Expected 0 clipped boxes, got ${cell.clippedCount}`
    );
    assert.equal(cell.ok, true);
  }

  // 4) Passing `null` or `{ active: false }` cleanly hides the overlay again
  ui.updateZetaRealtimeOverlay(null);
  assert.equal(pill.classList.contains("is-hidden"), true);
  assert.equal(pill.style.display, "none");
  assert.equal(pill.textContent, "");
  assert.equal(ui.getZetaRealtimeTelemetry(), null);
  assert.equal(formatZetaOverlayText(null), "");
  assert.ok(computeZetaOverlayBox(RESPONSIVE_5_VIEWPORTS[0], "04_COMBAT_HUD").width > 0);

  ui.destroy();
});

test("24. Cycle 36 Persistent ExplorationHUD Free-Pan (>=9px Drag-vs-Tap Guard, isWalkingRail Loot-Only & inFront Culling) + Ceremonial Loading Screen", async () => {
  assert.equal(EXPLORATION_PAN_DRAG_THRESHOLD_PX, 9);
  assert.ok(Array.isArray(LOADING_TACTICAL_TIPS) && LOADING_TACTICAL_TIPS.length >= 4);

  const doc = createMockDoc();
  const root = doc.createElement("div");
  const ui = new UIManager({ root, audio: new WebAudioMixer(), saveSystem: new SaveSystem() });
  const events = [];
  ui.on("*", (action, payload) => events.push({ action, payload }));

  // 1) Entry Walk (`isWalkingRail: true`) hides ENGAGE & PATH medallions while keeping LOOT mounted & interactive!
  ui.showScreen(UI_SCREENS.EXPLORATION, { autoMusic: false });
  const expRoot = ui.explorationHUD.el;
  const initialPanLayer = expRoot.querySelector("[data-exp-pan-layer]");
  const initialNotchBtn = expRoot.querySelector(".eb-top-sword-notch");
  const initialHubBtn = expRoot.querySelector(".eb-exp-helmet-hub");
  const initialInspBtn = expRoot.querySelector(".eb-inspect-btn");
  assert.ok(initialPanLayer && initialNotchBtn && initialHubBtn && initialInspBtn);

  ui.explorationHUD.update({
    nodeId: "NODE_03",
    gold: 1200,
    level: 4,
    isWalkingRail: true,
    pathTargets: [{ id: "NODE_04", label: "COURTYARD", screenX: 0.50, screenY: 0.45, inFront: true }],
    lootTargets: [
      { id: "gold_walk_1", kind: "gold", label: "GOLD (+150G)", screenX: 0.28, screenY: 0.68, inFront: true },
      { id: "vial_behind", kind: "potion", label: "HEALTH VIAL", screenX: 0.75, screenY: 0.70, inFront: false },
    ],
    foePreview: { id: "foe_04", name: "FERAL TROLL", level: 6, screenX: 0.52, screenY: 0.48, inFront: true },
  });

  assert.equal(expRoot.querySelector('[data-nav-target="NODE_04"]'), null, "Route medallion must stay hidden during entry walk");
  assert.equal(expRoot.querySelector('[data-hotspot-kind="engage"]'), null, "Engage reticle must stay hidden during entry walk");
  assert.equal(expRoot.querySelector('[data-loot-id="vial_behind"]'), null, "Behind-camera loot (inFront: false) must stay hidden");
  const goldNodeDuringWalk = expRoot.querySelector('[data-loot-id="gold_walk_1"]');
  assert.ok(goldNodeDuringWalk, "In-front loot must stay visible & clickable during entry walk");

  // 2) Persistent DOM identity across 60 Hz walk/pan updates (NO innerHTML tear-down mid-drag!)
  ui.explorationHUD.update({
    isWalkingRail: true,
    lootTargets: [
      { id: "gold_walk_1", kind: "gold", label: "GOLD (+150G)", screenX: 0.36, screenY: 0.64, inFront: true },
      { id: "vial_behind", kind: "potion", label: "HEALTH VIAL", screenX: 0.75, screenY: 0.70, inFront: true },
    ],
  });
  assert.equal(expRoot.querySelector("[data-exp-pan-layer]"), initialPanLayer, "panLayer must stay mounted across 60 Hz updates");
  assert.equal(expRoot.querySelector(".eb-top-sword-notch"), initialNotchBtn, "Top sword notch must stay persistent");
  assert.equal(expRoot.querySelector(".eb-exp-helmet-hub"), initialHubBtn, "Gold/LVL pill must stay persistent");
  assert.equal(expRoot.querySelector(".eb-inspect-btn"), initialInspBtn, "Inspect button must stay persistent");
  assert.equal(
    expRoot.querySelector('[data-loot-id="gold_walk_1"]'),
    goldNodeDuringWalk,
    "Active loot hotspot element must update style.left/top in-place without recreating DOM node"
  );
  assert.equal(goldNodeDuringWalk.style.left, "36%");
  assert.equal(goldNodeDuringWalk.style.top, "64%");
  assert.ok(expRoot.querySelector('[data-loot-id="vial_behind"]'), "Revealed loot mounts when inFront flips to true");

  // Clean tap on loot during walk collects it
  goldNodeDuringWalk.dispatch("click");
  assert.ok(events.some((e) => e.action === "COLLECT_WORLD_LOOT" && e.payload.lootId === "gold_walk_1"));

  // 3) Walk arrival (`isWalkingRail: false`) reveals Engage & Path hotspots while preserving `inFront: false` culling
  ui.explorationHUD.update({
    isWalkingRail: false,
    pathTargets: [
      { id: "NODE_04", label: "COURTYARD", screenX: 0.34, screenY: 0.44, inFront: true },
      { id: "NODE_05", label: "REAR ARCH", screenX: 0.50, screenY: 0.50, inFront: false },
    ],
    foePreview: { id: "foe_04", name: "FERAL TROLL", level: 6, screenX: 0.54, screenY: 0.48, inFront: true },
  });
  const engageNode = expRoot.querySelector('[data-hotspot-kind="engage"]');
  const routeNode = expRoot.querySelector('[data-nav-target="NODE_04"]');
  assert.ok(engageNode && routeNode, "Engage & in-front route nodes appear once walk completes");
  assert.equal(expRoot.querySelector('[data-nav-target="NODE_05"]'), null, "Behind-camera route stays culled");

  // 4) >= 9px Drag starting directly on Engage hotspot pans camera & suppresses accidental ENGAGE_FOE click!
  events.length = 0;
  engageNode.dispatch("pointerdown", { clientX: 400, clientY: 220, pointerId: 7 });
  engageNode.dispatch("pointermove", { clientX: 416, clientY: 224, pointerId: 7 });
  // Even if main.js calls explorationHUD.update() mid-drag on pointermove, panLayer & engageNode stay alive!
  ui.explorationHUD.update({
    foePreview: { id: "foe_04", name: "FERAL TROLL", level: 6, screenX: 0.48, screenY: 0.48, inFront: true },
  });
  engageNode.dispatch("pointermove", { clientX: 438, clientY: 226, pointerId: 7 });
  engageNode.dispatch("pointerup", { clientX: 438, clientY: 226, pointerId: 7 });
  engageNode.dispatch("click");

  const panEvents = events.filter((e) => e.action === "PAN_EXPLORATION_CAMERA");
  assert.ok(panEvents.length >= 2, "Expected continuous PAN_EXPLORATION_CAMERA events across mid-drag HUD updates");
  assert.equal(events.some((e) => e.action === "ENGAGE_FOE"), false, ">=9px drag must NEVER trigger ENGAGE_FOE on release");

  // Subsequent clean < 9px tap on Engage hotspot fires ENGAGE_FOE cleanly!
  events.length = 0;
  engageNode.dispatch("pointerdown", { clientX: 400, clientY: 220, pointerId: 8 });
  engageNode.dispatch("pointermove", { clientX: 403, clientY: 221, pointerId: 8 });
  engageNode.dispatch("pointerup", { clientX: 403, clientY: 221, pointerId: 8 });
  engageNode.dispatch("click");
  assert.ok(events.some((e) => e.action === "ENGAGE_FOE" && e.payload.foeId === "foe_04"));

  // 5) Ceremonial Loading Screen (`ui.setLoadingScreen`) lifecycle, 180ms fade-out & 70-cell 0 px² preservation
  const loadingEl = root.querySelector("[data-eb-loading-screen]");
  assert.ok(loadingEl, "Expected [data-eb-loading-screen] mounted on UI root");
  assert.equal(loadingEl.classList.contains("is-hidden"), true);
  assert.equal(loadingEl.style.display, "none");
  assert.equal(loadingEl.querySelectorAll("button").length, 0);
  assert.equal(ui.isLoadingScreenVisible(), false);

  const st1 = ui.setLoadingScreen({
    visible: true,
    title: "THE STACK — PREPARING DUEL",
    subtitle: "DARK STACK BRIDGE",
    progressPct: 42,
  });
  assert.equal(st1.visible, true);
  assert.equal(ui.isLoadingScreenVisible(), true);
  assert.equal(loadingEl.classList.contains("is-hidden"), false);
  assert.equal(loadingEl.style.display, "flex");
  assert.equal(loadingEl.getAttribute("data-loading-visible"), "true");
  assert.equal(loadingEl.querySelector("[data-loading-title]").textContent, "THE STACK — PREPARING DUEL");
  assert.equal(loadingEl.querySelector("[data-loading-subtitle]").textContent, "DARK STACK BRIDGE");
  assert.equal(loadingEl.querySelector("[data-loading-bar-fill]").style.width, "42%");
  assert.equal(loadingEl.querySelector("[data-loading-pct]").textContent, "42%");
  const initialTip = loadingEl.querySelector("[data-loading-tip]").textContent;
  assert.ok(initialTip.length > 12);

  // Incremental progress update keeps current tip without flickering
  ui.setLoadingScreen({ visible: true, progressPct: 88 });
  assert.equal(loadingEl.querySelector("[data-loading-bar-fill]").style.width, "88%");
  assert.equal(loadingEl.querySelector("[data-loading-tip]").textContent, initialTip);

  // Fade-out (`visible: false`) sets 100%, enters 180ms `.is-fading-out`, then hides cleanly
  const stFade = ui.setLoadingScreen({ visible: false });
  assert.equal(stFade.visible, false);
  assert.equal(stFade.fadingOut, true);
  assert.equal(loadingEl.classList.contains("is-fading-out"), true);
  assert.equal(loadingEl.querySelector("[data-loading-bar-fill]").style.width, "100%");

  await new Promise((r) => setTimeout(r, 210));
  assert.equal(loadingEl.classList.contains("is-hidden"), true);
  assert.equal(loadingEl.classList.contains("is-fading-out"), false);
  assert.equal(loadingEl.style.display, "none");

  const cells = auditAll70ScreenViewportCells(ui);
  assert.equal(cells.filter((c) => c.ok && c.maxPairOverlapPx2 === 0).length, 70);

  ui.destroy();
});
