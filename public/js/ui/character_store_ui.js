/**
 * Infinity Blade (2010, v1.0-v1.4) — Screen 05: 1:1 Full-Bleed 3D Inventory / Store / Stats UI
 * Matched directly to live 2010 gameplay footage (step_315_shot_2_char_1345s.png):
 * - Full-bleed transparent right 58% stage showing waist-up 3D Siris (360° drag-rotatable!)
 * - Left 42% translucent horizontal-scanline INVENTORY / STORE / STATS column with
 *   vertical 3D-depth floating item carousel & bottom-left glowing `∞` filter bar
 * - Top-right `$Gold` readout, large circular glowing sapphire `✓` Equip / `$` Buy medallion,
 *   glowing ice-blue `MASTERED` / XP banner, dark stat pills (`FIRE 1`, `+2`, `LifeDrop+`),
 *   single-line `MASTER NOW`, and brushed bronze `COMPARE` / `CHARACTER` toggle!
 */

import {
  buildSaveBackupRowHTML,
  bindSaveBackupControls,
  buildLanPlayCardHTML,
  bindLanPlayControls,
} from "./title_options_ui.js";
import {
  SPELL_GLYPH_LABELS,
  normalizeColorblindMode,
  normalizeReducedMotionScale,
  normalizeSubtitleSize,
  resolveColorblindPalette,
} from "./combat_hud.js";
import { deviceAssetStore } from "../engine/device_asset_store.js";

export const ELEMENT_BADGE_META = Object.freeze({
  fire: { icon: "🔥", label: "FIRE", cls: "is-elem-fire" },
  ice: { icon: "❄️", label: "ICE", cls: "is-elem-ice" },
  shock: { icon: "⚡", label: "SHOCK", cls: "is-elem-shock" },
  poison: { icon: "☠️", label: "POISON", cls: "is-elem-poison" },
  light: { icon: "✨", label: "LIGHT", cls: "is-elem-light" },
  dark: { icon: "🌑", label: "DARK", cls: "is-elem-dark" },
  drain: { icon: "🩸", label: "DRAIN", cls: "is-elem-drain" },
  heal: { icon: "💚", label: "HEAL", cls: "is-elem-heal" },
  shield: { icon: "🛡️", label: "SHIELD", cls: "is-elem-shield" },
});

export const STORE_CATEGORIES = Object.freeze([
  { id: "all", label: "All" },
  { id: "weapon", label: "Blades" },
  { id: "shield", label: "Shields" },
  { id: "helmet", label: "Helms" },
  { id: "armor", label: "Armor" },
  { id: "ring", label: "Rings" },
]);

export const STORE_QUICK_FILTERS = Object.freeze(["ALL", "OWNED", "UNMASTERED", "ELEMENTAL"]);

export function normalizeStoreQuickFilter(mode) {
  const raw = String(mode || "ALL").trim().toUpperCase();
  return STORE_QUICK_FILTERS.includes(raw) ? raw : "ALL";
}

/**
 * Cycle 26: Filters category items by `ALL | OWNED | UNMASTERED | ELEMENTAL`.
 */
export function applyStoreQuickFilter(
  items = [],
  filterMode = "ALL",
  { ownedIds = [], masteryById = {}, ngPlusCycle = 0 } = {}
) {
  const norm = normalizeStoreQuickFilter(filterMode);
  if (!Array.isArray(items) || items.length === 0) return [];
  if (norm === "ALL") return items.slice();

  const ownedSet = ownedIds instanceof Set ? ownedIds : new Set(ownedIds || []);
  const reqTier = Math.max(1, Math.trunc(Number(ngPlusCycle) || 0) + 1);

  return items.filter((item) => {
    if (!item) return false;
    if (norm === "OWNED") {
      return ownedSet.has(item.id);
    }
    if (norm === "UNMASTERED") {
      const defaultTargetXp = item.baseMasteryXP ?? item.masteryXp ?? item.baseMasteryXp ?? 1000;
      const mInfo = masteryById?.[item.id] || { xp: 0, targetXp: defaultTargetXp, masteredLevel: 0 };
      const targetXp = mInfo.targetXp ?? defaultTargetXp;
      const isMastered =
        (Number(mInfo.masteredLevel) || 0) >= reqTier || Number(mInfo.xp || 0) >= targetXp;
      return !isMastered;
    }
    if (norm === "ELEMENTAL") {
      const rawElemType =
        item.element && typeof item.element === "object" ? item.element.type : item.element;
      const rawElemAmt =
        item.element && typeof item.element === "object" ? item.element.amount : item.elementAmount;
      const hasOffensiveElem = Boolean(rawElemType && (rawElemAmt === undefined || Number(rawElemAmt) > 0));
      const hasResistance =
        (Array.isArray(item.resistances) && item.resistances.length > 0) || Boolean(item.resistance);
      const hasSpells = Array.isArray(item.spells) && item.spells.length > 0;
      return hasOffensiveElem || hasResistance || hasSpells;
    }
    return true;
  });
}

/**
 * Cycle 11: Computes live per-stat comparison deltas (`+ATK`, `+HP`, `+SHD`, `+MAG`)
 * between `candidateItem` and `equippedItem` in the same slot.
 */
export function computeItemStatDeltas(candidateItem, equippedItem = null, { colorblindMode = "NONE" } = {}) {
  if (!candidateItem) return [];
  const cbMode = normalizeColorblindMode(colorblindMode);
  const cbPal = resolveColorblindPalette(cbMode);
  const cStats = candidateItem.stats || candidateItem;
  const eStats = equippedItem ? (equippedItem.stats || equippedItem) : {};
  const defs = [
    { key: "attack", label: "ATK" },
    { key: "health", label: "HP" },
    { key: "shield", label: "SHD" },
    { key: "magic", label: "MAG" },
  ];
  const out = [];
  for (const { key, label } of defs) {
    const cv = Number(cStats?.[key] || 0);
    const ev = Number(eStats?.[key] || 0);
    if (cv === 0 && ev === 0) continue;
    const diff = cv - ev;
    const cls = diff > 0 ? "is-pos" : diff < 0 ? "is-neg" : "is-even";
    const baseText = diff > 0 ? `+${diff} ${label}` : diff < 0 ? `${diff} ${label}` : `=0 ${label}`;
    if (cbMode === "NONE") {
      out.push({ key, label, diff, cls, text: baseText });
    } else {
      const symbol = diff > 0 ? cbPal.posSymbol || "▲" : diff < 0 ? cbPal.negSymbol || "▼" : "◆";
      const color = diff > 0 ? cbPal.posDelta : diff < 0 ? cbPal.negDelta : "#cbd5e1";
      out.push({ key, label, diff, cls, symbol, color, text: `${symbol} ${baseText}` });
    }
  }
  if (out.length === 0) {
    if (cbMode === "NONE") {
      out.push({ key: "stats", label: "STATS", diff: 0, cls: "is-even", text: "=0 STATS" });
    } else {
      out.push({
        key: "stats",
        label: "STATS",
        diff: 0,
        cls: "is-even",
        symbol: "◆",
        color: "#cbd5e1",
        text: "◆ =0 STATS",
      });
    }
  }
  return out;
}

export function computeRespecGoldCost(respecCount = 0) {
  return 100000 * Math.pow(2, Math.max(0, Math.trunc(Number(respecCount) || 0)));
}

export function computeStorePotionPrice(ngPlusCycle = 0, potionType = "full") {
  const base = potionType === "small" ? 150 : 500;
  return Math.round(base * Math.pow(1.25, Math.max(0, Math.trunc(Number(ngPlusCycle) || 0))));
}

/**
 * Cycle 25: Normalizes `careerStats` (with clean zero/derived fallbacks when omitted)
 * into a 6-cell Lifetime Bloodline Career Chronicle with WCAG AA Okabe-Ito colorblind safety.
 */
export function formatCareerChronicle(careerStats = null, opts = {}) {
  const cs = careerStats && typeof careerStats === "object" ? careerStats : {};
  const cbMode = normalizeColorblindMode(opts.colorblindMode ?? cs.colorblindMode ?? "NONE");
  const cbPal = resolveColorblindPalette(cbMode);

  const titansSlain = Math.max(
    0,
    Math.trunc(Number(cs.titansSlain ?? cs.enemiesDefeated ?? opts.titansSlain ?? 0) || 0)
  );
  const flawlessDuels = Math.max(
    0,
    Math.trunc(Number(cs.flawlessVictories ?? cs.flawlessDuels ?? opts.flawlessVictories ?? 0) || 0)
  );
  const highestComboChain = Math.max(
    0,
    Math.trunc(Number(cs.highestComboChain ?? cs.maxComboChain ?? opts.highestComboChain ?? 0) || 0)
  );

  const totalItems = Math.max(1, Math.trunc(Number(cs.totalItems ?? opts.totalItems ?? 146) || 146));
  let itemsMastered = null;
  if (
    cs.itemsMastered !== undefined ||
    cs.itemsMasteredCount !== undefined ||
    cs.masteredCount !== undefined
  ) {
    itemsMastered = Math.trunc(
      Number(cs.itemsMastered ?? cs.itemsMasteredCount ?? cs.masteredCount) || 0
    );
  } else if (opts.masteryById && typeof opts.masteryById === "object") {
    let cnt = 0;
    for (const rec of Object.values(opts.masteryById)) {
      if (!rec || typeof rec !== "object") continue;
      const tXp = Number(rec.targetXp ?? 0);
      if ((Number(rec.masteredLevel) || 0) >= 1 || (tXp > 0 && Number(rec.xp || 0) >= tXp)) {
        cnt += 1;
      }
    }
    itemsMastered = cnt;
  } else {
    itemsMastered = 0;
  }
  itemsMastered = Math.max(0, Math.min(totalItems, itemsMastered));

  // Normalize endingsUnlocked (Array / Set / Object / booleans)
  const rawEndings = cs.endingsUnlocked ?? opts.endingsUnlocked ?? [];
  const endingTokens = new Set();
  if (Array.isArray(rawEndings) || rawEndings instanceof Set) {
    for (const tok of rawEndings) {
      const up = String(tok || "").trim().toUpperCase();
      if (up === "A" || up === "ENDING_A") endingTokens.add("A");
      if (up === "B" || up === "ENDING_B") endingTokens.add("B");
      if (up === "C" || up === "ENDING_C") endingTokens.add("C");
    }
  } else if (rawEndings && typeof rawEndings === "object") {
    for (const [k, v] of Object.entries(rawEndings)) {
      if (!v) continue;
      const up = String(k || "").trim().toUpperCase();
      if (up === "A" || up === "ENDING_A") endingTokens.add("A");
      if (up === "B" || up === "ENDING_B") endingTokens.add("B");
      if (up === "C" || up === "ENDING_C") endingTokens.add("C");
    }
  }
  const hasEndA = endingTokens.has("A");
  const hasEndB = endingTokens.has("B");
  const hasEndC = endingTokens.has("C");
  const endingsCount = (hasEndA ? 1 : 0) + (hasEndB ? 1 : 0) + (hasEndC ? 1 : 0);
  const endingsDisplay = `${hasEndA ? "A" : "—"} / ${hasEndB ? "B" : "—"} / ${hasEndC ? "C" : "—"}`;

  const survivorBestWave = Math.max(
    0,
    Math.trunc(Number(cs.survivorBestWave ?? cs.bestSurvivorWave ?? opts.survivorBestWave ?? 0) || 0)
  );

  const totalAchievements = Math.max(
    1,
    Math.trunc(Number(cs.totalAchievements ?? opts.totalAchievements ?? 15) || 15)
  );
  let achievementsUnlocked = 0;
  const rawAch =
    cs.achievementsUnlocked ??
    cs.achievementsUnlockedCount ??
    cs.unlockedAchievements ??
    opts.unlockedAchievements ??
    0;
  if (Array.isArray(rawAch)) achievementsUnlocked = rawAch.length;
  else if (rawAch instanceof Set) achievementsUnlocked = rawAch.size;
  else if (rawAch && typeof rawAch === "object") {
    achievementsUnlocked = Object.values(rawAch).filter(Boolean).length;
  } else {
    achievementsUnlocked = Math.trunc(Number(rawAch) || 0);
  }
  achievementsUnlocked = Math.max(0, Math.min(totalAchievements, achievementsUnlocked));

  const goldAccent = cbMode === "NONE" ? "#FFE28C" : (cbMode === "TRITANOPIA" ? "#FFE8F0" : "#F0E442");
  const cyanAccent = cbMode === "NONE" ? "#8CE4FF" : cbPal.playerHp;
  const completeAccent = cbMode === "NONE" ? "#8EFFBE" : cbPal.playerHp;
  const amberAccent = cbMode === "NONE" ? "#F4CB6E" : "#E69F00";

  const cells = [
    {
      key: "titans-slain",
      kicker: "TITANS SLAIN",
      value: titansSlain.toLocaleString("en-US"),
      summaryText: `TITANS SLAIN ${titansSlain.toLocaleString("en-US")}`,
      color: goldAccent,
    },
    {
      key: "flawless-duels",
      kicker: "FLAWLESS DUELS",
      value: flawlessDuels.toLocaleString("en-US"),
      summaryText: `FLAWLESS DUELS ${flawlessDuels.toLocaleString("en-US")}`,
      color: flawlessDuels > 0 ? goldAccent : cyanAccent,
    },
    {
      key: "items-mastered",
      kicker: "ITEMS MASTERED",
      value: `${itemsMastered} / ${totalItems}`,
      summaryText: `ITEMS MASTERED (${itemsMastered} / ${totalItems})`,
      color: itemsMastered >= totalItems ? completeAccent : cyanAccent,
    },
    {
      key: "endings",
      kicker: "ENDINGS (A / B / C)",
      value: endingsDisplay,
      summaryText: `ENDINGS (${endingsDisplay})`,
      color: endingsCount === 3 ? completeAccent : amberAccent,
    },
    {
      key: "survivor-best",
      kicker: "SURVIVOR BEST",
      value: `WAVE ${survivorBestWave}`,
      summaryText: `SURVIVOR BEST (WAVE ${survivorBestWave})`,
      color: cyanAccent,
    },
    {
      key: "achievements",
      kicker: "ACHIEVEMENTS",
      value: `${achievementsUnlocked} / ${totalAchievements}`,
      summaryText: `ACHIEVEMENTS (${achievementsUnlocked} / ${totalAchievements})`,
      color: achievementsUnlocked >= totalAchievements ? completeAccent : goldAccent,
    },
  ];

  return {
    colorblindMode: cbMode,
    titansSlain,
    flawlessDuels,
    highestComboChain,
    itemsMastered,
    totalItems,
    endingsUnlocked: [...endingTokens],
    endingsCount,
    endingsDisplay,
    survivorBestWave,
    achievementsUnlocked,
    totalAchievements,
    cells,
  };
}

export class CharacterStoreUI {
  constructor({ onAction = () => {}, audio = null } = {}) {
    this.onAction = onAction;
    this.audio = audio;
    this.el = null;
    this.activeCategory = "weapon";
    this.activeQuickFilter = "ALL"; // 'ALL' | 'OWNED' | 'UNMASTERED' | 'ELEMENTAL'
    this.viewMode = "STORE"; // 'INVENTORY' | 'STORE' | 'STATS'
    this.selectedItemId = null;
    this.optionsOpen = false;
    this._dragX = null;

    this.state = {
      bloodline: 1,
      ngPlusCycle: 0,
      level: 1,
      xpCurrent: 0,
      xpNextLevel: 500,
      gold: 0,
      potions: 1,
      playerHP: 600,
      playerMaxHP: 600,
      unspentStatPoints: 0,
      restatCount: 0,
      stats: { health: 2, attack: 10, shield: 10, magic: 10 },
      totalStats: { health: 10, attack: 14, shield: 19, magic: 10 },
      equipped: { weapon: "wpn_01", shield: "shd_01", helmet: "hlm_01", armor: "arm_01", ring: null },
      ownedIds: ["wpn_01", "shd_01", "hlm_01", "arm_01"],
      masteryById: {},
      catalog: [],
      activeSlot: 1,
      saveSlotsSummary: [
        { slot: 1, label: "Slot 1 — BL 1 • LVL 1" },
        { slot: 2, label: "Slot 2 — Empty" },
        { slot: 3, label: "Slot 3 — Empty" },
        { slot: 4, label: "Slot 4 — Empty" },
        { slot: 5, label: "Slot 5 — Empty" },
      ],
      musicVolume: 0.75,
      sfxVolume: 0.90,
      dodgeScale: 1.00,
      coachingHintsEnabled: true,
      colorblindMode: "NONE",
      reducedMotionScale: 1.0,
      subtitleSize: "STANDARD",
      careerStats: null,
      unlockedAchievements: null,
      storeZoomMode: "HERO",
      turntablePassthrough: true,
    };
  }

  mount(parent) {
    this.el = parent.ownerDocument.createElement("section");
    this.el.className = "ib-screen ib-store-screen turntable-passthrough is-hidden";
    this.el.dataset.screen = "CHARACTER_STORE";
    parent.appendChild(this.el);
    this._render();
    return this;
  }

  show({ category = null, openOptions = false, viewMode = null, storeFilter = null } = {}) {
    if (!this.el) return;
    if (category) this.activeCategory = category;
    if (viewMode) this.viewMode = viewMode;
    if (storeFilter !== null && storeFilter !== undefined) {
      this.activeQuickFilter = normalizeStoreQuickFilter(storeFilter);
    }
    this.optionsOpen = Boolean(openOptions);
    this.el.classList.remove("is-hidden");
    this._ensureSelectedItem();
    this._render();
  }

  setStoreFilter(filterMode = "ALL") {
    this.activeQuickFilter = normalizeStoreQuickFilter(filterMode);
    this._ensureSelectedItem();
    if (this.el && !this.el.classList.contains("is-hidden")) {
      this._render();
    }
    return this.activeQuickFilter;
  }

  getStoreFilter() {
    return this.activeQuickFilter || "ALL";
  }

  hide() {
    this.optionsOpen = false;
    if (this.el) this.el.classList.add("is-hidden");
  }

  update(patch = {}) {
    if (patch.storeZoomMode) {
      patch = {
        ...patch,
        storeZoomMode: patch.storeZoomMode === "FULL" || patch.storeZoomMode === "FULL_BODY" ? "FULL_BODY" : "HERO",
      };
    }
    if (patch.storeFilter !== undefined) {
      this.activeQuickFilter = normalizeStoreQuickFilter(patch.storeFilter);
    }
    Object.assign(this.state, patch);
    this._ensureSelectedItem();
    if (this.el && !this.el.classList.contains("is-hidden")) {
      this._render();
    }
  }

  _visibleItems() {
    const ownedSet = new Set(this.state.ownedIds || []);
    const qFilter = normalizeStoreQuickFilter(this.activeQuickFilter);
    let list = (this.state.catalog || []).filter((it) => {
      const cat = it.category || it.type || it.slot;
      if (this.activeCategory !== "all" && cat !== this.activeCategory) return false;
      if (this.viewMode === "INVENTORY" && qFilter === "ALL") return ownedSet.has(it.id);
      return true;
    });
    if (!list.length && this.viewMode === "INVENTORY" && qFilter === "ALL") {
      // Fallback to all items in category if player owns 0 rings yet (only under default ALL filter)
      list = (this.state.catalog || []).filter((it) => {
        const cat = it.category || it.type || it.slot;
        return this.activeCategory === "all" || cat === this.activeCategory;
      });
    }
    if (qFilter !== "ALL") {
      list = applyStoreQuickFilter(list, qFilter, {
        ownedIds: ownedSet,
        masteryById: this.state.masteryById,
        ngPlusCycle: this.state.ngPlusCycle || 0,
      });
    }
    return list.slice().sort((a, b) => {
      const ao = ownedSet.has(a.id) ? 0 : 1;
      const bo = ownedSet.has(b.id) ? 0 : 1;
      if (ao !== bo) return ao - bo;
      return (a.price ?? 0) - (b.price ?? 0);
    });
  }

  _ensureSelectedItem() {
    const items = this._visibleItems();
    if (!items.length) {
      this.selectedItemId = null;
      return;
    }
    if (!items.some((it) => it.id === this.selectedItemId)) {
      const eqCat = this.activeCategory === "all" ? "helmet" : this.activeCategory;
      const eqId = this.state.equipped?.[eqCat];
      this.selectedItemId = items.find((it) => it.id === eqId)?.id || items[0].id;
    }
  }

  _render() {
    if (!this.el) return;
    const doc = this.el.ownerDocument;
    this.el.innerHTML = "";

    const items = this._visibleItems();
    const selectedItem = items.find((it) => it.id === this.selectedItemId) || items[0] || null;

    this.el.append(
      this._buildLeftScanlineRail(doc, items),
      this._buildRightPortraitOverlay(doc, selectedItem)
    );

    if (this.optionsOpen) {
      this.el.appendChild(this._buildOptionsModal(doc));
    }
  }

  _buildLeftScanlineRail(doc, items) {
    const s = this.state;
    const rail = doc.createElement("div");
    rail.className = "ib-inv-left-rail";

    // 1. Header: Split $/✓ Medallion + INVENTORY / STORE / CHARACTER Title + Mode Pills
    const headerWrap = doc.createElement("div");
    headerWrap.style.cssText = "display:flex;flex-direction:column;gap:8px;";

    const topRow = doc.createElement("div");
    topRow.className = "ib-inv-header";

    const modeOrb = doc.createElement("button");
    modeOrb.type = "button";
    modeOrb.className = "ib-inv-mode-orb";
    modeOrb.title = "Switch Inventory / Store / Character Stats";
    modeOrb.setAttribute("aria-label", "Switch Inventory, Store, or Character Stats View");
    modeOrb.textContent = this.viewMode === "INVENTORY" ? "✓/$" : (this.viewMode === "STORE" ? "$/✓" : "⚔");
    modeOrb.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_tap");
      this.viewMode = this.viewMode === "STORE" ? "INVENTORY" : (this.viewMode === "INVENTORY" ? "STATS" : "STORE");
      this._ensureSelectedItem();
      this._render();
    });

    const titleEl = doc.createElement("div");
    titleEl.className = "ib-inv-title";
    titleEl.textContent = this.viewMode === "INVENTORY" ? "INVENTORY" : (this.viewMode === "STATS" ? "CHARACTER" : "STORE");

    topRow.append(modeOrb, titleEl);

    // Quick Mode Switcher Strip (INVENTORY | STORE | STATS + SP badge)
    const modeStrip = doc.createElement("div");
    modeStrip.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;";
    const modes = [
      { id: "INVENTORY", label: "INVENTORY" },
      { id: "STORE", label: "STORE" },
      { id: "STATS", label: s.unspentStatPoints > 0 ? `STATS (+${s.unspentStatPoints})` : "CHARACTER" },
    ];
    for (const m of modes) {
      const isModeActive = this.viewMode === m.id;
      const b = doc.createElement("button");
      b.type = "button";
      b.className = `ib-btn${isModeActive ? " ib-btn-cyan is-active" : ""}`;
      b.setAttribute("data-store-view-tab", m.id);
      b.setAttribute("aria-pressed", isModeActive ? "true" : "false");
      b.style.cssText = "padding:4px 9px;font-size:0.68rem;";
      b.textContent = m.label;
      b.addEventListener("click", () => {
        this.audio?.playSFX?.("ui_tap");
        this.viewMode = m.id;
        this._ensureSelectedItem();
        this._render();
      });
      modeStrip.appendChild(b);
    }

    headerWrap.append(topRow, modeStrip);

    // Cycle 26: 1-Tap Store Inventory Quick-Filter Pills (`ALL` / `OWNED` / `UNMASTERED` / `ELEMENTAL`)
    if (this.viewMode !== "STATS") {
      const qFilterBar = doc.createElement("div");
      qFilterBar.className = "ib-store-quick-filter-bar";
      qFilterBar.setAttribute("data-store-filter-bar", "true");
      const currentFilter = normalizeStoreQuickFilter(this.activeQuickFilter);
      for (const fMode of STORE_QUICK_FILTERS) {
        const fBtn = doc.createElement("button");
        fBtn.type = "button";
        const isActive = currentFilter === fMode;
        fBtn.className = `ib-btn ib-store-qfilter-pill${isActive ? " ib-btn-gold is-active" : ""}`;
        fBtn.setAttribute("data-store-filter", fMode);
        fBtn.setAttribute("aria-pressed", isActive ? "true" : "false");
        fBtn.textContent = fMode;
        fBtn.addEventListener("click", () => {
          this.audio?.playSFX?.("ui_tap");
          this.activeQuickFilter = fMode;
          this._ensureSelectedItem();
          this._render();
          this.onAction("SET_STORE_FILTER", { filter: fMode });
        });
        qFilterBar.appendChild(fBtn);
      }
      headerWrap.appendChild(qFilterBar);
    }

    rail.appendChild(headerWrap);

    // 2. Center Body: Either Character Stats Panel OR Vertical 3D-Depth Floating Item Carousel
    if (this.viewMode === "STATS") {
      rail.appendChild(this._buildStatsBody(doc));
    } else {
      const carousel = doc.createElement("div");
      carousel.className = "ib-inv-carousel";
      const ownedSet = new Set(s.ownedIds || []);

      if (items.length === 0) {
        const emptyCard = doc.createElement("div");
        emptyCard.className = "ib-store-empty-filter-card";
        emptyCard.setAttribute("data-store-empty-state", "true");

        const emptyTitle = doc.createElement("div");
        emptyTitle.className = "ib-store-empty-title";
        emptyTitle.textContent = "NO MATCHING GEAR IN THIS TAB";

        const emptySub = doc.createElement("div");
        emptySub.className = "ib-store-empty-sub";
        emptySub.textContent = `0 items match ${normalizeStoreQuickFilter(this.activeQuickFilter)} in this category.`;

        const resetBtn = doc.createElement("button");
        resetBtn.type = "button";
        resetBtn.className = "ib-btn ib-btn-gold ib-store-reset-filter-btn";
        resetBtn.setAttribute("data-store-filter-reset", "true");
        resetBtn.textContent = "SHOW ALL";
        resetBtn.addEventListener("click", () => {
          this.audio?.playSFX?.("ui_tap");
          this.activeQuickFilter = "ALL";
          this._ensureSelectedItem();
          this._render();
          this.onAction("SET_STORE_FILTER", { filter: "ALL", reset: true });
        });

        emptyCard.append(emptyTitle, emptySub, resetBtn);
        carousel.appendChild(emptyCard);
      }

      for (const item of items) {
        const cat = item.category || item.type || item.slot;
        const owned = ownedSet.has(item.id);
        const isEquipped = s.equipped?.[cat] === item.id;
        const defaultTargetXp = item.baseMasteryXP ?? item.masteryXp ?? item.baseMasteryXp ?? 1000;
        const mInfo = s.masteryById?.[item.id] || { xp: 0, targetXp: defaultTargetXp, masteredLevel: 0 };
        const targetXp = mInfo.targetXp ?? defaultTargetXp;
        const isMastered = (mInfo.masteredLevel || 0) >= (s.ngPlusCycle || 0) + 1 || mInfo.xp >= targetXp;

        const card = doc.createElement("div");
        card.className = `ib-carousel-card${item.id === this.selectedItemId ? " is-selected" : ""}`;

        const thumb = doc.createElement("img");
        thumb.className = "ib-carousel-thumb";
        thumb.src = deviceAssetStore.resolveAssetUrlSync(item.iconPath || `assets/ui/icons/${item.id}.webp`);
        thumb.alt = item.name;
        thumb.addEventListener("error", () => { thumb.style.visibility = "hidden"; });

        const meta = doc.createElement("div");
        meta.style.cssText = "flex:1;min-width:0;";
        const subText = owned
          ? (isMastered ? "MASTERED" : `${Math.round((mInfo.xp / Math.max(1, targetXp)) * 100)}% XP`)
          : `$${Number(item.price || 0).toLocaleString()}`;
        const subCol = isMastered ? "var(--ib-mastery-sky)" : (owned ? "var(--ib-text-silver)" : "var(--ib-gold-bright)");
        meta.innerHTML = `
          <div style="font-family:var(--ib-font-display);font-weight:800;font-size:0.88rem;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
            ${escapeHtml(item.name)}
          </div>
          <div style="font-size:0.72rem;font-weight:800;color:${subCol};margin-top:2px;">
            ${subText}
          </div>
        `;

        card.append(thumb, meta);
        if (isEquipped) {
          const tick = doc.createElement("div");
          tick.className = "ib-carousel-eq-tick";
          tick.textContent = "✓";
          card.appendChild(tick);
        }

        card.addEventListener("click", () => {
          this.audio?.playSFX?.("ui_tap");
          this.selectedItemId = item.id;
          this.onAction("PREVIEW_STORE_ITEM", { itemId: item.id, category: cat });
          this._render();
        });
        carousel.appendChild(card);
      }
      rail.appendChild(carousel);
    }

    // 3. Bottom-Left Infinity `∞` Category Filter Bar (`∞ All` in step_315_shot_2!)
    const filterBar = doc.createElement("div");
    filterBar.className = "ib-inv-filter-bar";

    const infOrb = doc.createElement("button");
    infOrb.type = "button";
    infOrb.className = "ib-infinity-orb";
    infOrb.textContent = "∞";
    infOrb.title = "Cycle Equipment Category";
    infOrb.setAttribute("aria-label", "Cycle Equipment Category");
    infOrb.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_tap");
      const idx = STORE_CATEGORIES.findIndex((c) => c.id === this.activeCategory);
      this.activeCategory = STORE_CATEGORIES[(idx + 1) % STORE_CATEGORIES.length].id;
      if (this.viewMode === "STATS") this.viewMode = "STORE";
      this._ensureSelectedItem();
      this._render();
    });
    filterBar.appendChild(infOrb);

    for (const cat of STORE_CATEGORIES) {
      const pill = doc.createElement("button");
      pill.type = "button";
      const active = this.viewMode !== "STATS" && this.activeCategory === cat.id;
      pill.className = `ib-btn ib-filter-pill${active ? " ib-btn-gold is-active" : ""}`;
      pill.setAttribute("data-store-cat-tab", cat.id);
      pill.setAttribute("aria-pressed", active ? "true" : "false");
      pill.textContent = cat.label;
      pill.addEventListener("click", () => {
        this.audio?.playSFX?.("ui_tap");
        this.activeCategory = cat.id;
        if (this.viewMode === "STATS") this.viewMode = "STORE";
        this._ensureSelectedItem();
        this._render();
      });
      filterBar.appendChild(pill);
    }

    rail.appendChild(filterBar);
    return rail;
  }

  _buildStatsBody(doc) {
    const s = this.state;
    const wrap = doc.createElement("div");
    wrap.style.cssText = "flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:6px;padding:8px 2px;touch-action:pan-y;";

    const unspentPts = Math.max(0, Number(s.unspentSkillPoints ?? s.unspentStatPoints ?? 0));
    const allocMap = s.allocatedStats || s.stats || { health: 0, attack: 0, shield: 0, magic: 0 };
    const allocatedTotal =
      Math.max(0, Number(allocMap.health || 0)) +
      Math.max(0, Number(allocMap.attack || 0)) +
      Math.max(0, Number(allocMap.shield || 0)) +
      Math.max(0, Number(allocMap.magic || 0));

    const ngStr = s.ngPlusCycle > 0 ? ` • NG+${s.ngPlusCycle}` : "";
    const info = doc.createElement("div");
    info.style.cssText = "padding:7px 10px;background:rgba(8,14,22,0.82);border:1px solid rgba(120,165,205,0.35);border-radius:6px;font-size:0.74rem;";
    info.innerHTML = `
      <div style="font-family:var(--ib-font-display);font-weight:800;color:var(--ib-gold-bright);">
        BLOODLINE ${s.bloodline}${ngStr} • LEVEL ${s.level}
      </div>
      <div style="color:var(--ib-shield-soft);margin-top:2px;">
        HP: ${Math.ceil(s.playerHP)} / ${Math.ceil(s.playerMaxHP)} • XP: ${Number(s.xpCurrent).toLocaleString("en-US")} / ${Number(s.xpNextLevel).toLocaleString("en-US")}
      </div>
      <div style="color:${unspentPts > 0 ? "var(--ib-mastery-green)" : "var(--ib-text-silver)"};font-weight:800;margin-top:2px;">
        UNSPENT SKILL POINTS: ${unspentPts}
      </div>
    `;
    wrap.appendChild(info);

    const hStat = Number(s.totalStats?.health ?? 10);
    const aStat = Number(s.totalStats?.attack ?? 14);
    const shStat = Number(s.totalStats?.shield ?? 19);
    const mStat = Number(s.totalStats?.magic ?? 10);
    const totalHP = hStat * 60;
    const magicMult = (1.0 + 0.01 * Math.max(0, mStat - 10)).toFixed(2);

    const statDefs = [
      { key: "health", label: "HEALTH", val: `${hStat} (${totalHP} HP)`, perPt: "+60 HP/pt", nextPreview: `-> ${totalHP + 60} HP`, col: "#ff6e6e" },
      { key: "attack", label: "ATTACK", val: `${aStat}`, perPt: "+1 ATK/pt", nextPreview: `-> ${aStat + 1} ATK`, col: "#e4eef8" },
      { key: "shield", label: "SHIELD", val: `${shStat}`, perPt: "+2 SHD/pt", nextPreview: `-> ${shStat + 2} SHD`, col: "#5fe1ff" },
      { key: "magic", label: "MAGIC", val: `${mStat} (${magicMult}x)`, perPt: "+1 MAG/pt", nextPreview: `-> ${mStat + 1} MAG`, col: "#bce4ff" },
    ];

    for (const st of statDefs) {
      const row = doc.createElement("div");
      row.className = `ib-stat-alloc-row${unspentPts <= 0 ? " is-locked" : ""}`;
      row.setAttribute("data-stat-row", st.key);
      row.innerHTML = `
        <div style="min-width:0;">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <span style="font-family:var(--ib-font-display);font-weight:800;font-size:0.78rem;color:${st.col};">${st.label}</span>
            <span class="ib-stat-per-pt-pill" data-stat-per-pt="${st.key}">${st.perPt}</span>
          </div>
          <div style="font-size:0.62rem;color:var(--ib-text-silver);margin-top:1px;">
            ${unspentPts > 0 ? `Next pt ${st.nextPreview}` : "0 Skill Points available"}
          </div>
        </div>
        <div style="font-family:var(--ib-font-num);font-weight:800;font-size:0.82rem;white-space:nowrap;">${st.val}</div>
      `;
      const addBtn = doc.createElement("button");
      addBtn.type = "button";
      addBtn.className = `ib-btn ib-stat-plus-btn${unspentPts <= 0 ? " is-disabled" : ""}`;
      addBtn.setAttribute("data-alloc-stat", st.key);
      addBtn.disabled = unspentPts <= 0;
      addBtn.textContent = "+";
      addBtn.addEventListener("click", () => {
        if (addBtn.disabled) return;
        this.audio?.playSFX?.("ui_equip");
        this.onAction("ALLOCATE_STAT_POINT", { stat: st.key });
      });
      row.appendChild(addBtn);
      wrap.appendChild(row);
    }

    const potionCap = Math.max(1, Number(s.maxPotions ?? s.potionCap ?? 5));
    const carriedPotions = Math.max(0, Number(s.potions ?? 0));
    const isPotionFull = carriedPotions >= potionCap;
    const potionPrice = Number(s.potionPrice ?? computeStorePotionPrice(s.ngPlusCycle || 0, "full"));
    const canBuyPotion = !isPotionFull && Number(s.gold || 0) >= potionPrice;

    const potionSection = doc.createElement("div");
    potionSection.className = "ib-stats-util-stack";

    const buyPotBtn = doc.createElement("button");
    buyPotBtn.type = "button";
    buyPotBtn.className = `ib-btn ib-potion-buy-btn${!isPotionFull && Number(s.gold || 0) < potionPrice ? " is-unaffordable" : ""}`;
    buyPotBtn.setAttribute("data-buy-potion", "true");
    buyPotBtn.disabled = !canBuyPotion;
    if (isPotionFull) {
      buyPotBtn.innerHTML = `<span>POTIONS ${carriedPotions} / ${potionCap}</span> <span class="ib-potion-full-badge" data-potion-full-badge>FULL (${carriedPotions}/${potionCap})</span>`;
    } else {
      buyPotBtn.innerHTML = `<span>POTIONS ${carriedPotions} / ${potionCap}</span> <span class="ib-potion-price-tag">+1 (${potionPrice.toLocaleString("en-US")} GOLD)</span>`;
    }
    buyPotBtn.addEventListener("click", () => {
      if (buyPotBtn.disabled) return;
      this.audio?.playSFX?.("loot_potion");
      this.onAction("BUY_POTION", { potionType: "full", price: potionPrice });
    });

    const potBtn = doc.createElement("button");
    potBtn.type = "button";
    potBtn.className = "ib-btn ib-btn-crimson";
    potBtn.setAttribute("data-use-potion", "true");
    potBtn.style.cssText = "padding:5px 8px;font-size:0.68rem;";
    potBtn.disabled = !(carriedPotions > 0 && s.playerHP < s.playerMaxHP);
    potBtn.textContent = `USE POTION (x${carriedPotions})`;
    potBtn.addEventListener("click", () => {
      if (potBtn.disabled) return;
      this.audio?.playSFX?.("loot_potion");
      this.onAction("USE_POTION_OUT_OF_COMBAT", {});
    });

    const respecCount = Math.max(0, Number(s.respecCount ?? s.restatCount ?? 0));
    const restatCost = computeRespecGoldCost(respecCount);
    const isRespecDisabled = Number(s.gold || 0) < restatCost || allocatedTotal <= 0;
    const respecBtn = doc.createElement("button");
    respecBtn.type = "button";
    respecBtn.className = `ib-btn ib-respec-btn${isRespecDisabled ? " is-unaffordable" : ""}`;
    respecBtn.setAttribute("data-respec-stats", "true");
    respecBtn.disabled = isRespecDisabled;
    respecBtn.textContent = `RESET STATS — ${restatCost.toLocaleString("en-US")} GOLD`;
    respecBtn.addEventListener("click", () => {
      if (respecBtn.disabled) return;
      this.audio?.playSFX?.("ui_mastered");

      // Show emerald "SKILL POINTS REFUNDED" toast in root `.ib-achievement-toast` if mounted
      let root = this.el;
      while (root?.parentNode) root = root.parentNode;
      const toastEl = root?.querySelector?.(".ib-achievement-toast") || null;
      if (toastEl) {
        toastEl.innerHTML = "";
        toastEl.classList.remove("is-hidden", "is-crimson", "is-key-prompt");
        toastEl.classList.add("is-emerald");
        const orb = doc.createElement("span");
        orb.className = "ib-ach-trophy-orb";
        orb.setAttribute("aria-hidden", "true");
        orb.textContent = "✓";
        const copy = doc.createElement("span");
        copy.className = "ib-ach-copy";
        const kicker = doc.createElement("span");
        kicker.className = "ib-ach-kicker";
        kicker.textContent = "LINEAGE STAT RESPEC";
        const headline = doc.createElement("span");
        headline.className = "ib-ach-headline";
        headline.textContent = "SKILL POINTS REFUNDED";
        copy.append(kicker, headline);
        toastEl.append(orb, copy);
        toastEl.style.display = "flex";
      }

      this.onAction("RESPEC_STATS", { cost: restatCost, refundedPoints: allocatedTotal });
    });

    const potionRow = doc.createElement("div");
    potionRow.style.cssText = "display:flex;gap:6px;align-items:stretch;";
    buyPotBtn.style.flex = "1";
    potionRow.append(buyPotBtn, potBtn);
    potionSection.append(potionRow, respecBtn);
    wrap.appendChild(potionSection);

    // Cycle 25: Lifetime Bloodline Career Chronicle & Records Strip (`[data-career-chronicle]`)
    const chronicle = formatCareerChronicle(s.careerStats, {
      colorblindMode: s.colorblindMode || "NONE",
      masteryById: s.masteryById,
      unlockedAchievements: s.unlockedAchievements ?? s.achievements,
      totalItems: s.catalog?.length === 146 ? 146 : 146,
      totalAchievements: 15,
    });
    const chronCard = doc.createElement("div");
    chronCard.className = "ib-career-chronicle-card";
    chronCard.setAttribute("data-career-chronicle", "true");
    chronCard.setAttribute("data-colorblind-mode", chronicle.colorblindMode);

    const chronHeader = doc.createElement("div");
    chronHeader.className = "ib-career-chronicle-header";
    const chronTitle = doc.createElement("span");
    chronTitle.className = "ib-career-chronicle-title";
    chronTitle.textContent = "BLOODLINE CAREER CHRONICLE";
    const chronCombo = doc.createElement("span");
    chronCombo.className = "ib-career-chronicle-sub";
    chronCombo.setAttribute("data-chronicle-combo", String(chronicle.highestComboChain));
    chronCombo.textContent =
      chronicle.highestComboChain > 0 ? `BEST COMBO ${chronicle.highestComboChain}x` : "LINEAGE RECORDS";
    chronHeader.append(chronTitle, chronCombo);

    const chronGrid = doc.createElement("div");
    chronGrid.className = "ib-career-chronicle-grid";
    for (const c of chronicle.cells) {
      const cellEl = doc.createElement("div");
      cellEl.className = "ib-career-chronicle-cell";
      cellEl.setAttribute("data-chronicle-metric", c.key);
      cellEl.setAttribute("data-accent-color", c.color);

      const kickerEl = doc.createElement("span");
      kickerEl.className = "ib-career-chronicle-kicker";
      kickerEl.textContent = c.kicker;

      const valEl = doc.createElement("span");
      valEl.className = "ib-career-chronicle-val";
      valEl.setAttribute("data-chronicle-val", c.key);
      valEl.style.color = c.color;
      valEl.textContent = c.value;

      cellEl.append(kickerEl, valEl);
      chronGrid.appendChild(cellEl);
    }

    chronCard.append(chronHeader, chronGrid);
    wrap.appendChild(chronCard);
    return wrap;
  }

  _buildRightPortraitOverlay(doc, item) {
    const s = this.state;
    const stage = doc.createElement("div");
    stage.className = "ib-inv-right-stage";
    stage.setAttribute("data-store-turntable-stage", "true");

    // Full-bleed 360° Knight Turntable Drag Rotation on right 58% stage!
    stage.addEventListener("pointerdown", (e) => {
      if (e.target.closest?.("button")) return;
      this._dragX = e.clientX;
    });
    stage.addEventListener("pointermove", (e) => {
      if (this._dragX === null) return;
      const dx = e.clientX - this._dragX;
      this._dragX = e.clientX;
      this.onAction("ROTATE_KNIGHT_TURNTABLE", { deltaRad: dx * 0.014 });
    });
    const endDrag = () => { this._dragX = null; };
    stage.addEventListener("pointerup", endDrag);
    stage.addEventListener("pointercancel", endDrag);

    // 1. Top Row: < Return to Citadel | Potion Quick Pill | Options | $Gold Readout
    const topBar = doc.createElement("div");
    topBar.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;";

    const navBtns = doc.createElement("div");
    navBtns.style.cssText = "display:flex;gap:6px;align-items:center;";

    const resumeBtn = doc.createElement("button");
    resumeBtn.className = "ib-btn";
    resumeBtn.style.cssText = "padding:6px 12px;font-size:0.75rem;";
    resumeBtn.textContent = "< RETURN";
    resumeBtn.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_tap");
      this.hide();
      this.onAction("CLOSE_CHARACTER_HUB", {});
    });
    navBtns.appendChild(resumeBtn);

    if (s.potions > 0 && s.playerHP < s.playerMaxHP) {
      const quickPot = doc.createElement("button");
      quickPot.className = "ib-btn ib-btn-crimson";
      quickPot.style.cssText = "padding:6px 10px;font-size:0.72rem;";
      quickPot.textContent = `POTION x${s.potions}`;
      quickPot.addEventListener("click", () => {
        this.audio?.playSFX?.("loot_potion");
        this.onAction("USE_POTION_OUT_OF_COMBAT", {});
      });
      navBtns.appendChild(quickPot);
    }

    const optBtn = doc.createElement("button");
    optBtn.className = "ib-btn";
    optBtn.style.cssText = "padding:6px 10px;font-size:0.72rem;";
    optBtn.textContent = "OPTIONS";
    optBtn.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_tap");
      this.optionsOpen = true;
      this._render();
    });
    navBtns.appendChild(optBtn);

    // Cycle 18: Store 3D Turntable `🔍 WAIST-UP` (`HERO`) <-> `🧍 FULL ARMOR` (`FULL_BODY`) Camera Zoom Pill
    const isFullBody = s.storeZoomMode === "FULL_BODY";
    const zoomBtn = doc.createElement("button");
    zoomBtn.type = "button";
    zoomBtn.className = `ib-btn ib-store-zoom-pill${isFullBody ? " is-full-body" : ""}`;
    zoomBtn.setAttribute("data-store-zoom-toggle", "true");
    zoomBtn.setAttribute("data-zoom-mode", isFullBody ? "FULL_BODY" : "HERO");
    zoomBtn.setAttribute("aria-pressed", isFullBody ? "true" : "false");
    zoomBtn.title = "Toggle Waist-Up / Full-Armor Camera";
    zoomBtn.textContent = isFullBody ? "🧍 FULL ARMOR" : "🔍 WAIST-UP";
    zoomBtn.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_tap");
      const nextMode = this.state.storeZoomMode === "FULL_BODY" ? "HERO" : "FULL_BODY";
      this.state.storeZoomMode = nextMode;
      const nowFull = nextMode === "FULL_BODY";
      zoomBtn.classList.toggle("is-full-body", nowFull);
      zoomBtn.setAttribute("data-zoom-mode", nextMode);
      zoomBtn.setAttribute("aria-pressed", nowFull ? "true" : "false");
      zoomBtn.textContent = nowFull ? "🧍 FULL ARMOR" : "🔍 WAIST-UP";
      this.onAction("TOGGLE_STORE_ZOOM", { mode: nextMode, storeZoomMode: nextMode });
    });
    navBtns.appendChild(zoomBtn);

    const goldReadout = doc.createElement("div");
    goldReadout.className = "ib-gold-readout";
    goldReadout.innerHTML = `<span class="ib-dollar">$</span>${Number(s.gold).toLocaleString()}`;

    topBar.append(navBtns, goldReadout);
    stage.appendChild(topBar);

    if (!item) return stage;

    const cat = item.category || item.type || item.slot || "weapon";
    const ownedSet = new Set(s.ownedIds || []);
    const owned = ownedSet.has(item.id);
    const isEquipped = s.equipped?.[cat] === item.id;
    const ownedInCatCount = (s.catalog || []).filter((it) => (it.category || it.type || it.slot) === cat && ownedSet.has(it.id)).length;

    const defaultTargetXp = item.baseMasteryXP ?? item.masteryXp ?? item.baseMasteryXp ?? 1000;
    const mInfo = s.masteryById?.[item.id] || { xp: 0, targetXp: defaultTargetXp, masteredLevel: 0 };
    const targetXp = mInfo.targetXp ?? defaultTargetXp;
    const isMastered = (mInfo.masteredLevel || 0) >= (s.ngPlusCycle || 0) + 1 || mInfo.xp >= targetXp;
    const pct = isMastered ? 100 : Math.min(100, Math.round((mInfo.xp / Math.max(1, targetXp)) * 100));

    const basePrice = item.price || 0;
    const sellValue = isMastered
      ? (item.sellPriceMastered ?? Math.floor(basePrice * 0.50))
      : (item.sellPriceUnmastered ?? Math.floor(basePrice * 0.25));
    const remainingRatio = Math.max(0, 1 - mInfo.xp / Math.max(1, targetXp));
    const masterGoldCost = Math.max(100, Math.ceil(basePrice * 0.55 * remainingRatio));

    // 2. Compact Bottom-Right Item Overlay (<=118px tall at 932x430 so 3D Siris is 100% unobstructed!)
    const midWrap = doc.createElement("div");
    midWrap.className = "ib-store-detail-card";
    midWrap.style.cssText = "display:flex;flex-direction:column;gap:4px;max-width:min(390px,52vw);width:100%;margin-top:auto;margin-left:auto;margin-bottom:2px;pointer-events:none;";

    // Upper-Right Compact Circular Sapphire `✓` / `BUY` Medallion + Item Title Row
    const titleAndOrbRow = doc.createElement("div");
    titleAndOrbRow.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:8px;";

    const eqIdInCat = s.equipped?.[cat] || null;
    const equippedInCat = eqIdInCat ? (s.catalog || []).find((it) => it.id === eqIdInCat) || null : null;
    const deltaPills = !isEquipped
      ? computeItemStatDeltas(item, equippedInCat, { colorblindMode: s.colorblindMode || "NONE" })
      : [];
    const deltaStripHtml = !isEquipped
      ? `<div class="ib-stat-delta-strip"><span class="ib-stat-delta-kicker">VS EQUIPPED:</span>${deltaPills
          .map(
            (d) =>
              `<span class="ib-stat-delta-pill ${d.cls}" data-delta-symbol="${escapeHtml(d.symbol || "")}" data-delta-color="${escapeHtml(d.color || "")}">${escapeHtml(d.text)}</span>`
          )
          .join("")}</div>`
      : `<div class="ib-stat-delta-strip"><span class="ib-stat-delta-pill is-even">EQUIPPED IN SLOT</span></div>`;

    const itemTitleBlock = doc.createElement("div");
    itemTitleBlock.style.cssText = "min-width:0;";
    itemTitleBlock.innerHTML = `
      <div style="font-family:var(--ib-font-display);font-weight:900;font-size:clamp(0.98rem,1.85vw,1.24rem);line-height:1.1;color:#fff;text-shadow:0 2px 8px #000;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
        ${escapeHtml(item.name)} <span style="font-size:0.76rem;color:var(--ib-text-silver);font-weight:700;">${owned ? "x1" : `$${basePrice.toLocaleString()}`}</span>
      </div>
      <div style="font-size:0.66rem;line-height:1.15;color:var(--ib-gold-bright);text-shadow:0 1px 4px #000;">
        ${owned ? `Sell: $${sellValue.toLocaleString()} (${isMastered ? "50% Mastered" : "25% Base"})` : `Price: $${basePrice.toLocaleString()}`}
      </div>
      ${deltaStripHtml}
    `;

    const orbGroup = doc.createElement("div");
    orbGroup.style.cssText = "display:flex;align-items:center;gap:6px;pointer-events:auto;flex-shrink:0;";

    if (owned && ownedInCatCount >= 2 && !isEquipped && basePrice > 0) {
      const sellBtn = doc.createElement("button");
      sellBtn.className = "ib-btn ib-btn-crimson";
      sellBtn.style.cssText = "height:28px;border-radius:999px;padding:0 10px;font-size:0.68rem;display:inline-flex;align-items:center;";
      sellBtn.textContent = `SELL $${sellValue.toLocaleString()}`;
      sellBtn.addEventListener("click", () => {
        this.audio?.playSFX?.("loot_gold");
        this.onAction("SELL_ITEM", { itemId: item.id, sellValue });
      });
      orbGroup.appendChild(sellBtn);
    }

    const mainOrb = doc.createElement("button");
    mainOrb.type = "button";
    if (!owned) {
      mainOrb.className = "ib-action-orb-lg is-buy";
      mainOrb.disabled = s.gold < basePrice || Boolean(item.locked);
      mainOrb.setAttribute("aria-label", item.locked ? `Locked ${item.name}` : `Buy ${item.name}`);
      mainOrb.textContent = item.locked ? "LOCK" : "BUY";
      mainOrb.addEventListener("click", () => {
        this.audio?.playSFX?.("loot_gold");
        this.onAction("BUY_ITEM", { itemId: item.id, price: basePrice });
      });
    } else {
      mainOrb.className = "ib-action-orb-lg";
      mainOrb.title = isEquipped ? "Equipped" : "Tap to Equip";
      mainOrb.setAttribute("aria-label", isEquipped ? `${item.name} Equipped` : `Equip ${item.name}`);
      mainOrb.setAttribute("aria-pressed", isEquipped ? "true" : "false");
      mainOrb.style.opacity = isEquipped ? "1.0" : "0.88";
      mainOrb.textContent = isEquipped ? "✓" : "EQUIP";
      if (!isEquipped) mainOrb.style.fontSize = "0.74rem";
      mainOrb.addEventListener("click", () => {
        if (isEquipped) return;
        this.audio?.playSFX?.("ui_equip");
        this.onAction("EQUIP_ITEM", { itemId: item.id, category: cat });
      });
    }
    orbGroup.appendChild(mainOrb);
    titleAndOrbRow.append(itemTitleBlock, orbGroup);

    // Sleek 24px Gold Mastery XP Progress Bar -> Gleaming `★ MASTERED (+1 SP)` Badge (Cycle 11)!
    const mastTierSuffix = isMastered && (mInfo.masteredLevel || 1) > 1 ? ` ^${mInfo.masteredLevel}` : "";
    const mastBanner = doc.createElement("div");
    mastBanner.className = `ib-ice-mastery-banner ib-gold-mastery-bar${isMastered ? " is-mastered" : ""}`;
    mastBanner.innerHTML = `
      <div class="ib-ice-mastery-fill ib-gold-mastery-fill" style="width:${pct}%;"></div>
      <div class="ib-ice-mastery-title">${
        isMastered
          ? `<span class="ib-mastered-star-badge">★ MASTERED${mastTierSuffix} (+1 SP)</span>`
          : `MASTERY (${pct}%)`
      }</div>
      <div class="ib-ice-mastery-sub">
        XP ${Number(isMastered ? targetXp : mInfo.xp).toLocaleString()} / ${Number(targetXp).toLocaleString()}
      </div>
    `;

    // Bottom Row: Inline Compact Stat Pills (`+12 ATK`, `+19 SHD`, `FIRE 1`) + 30px-tall `MASTER NOW` & `CHARACTER`
    const bottomSplit = doc.createElement("div");
    bottomSplit.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;";

    const statStack = doc.createElement("div");
    statStack.className = "ib-dark-stat-stack";
    const pills = [];
    const st = item.stats || item;
    if (st.health) pills.push({ text: `+${st.health} HP (+${st.health * 60})`, cls: "" });
    if (st.attack) pills.push({ text: `+${st.attack} ATK`, cls: "" });
    if (st.shield) pills.push({ text: `+${st.shield} SHD`, cls: "" });
    if (st.magic) pills.push({ text: `+${st.magic} MAG`, cls: "" });

    // Color-coded Elemental Attack badge (`🔥 +1 FIRE`, `⚡ +4 SHOCK`, etc.)
    const rawElemType =
      item.element && typeof item.element === "object" ? item.element.type : item.element;
    const rawElemAmt =
      item.element && typeof item.element === "object" ? item.element.amount : item.elementAmount;
    if (rawElemType && rawElemAmt) {
      const eKey = String(rawElemType).toLowerCase();
      const meta = ELEMENT_BADGE_META[eKey] || { icon: "✦", label: eKey.toUpperCase(), cls: "is-elem-def" };
      pills.push({ text: `${meta.icon} +${rawElemAmt} ${meta.label}`, cls: meta.cls });
    }

    // Color-coded Shield Elemental Defense badges (`🛡️ ELEM DEF` + per-element ward badges)
    if (item.resistances?.length) {
      pills.push({ text: "🛡️ ELEM DEF", cls: "is-elem-def" });
      for (const r of item.resistances) {
        const rKey = String(r).toLowerCase();
        const meta = ELEMENT_BADGE_META[rKey] || { icon: "🛡️", label: rKey.toUpperCase(), cls: "is-elem-def" };
        pills.push({ text: `${meta.icon} ${meta.label}`, cls: meta.cls });
      }
    }

    // Color-coded Ring Spells (`🔥 FIRE 1 • O`, `❄️ ICE 1 • ┐`, `💚 HEAL 2 • ⊔`, etc.) + Dedicated Rune Hint Strip
    let ringRuneHintEl = null;
    if (item.spells?.length) {
      const runeChipsHtml = [];
      for (const sp of item.spells) {
        const sId = typeof sp === "string"
          ? sp.toLowerCase()
          : String(sp.spellId || sp.spell || sp.id || "spell").toLowerCase();
        const sTier = typeof sp === "string" ? "" : (sp.tier ?? sp.level ?? "");
        const sName = sId.toUpperCase();
        const meta = ELEMENT_BADGE_META[sId];
        const glyph = SPELL_GLYPH_LABELS[sId];
        const baseText = `${sName} ${sTier}`.trim();
        pills.push({
          text: meta ? `${meta.icon} ${baseText}` : baseText,
          cls: meta?.cls || "",
        });
        if (glyph) {
          runeChipsHtml.push(`
            <span class="ib-ring-rune-chip" data-ring-spell="${escapeHtml(sId)}">
              <svg class="ib-ring-rune-mini-svg" viewBox="0 0 68 68" fill="none" aria-hidden="true">
                <path d="${glyph.svgPath}" stroke="#74dcff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
              <span>${escapeHtml(baseText)} • ${escapeHtml(glyph.traceHint)}</span>
            </span>
          `);
        }
      }
      if (runeChipsHtml.length) {
        ringRuneHintEl = doc.createElement("div");
        ringRuneHintEl.className = "ib-ring-rune-hint-strip";
        ringRuneHintEl.setAttribute("data-ring-rune-hint", item.id);
        ringRuneHintEl.innerHTML = `<span class="ib-ring-rune-kicker">RUNE GUIDE:</span>${runeChipsHtml.join("")}`;
      }
    } else if (cat === "ring") {
      ringRuneHintEl = doc.createElement("div");
      ringRuneHintEl.className = "ib-ring-rune-hint-strip";
      ringRuneHintEl.setAttribute("data-ring-rune-hint", item.id);
      ringRuneHintEl.innerHTML = `<span class="ib-ring-rune-kicker">RUNE GUIDE:</span><span class="ib-ring-rune-chip" data-ring-spell="passive">PASSIVE TACTICAL RING (NO ACTIVE SPELLS)</span>`;
    }

    // Color-coded Passive Enchantment / Perk badges (`💠 +XP%`, `🪙 +GOLD%`, `❤️ LifeDrop+`, `🎁 ItemDrop+`)
    const enchObj = item.enchantment && typeof item.enchantment === "object" ? item.enchantment : null;
    const enchLabel = enchObj?.label || (typeof item.enchantment === "string" ? item.enchantment : item.perk);
    if (enchLabel && typeof enchLabel === "string") {
      const eType = String(enchObj?.type || enchLabel).toLowerCase();
      if (eType.includes("xp")) {
        pills.push({ text: `💠 +XP% (${enchLabel})`, cls: "is-perk-xp" });
      } else if (eType.includes("gold")) {
        pills.push({ text: `🪙 +GOLD% (${enchLabel})`, cls: "is-perk-gold" });
      } else if (eType.includes("life")) {
        pills.push({ text: `❤️ ${enchLabel}`, cls: "is-perk-life" });
      } else if (eType.includes("item")) {
        pills.push({ text: `🎁 ${enchLabel}`, cls: "is-perk-item" });
      } else {
        pills.push({ text: enchLabel, cls: "is-elem-def" });
      }
    }

    statStack.innerHTML = pills
      .map((p) => `<div class="ib-dark-stat-pill${p.cls ? ` ${p.cls}` : ""}">${escapeHtml(p.text)}</div>`)
      .join("");

    const rightBtns = doc.createElement("div");
    rightBtns.style.cssText = "display:flex;gap:6px;align-items:center;margin-left:auto;pointer-events:auto;";

    if (owned && !isMastered) {
      const mstNow = doc.createElement("button");
      mstNow.className = "ib-btn ib-btn-gold";
      mstNow.style.cssText = "height:30px;padding:0 10px;font-size:0.7rem;display:inline-flex;align-items:center;";
      mstNow.disabled = s.gold < masterGoldCost;
      mstNow.textContent = `MASTER NOW ($${masterGoldCost.toLocaleString()})`;
      mstNow.addEventListener("click", () => {
        this.audio?.playSFX?.("ui_mastered");
        this.onAction("INSTANT_MASTER_ITEM", { itemId: item.id, goldCost: masterGoldCost });
      });
      rightBtns.appendChild(mstNow);
    }

    const compareBtn = doc.createElement("button");
    compareBtn.className = "ib-btn ib-compare-btn";
    compareBtn.style.cssText = "height:30px;padding:0 10px;font-size:0.7rem;display:inline-flex;align-items:center;";
    compareBtn.textContent = this.viewMode === "STATS" ? "ITEMS" : "CHARACTER";
    compareBtn.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_tap");
      this.viewMode = this.viewMode === "STATS" ? "INVENTORY" : "STATS";
      this._render();
    });
    rightBtns.appendChild(compareBtn);

    bottomSplit.append(statStack, rightBtns);
    if (ringRuneHintEl) {
      midWrap.append(titleAndOrbRow, mastBanner, ringRuneHintEl, bottomSplit);
    } else {
      midWrap.append(titleAndOrbRow, mastBanner, bottomSplit);
    }
    stage.appendChild(midWrap);

    return stage;
  }

  _buildOptionsModal(doc) {
    const s = this.state;
    const backdrop = doc.createElement("div");
    backdrop.className = "ib-modal-backdrop";
    backdrop.setAttribute("data-options-modal", "1");
    backdrop.setAttribute("role", "dialog");
    backdrop.setAttribute("aria-modal", "true");
    backdrop.setAttribute("aria-label", "Options and Lineage Settings");
    backdrop.style.zIndex = "50";

    const cbMode = normalizeColorblindMode(s.colorblindMode);
    const motionStr = normalizeReducedMotionScale(s.reducedMotionScale, 1.0).toFixed(1);
    const subSize = normalizeSubtitleSize(s.subtitleSize);

    const slotOptions = (s.saveSlotsSummary || [])
      .map((sl) => `<option value="${sl.slot}" ${sl.slot === s.activeSlot ? "selected" : ""}>${escapeHtml(sl.label)}</option>`)
      .join("");

    backdrop.innerHTML = `
      <div class="ib-panel ib-panel-gold ib-modal-card" style="max-width:670px;">
        <div style="font-family:var(--ib-font-display);font-weight:900;font-size:1.1rem;color:var(--ib-gold-bright);text-align:center;letter-spacing:0.08em;margin-bottom:8px;">
          OPTIONS &amp; LINEAGE SETTINGS
        </div>
        <div class="ib-settings-grid">
          <label class="ib-settings-row">
            <span>MUSIC VOLUME</span>
            <input type="range" min="0" max="1" step="0.05" value="${s.musicVolume}" data-opt-music />
          </label>
          <label class="ib-settings-row">
            <span>SOUND FX VOLUME</span>
            <input type="range" min="0" max="1" step="0.05" value="${s.sfxVolume}" data-opt-sfx />
          </label>
          <label class="ib-settings-row">
            <span>DODGE SIZE (${s.dodgeScale.toFixed(2)}x)</span>
            <input type="range" min="0.75" max="1.50" step="0.05" value="${s.dodgeScale}" data-opt-dodge />
          </label>
          <label class="ib-settings-row">
            <span>SAVE SLOT (v1.2)</span>
            <select data-opt-slot class="ib-opt-select">
              ${slotOptions}
            </select>
          </label>
          <label class="ib-settings-row">
            <span>COACHING HINTS (BL1)</span>
            <input type="checkbox" ${s.coachingHintsEnabled !== false ? "checked" : ""} data-opt-coaching />
          </label>
          <label class="ib-settings-row">
            <span>COLORBLIND HUD</span>
            <select data-opt-colorblind class="ib-opt-select">
              <option value="NONE" ${cbMode === "NONE" ? "selected" : ""}>Off (Default)</option>
              <option value="DEUTERANOPIA" ${cbMode === "DEUTERANOPIA" ? "selected" : ""}>Deuteranopia</option>
              <option value="PROTANOPIA" ${cbMode === "PROTANOPIA" ? "selected" : ""}>Protanopia</option>
              <option value="TRITANOPIA" ${cbMode === "TRITANOPIA" ? "selected" : ""}>Tritanopia</option>
            </select>
          </label>
          <label class="ib-settings-row">
            <span>CAMERA MOTION</span>
            <select data-opt-reduced-motion class="ib-opt-select">
              <option value="1.0" ${motionStr === "1.0" ? "selected" : ""}>100% (Full)</option>
              <option value="0.5" ${motionStr === "0.5" ? "selected" : ""}>50% (Reduced)</option>
              <option value="0.0" ${motionStr === "0.0" ? "selected" : ""}>0% (Off)</option>
            </select>
          </label>
          <label class="ib-settings-row">
            <span>SUBTITLE SIZE</span>
            <select data-opt-subtitle-size class="ib-opt-select">
              <option value="STANDARD" ${subSize === "STANDARD" ? "selected" : ""}>Standard (100%)</option>
              <option value="LARGE" ${subSize === "LARGE" ? "selected" : ""}>Large (125%)</option>
            </select>
          </label>
          ${buildSaveBackupRowHTML({ compact: false })}
          ${buildLanPlayCardHTML({ win: doc?.defaultView || null })}
        </div>
        <div class="ib-controls-ref-card" data-controls-ref>
          <div class="ib-controls-ref-header">
            <span>TOUCH &amp; MAC CONTROLS REFERENCE</span>
            <span style="color:var(--ib-shield-soft);font-size:0.62rem;">DUAL INPUT ACTIVE</span>
          </div>
          <div class="ib-controls-ref-cols">
            <div class="ib-controls-col is-touch">
              <div class="ib-controls-col-title">iPhone Touch</div>
              <div class="ib-control-pair"><span class="ib-kbd">8-Way Swipe</span><span class="ib-control-action">Slash &amp; Parry</span></div>
              <div class="ib-control-pair"><span class="ib-kbd">Hold &lt; / &gt;</span><span class="ib-control-action">Dodge Left / Right</span></div>
              <div class="ib-control-pair"><span class="ib-kbd">Hold Shield</span><span class="ib-control-action">Center Shield Block</span></div>
              <div class="ib-control-pair"><span class="ib-kbd">Tap /// • ✶</span><span class="ib-control-action">Super • Draw Rune</span></div>
              <div class="ib-control-pair"><span class="ib-kbd">Tap Ring • Drag</span><span class="ib-control-action">Stab/Clash • Pan/Turn</span></div>
            </div>
            <div class="ib-controls-col is-mac">
              <div class="ib-controls-col-title">Mac Keyboard &amp; Trackpad</div>
              <div class="ib-control-pair"><span class="ib-kbd">Left-Drag</span><span class="ib-control-action">8-Way Slash/Parry</span></div>
              <div class="ib-control-pair"><span class="ib-kbd-group"><span class="ib-kbd">A</span><span class="ib-kbd">D</span></span><span class="ib-control-action">Dodge Left / Right</span></div>
              <div class="ib-control-pair"><span class="ib-kbd-group"><span class="ib-kbd">Shift</span><span class="ib-kbd">Right-Click</span></span><span class="ib-control-action">Hold Block</span></div>
              <div class="ib-control-pair"><span class="ib-kbd-group"><span class="ib-kbd">Space</span><span class="ib-kbd">E</span></span><span class="ib-control-action">Super/Stab/Clash • Magic</span></div>
              <div class="ib-control-pair"><span class="ib-kbd">Two-Finger Scroll</span><span class="ib-control-action">Pan / Turntable</span></div>
            </div>
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;">
          <button class="ib-btn ib-btn-gold" style="padding:6px 12px;font-size:0.74rem;" data-restart-bl1>RESTART BLOODLINE 1</button>
          <button class="ib-btn" style="padding:6px 12px;font-size:0.74rem;" data-tutorial>REPLAY TUTORIAL</button>
          <button class="ib-btn" style="padding:6px 12px;font-size:0.74rem;" data-credits>CREDITS</button>
          <button class="ib-btn ib-btn-cyan" style="padding:6px 14px;font-size:0.74rem;" data-close-opt>DONE</button>
        </div>
      </div>
    `;

    backdrop.querySelector("[data-opt-music]")?.addEventListener("input", (e) => {
      const v = Number(e.target.value);
      s.musicVolume = v;
      this.audio?.setMusicVolume?.(v);
      this.onAction("SET_MUSIC_VOLUME", { value: v });
    });
    backdrop.querySelector("[data-opt-sfx]")?.addEventListener("input", (e) => {
      const v = Number(e.target.value);
      s.sfxVolume = v;
      this.audio?.setSFXVolume?.(v);
      this.onAction("SET_SFX_VOLUME", { value: v });
    });
    backdrop.querySelector("[data-opt-dodge]")?.addEventListener("input", (e) => {
      const v = Number(e.target.value);
      s.dodgeScale = v;
      doc.documentElement.style?.setProperty?.("--dodge-scale", String(v));
      this.onAction("SET_DODGE_BUTTON_SCALE", { value: v });
    });
    backdrop.querySelector("[data-opt-slot]")?.addEventListener("change", (e) => {
      const slot = Number(e.target.value);
      this.audio?.playSFX?.("ui_tap");
      this.onAction("SWITCH_SAVE_SLOT", { slot });
    });
    bindSaveBackupControls(backdrop, { onAction: this.onAction, audio: this.audio });
    bindLanPlayControls(backdrop, { onAction: this.onAction, audio: this.audio });
    backdrop.querySelector("[data-opt-coaching]")?.addEventListener("change", (e) => {
      const enabled = e?.target?.checked !== undefined ? Boolean(e.target.checked) : !s.coachingHintsEnabled;
      s.coachingHintsEnabled = enabled;
      this.onAction("SET_COACHING_HINTS", { enabled });
    });
    backdrop.querySelector("[data-opt-colorblind]")?.addEventListener("change", (e) => {
      const colorblindMode = normalizeColorblindMode(e?.target?.value);
      this.audio?.playSFX?.("ui_tap");
      s.colorblindMode = colorblindMode;
      this._render();
      this.onAction("SET_ACCESSIBILITY_OPTIONS", { colorblindMode });
    });
    backdrop.querySelector("[data-opt-reduced-motion]")?.addEventListener("change", (e) => {
      const reducedMotionScale = normalizeReducedMotionScale(e?.target?.value, 1.0);
      this.audio?.playSFX?.("ui_tap");
      s.reducedMotionScale = reducedMotionScale;
      this._render();
      this.onAction("SET_ACCESSIBILITY_OPTIONS", { reducedMotionScale });
    });
    backdrop.querySelector("[data-opt-subtitle-size]")?.addEventListener("change", (e) => {
      const subtitleSize = normalizeSubtitleSize(e?.target?.value);
      this.audio?.playSFX?.("ui_tap");
      s.subtitleSize = subtitleSize;
      this._render();
      this.onAction("SET_ACCESSIBILITY_OPTIONS", { subtitleSize });
    });
    backdrop.querySelector("[data-restart-bl1]")?.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_equip");
      this.optionsOpen = false;
      this.onAction("RESTART_BLOODLINE_ONE", {});
    });
    backdrop.querySelector("[data-tutorial]")?.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_tap");
      this.optionsOpen = false;
      this.onAction("REPLAY_TUTORIAL", {});
    });
    backdrop.querySelector("[data-credits]")?.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_tap");
      this.optionsOpen = false;
      this.onAction("OPEN_CREDITS", {});
    });
    backdrop.querySelector("[data-close-opt]")?.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_tap");
      this.optionsOpen = false;
      this._render();
    });

    return backdrop;
  }

  destroy() {
    this.el?.remove();
    this.el = null;
  }
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
