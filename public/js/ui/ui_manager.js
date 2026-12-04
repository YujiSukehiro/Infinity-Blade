import { TitleScreen } from "./title_screen.js";
import { CutscenePlayer } from "./cutscene_player.js";
import { ExplorationHUD } from "./exploration_hud.js";
import {
 CombatHUD,
 COLORBLIND_MODES,
 SUBTITLE_SIZES,
 REDUCED_MOTION_SCALES,
 COLORBLIND_PALETTES,
 normalizeColorblindMode,
 normalizeReducedMotionScale,
 normalizeSubtitleSize,
 resolveColorblindPalette,
} from "./combat_hud.js";
import {
 CharacterStoreUI,
 STORE_QUICK_FILTERS,
 applyStoreQuickFilter,
 formatCareerChronicle,
} from "./character_store_ui.js";
import {
 mountSaveSlotsModal,
 CONTROLS_QUICK_REFERENCE,
 buildControlsGuideInnerHTML,
 upgradeControlsGuideCard,
} from "./title_options_ui.js";
import { VictoryDefeatModals } from "./victory_defeat_modals.js";
import { ArenaPvPHUD } from "./arena_pvp_hud.js";
import { resolveIB1MusicTrack } from "../audio/webaudio_mixer.js";
import { SaveSystem } from "../world/save_system.js";
export {
 COLORBLIND_MODES,
 SUBTITLE_SIZES,
 REDUCED_MOTION_SCALES,
 COLORBLIND_PALETTES,
 resolveColorblindPalette,
 formatCareerChronicle,
 STORE_QUICK_FILTERS,
 applyStoreQuickFilter,
 CONTROLS_QUICK_REFERENCE,
 buildControlsGuideInnerHTML,
 upgradeControlsGuideCard,
};
import { ACCESSIBILITY_STORAGE_KEY, migrateLegacyStorageKeys } from "../game/save_system.js";
export { ACCESSIBILITY_STORAGE_KEY };
export const VICTORY_RANK_SEALS = Object.freeze(["S+", "S", "A", "B", "C"]);
export function formatZetaOverlayText(telemetry = null) {
 if (!telemetry || typeof telemetry !== "object") return "";
 if (telemetry.active === false || telemetry.enabled === false) return "";
 const rawScale = telemetry.realtimeScale ?? telemetry.speedScale ?? 1.0;
 const speedLabel = telemetry.speedLabel
  ? String(telemetry.speedLabel).trim()
  : `${(Number.isFinite(Number(rawScale)) ? Number(rawScale) : 1.0).toFixed(1)}x`;
 const winMs = Math.max(
  1,
  Math.round(Number(telemetry.windowMs ?? telemetry.actionWindowMs ?? 200) || 200)
 );
 const goal = String(
  telemetry.goal ??
   telemetry.strategicGoal ??
   telemetry.brainGoal ??
   telemetry.phaseGoal ??
   "EXPLORE"
 )
  .trim()
  .toUpperCase()
  .slice(0, 22);
 const action = String(
  telemetry.action ??
   telemetry.currentAction ??
   telemetry.activeSlice ??
   telemetry.intent ??
   "HOLD"
 )
  .trim()
  .toUpperCase()
  .slice(0, 22);
 return `MOSS-ZETA ${speedLabel} · ${winMs}ms WIN · ${goal} · ${action}`;
}
export function computeZetaOverlayBox(vpSpec, screenKey = "04_COMBAT_HUD") {
 const W = vpSpec.width;
 const H = vpSpec.height;
 const st = vpSpec.safeInsets.top;
 const sb = vpSpec.safeInsets.bottom;
 const sl = vpSpec.safeInsets.left;
 const isCompact = H <= 395;
 const isQhd = W >= 1920;
 const pillW = isCompact ? 156 : 196;
 const pillH = isCompact ? 18 : 20;
 if (screenKey === "01_TITLE") {
  return rectBox(sl, st + (isCompact ? 48 : 54), pillW, pillH);
 }
 if (screenKey === "02_CUTSCENE") {
  return rectBox(sl, st + (isCompact ? 62 : 70), pillW, pillH);
 }
 if (screenKey === "04_COMBAT_HUD") {
  return rectBox(sl, st + (isCompact ? 74 : 88), pillW, pillH);
 }
 if (screenKey === "07_CHARACTER_STORE" || screenKey === "08_STORE_STATS") {
  const railW = isQhd
   ? Math.min(Math.round(W * 0.32), 480)
   : isCompact
    ? Math.min(Math.round(W * 0.37), 252)
    : Math.min(Math.round(W * 0.40), 460);
  return rectBox(railW + 10, st + (isCompact ? 46 : 50), pillW, pillH);
 }
 if (screenKey === "14_ARENA_PVP_AND_CREDITS") {
  return rectBox(sl, H - sb - pillH - 2, pillW, pillH);
 }
 return rectBox(sl, st + 4, pillW, pillH);
}
export function formatVictoryDuelReport(duelReport, { colorblindMode = "NONE" } = {}) {
 if (!duelReport || typeof duelReport !== "object") return null;
 const cbMode = normalizeColorblindMode(colorblindMode);
 const cbPal = resolveColorblindPalette(cbMode);
 const rawGrade = String(duelReport.grade || "B").trim().toUpperCase();
 let grade = "B";
 if (rawGrade.startsWith("S+") || rawGrade === "S_PLUS" || rawGrade === "FLAWLESS") grade = "S+";
 else if (rawGrade === "S") grade = "S";
 else if (rawGrade === "A") grade = "A";
 else if (rawGrade === "B") grade = "B";
 else if (rawGrade === "C") grade = "C";
 const damageTaken = Math.max(0, Math.round(Number(duelReport.damageTaken ?? 0) || 0));
 const flawlessVictory =
  duelReport.flawlessVictory !== undefined ? Boolean(duelReport.flawlessVictory) : damageTaken === 0;
 const perfectParries = Math.max(0, Math.trunc(Number(duelReport.perfectParries ?? 0) || 0));
 const normalParries = Math.max(0, Math.trunc(Number(duelReport.normalParries ?? 0) || 0));
 const totalParries =
  duelReport.parries !== undefined
   ? Math.max(0, Math.trunc(Number(duelReport.parries) || 0))
   : perfectParries + normalParries;
 const dodges = Math.max(
  0,
  Math.trunc(Number(duelReport.dodgeBreaks ?? duelReport.dodges ?? 0) || 0)
 );
 const maxCombo = Math.max(
  0,
  Math.trunc(Number(duelReport.maxComboChain ?? duelReport.maxCombo ?? 0) || 0)
 );
 const flawlessBonusGold = Math.max(
  0,
  Math.round(Number(duelReport.flawlessBonusGold ?? 0) || 0)
 );
 const defaultColors = {
  "S+": { fg: "#FFE484", border: "#F6C958", sealLabel: flawlessVictory ? "S+ FLAWLESS" : "S+ RANK", emblem: "★" },
  S: { fg: "#7CE8FF", border: "#EEC462", sealLabel: "S RANK", emblem: "✦" },
  A: { fg: "#7EFFB2", border: "#4ED16E", sealLabel: "A RANK", emblem: "◆" },
  B: { fg: "#B8DCFF", border: "#78A8D8", sealLabel: "B RANK", emblem: "◇" },
  C: { fg: "#D8C098", border: "#988668", sealLabel: "C RANK", emblem: "•" },
 };
 const cbColors = {
  "S+": {
   fg: cbMode === "TRITANOPIA" ? "#FFE8F0" : "#F0E442",
   border: cbPal.playerHp,
   sealLabel: flawlessVictory ? "S+ FLAWLESS" : "S+ RANK",
   emblem: "★",
  },
  S: { fg: cbPal.playerHp, border: cbPal.playerHp, sealLabel: "S RANK", emblem: "✦" },
  A: { fg: cbPal.playerHp, border: "#A8E6FF", sealLabel: "▲ A RANK", emblem: "▲" },
  B: { fg: "#E69F00", border: "#E69F00", sealLabel: "◇ B RANK", emblem: "◇" },
  C: { fg: cbPal.enemyHp, border: "#CC79A7", sealLabel: "▼ C RANK", emblem: "▼" },
 };
 const tierStyle = (cbMode === "NONE" ? defaultColors : cbColors)[grade] || defaultColors.B;
 const chips = [
  { key: "parries", text: `PARRIES ${totalParries}`, color: cbMode === "NONE" ? "#9ED8FF" : cbPal.playerHp },
  { key: "dodges", text: `DODGES ${dodges}`, color: cbMode === "NONE" ? "#B8FFE8" : cbPal.playerHp },
  { key: "max-combo", text: `MAX COMBO ${maxCombo}x`, color: cbMode === "NONE" ? "#FFE28C" : tierStyle.fg },
 ];
 if (flawlessVictory || flawlessBonusGold > 0) {
  chips.push({
   key: "flawless-gold",
   text: `+${flawlessBonusGold.toLocaleString("en-US")} FLAWLESS GOLD`,
   color: cbMode === "NONE" ? "#FFE88A" : (cbMode === "TRITANOPIA" ? "#56B4E9" : "#F0E442"),
   isFlawlessGold: true,
  });
 }
 return {
  grade,
  flawlessVictory,
  sealText: `${tierStyle.emblem} ${tierStyle.sealLabel}`.trim(),
  sealLabel: tierStyle.sealLabel,
  sealColor: tierStyle.fg,
  sealBorder: tierStyle.border,
  totalParries,
  perfectParries,
  dodges,
  maxCombo,
  flawlessBonusGold,
  chips,
 };
}
export const UI_SCREENS = Object.freeze({
 TITLE: "TITLE",
 CUTSCENE: "CUTSCENE",
 EXPLORATION: "EXPLORATION",
 COMBAT: "COMBAT",
 CHARACTER_STORE: "CHARACTER_STORE",
 VICTORY: "VICTORY",
 DEFEAT: "DEFEAT",
 BLOODLINE_CARD: "BLOODLINE_CARD",
 THRONE_CHOICE: "THRONE_CHOICE",
 HOLOGRAM_CONSOLE: "HOLOGRAM_CONSOLE",
 CREDITS: "CREDITS",
 ARENA_PVP: "ARENA_PVP",
});
export const RESPONSIVE_5_VIEWPORTS = Object.freeze([
 Object.freeze({
  id: "IPHONE_SE_COMPACT",
  label: "iPhone SE Compact Landscape (667x375)",
  width: 667,
  height: 375,
  dpr: 2.0,
  compact: true,
  minTouchPx: 36,
  safeInsets: Object.freeze({ top: 0, right: 12, bottom: 8, left: 12 }),
 }),
 Object.freeze({
  id: "IPHONE_16_PRO_MAX",
  label: "iPhone 16 Pro Max Landscape (932x430)",
  width: 932,
  height: 430,
  dpr: 3.0,
  compact: false,
  minTouchPx: 40,
  safeInsets: Object.freeze({ top: 0, right: 44, bottom: 21, left: 44 }),
 }),
 Object.freeze({
  id: "IPAD_AIR",
  label: "iPad Air Landscape (1180x820)",
  width: 1180,
  height: 820,
  dpr: 2.0,
  compact: false,
  minTouchPx: 40,
  safeInsets: Object.freeze({ top: 20, right: 20, bottom: 20, left: 20 }),
 }),
 Object.freeze({
  id: "MACBOOK_PRO",
  label: "MacBook Pro Desktop (1440x900)",
  width: 1440,
  height: 900,
  dpr: 2.0,
  compact: false,
  minTouchPx: 40,
  safeInsets: Object.freeze({ top: 0, right: 16, bottom: 14, left: 16 }),
 }),
 Object.freeze({
  id: "QHD_27_DESKTOP",
  label: 'QHD 27" Desktop (2560x1440)',
  width: 2560,
  height: 1440,
  dpr: 2.0,
  compact: false,
  minTouchPx: 40,
  safeInsets: Object.freeze({ top: 0, right: 24, bottom: 18, left: 24 }),
 }),
]);
export const ALL_14_SCREEN_LAYOUT_IDS = Object.freeze([
 "01_TITLE",
 "02_CUTSCENE",
 "03_EXPLORATION",
 "04_COMBAT_HUD",
 "05_COMBAT_PAUSE",
 "06_MAGIC_RUNE_CANVAS",
 "07_CHARACTER_STORE",
 "08_STORE_STATS",
 "09_STORE_OPTIONS",
 "10_VICTORY",
 "11_DEFEAT",
 "12_BLOODLINE_CARD",
 "13_THRONE_AND_HOLOGRAM",
 "14_ARENA_PVP_AND_CREDITS",
]);
export const LOADING_TACTICAL_TIPS = Object.freeze([
 "PARRY INCOMING STRIKES BY SWIPING DIRECTLY AGAINST THE TITAN'S BLADE ARC.",
 "PAN ACROSS EVERY CITADEL CHAMBER BEFORE ENGAGING TO CLAIM HIDDEN GOLD & POTIONS.",
 "MASTER EQUIPPED WEAPONS, SHIELDS & RINGS TO EARN PERMANENT SKILL POINTS.",
 "HOLD CENTER SHIELD TO WEATHER HEAVY COMBOS, THEN DODGE ELEMENTAL UNBLOCKABLES.",
 "STRIKE GLOWING STAB RINGS DURING STAGGER WINDOWS FOR MASSIVE CRITICAL DAMAGE.",
]);
export class UIManager {
 constructor({ root = null, audio = null, saveSystem = null } = {}) {
  this.root = root;
  this.audio = audio;
  this.saveSystem = saveSystem || new SaveSystem();
  this.lastExportedBackupJSON = null;
  this.activeScreen = null;
  this.inputMode = "TOUCH";
  this._lastNonGamepadMode = "TOUCH";
  this.listeners = new Map();
  this._toastTimer = null;
  this._gamepadCleanup = null;
  this._escapeCleanup = null;
  this._applyingAccessibility = false;
  this._zetaTelemetry = null;
  this.zetaPillEl = null;
  this._portraitGuardActive = false;
  this._allowPortraitOverride = null;
  this.loadingScreenEl = null;
  this._loadingNodes = null;
  this._loadingFadeTimer = null;
  this._loadingTipIndex = -1;
  this._loadingScreenState = {
   visible: false,
   fadingOut: false,
   title: "THE CITADEL — PREPARING DUEL",
   subtitle: "",
   progressPct: 0,
   tip: LOADING_TACTICAL_TIPS[0],
  };
  this.accessibilityOptions = this._loadPersistedAccessibilityOptions(root);
  const dispatch = (action, payload) => this.emit(action, payload);
  this.titleScreen = new TitleScreen({ onAction: dispatch, audio });
  this.cutscenePlayer = new CutscenePlayer({ onAction: dispatch, audio });
  this.explorationHUD = new ExplorationHUD({ onAction: dispatch, audio });
  this.combatHUD = new CombatHUD({ onAction: dispatch, audio });
  this.characterStoreUI = new CharacterStoreUI({ onAction: dispatch, audio });
  this.modals = new VictoryDefeatModals({ onAction: dispatch, audio });
  this.arenaHUD = new ArenaPvPHUD({ onAction: dispatch, audio });
  this._lastVictorySummary = null;
  const origShowVictory = this.modals.showVictory.bind(this.modals);
  this.modals.showVictory = (summary = {}) => {
   this._lastVictorySummary = summary;
   origShowVictory(summary);
   this._augmentVictoryRankSeal(summary);
   this.syncAccessibleSemantics();
  };
  const wrapRenderSync = (obj, methodName) => {
   if (!obj || typeof obj[methodName] !== "function") return;
   const orig = obj[methodName].bind(obj);
   obj[methodName] = (...args) => {
    const out = orig(...args);
    this.syncAccessibleSemantics();
    return out;
   };
  };
  wrapRenderSync(this.titleScreen, "_render");
  wrapRenderSync(this.explorationHUD, "_render");
  wrapRenderSync(this.combatHUD, "_syncDOM");
  wrapRenderSync(this.characterStoreUI, "_render");
  wrapRenderSync(this.arenaHUD, "_render");
  wrapRenderSync(this.cutscenePlayer, "_renderCutsceneLine");
  wrapRenderSync(this.cutscenePlayer, "playCredits");
  wrapRenderSync(this.modals, "_renderDefeat");
  wrapRenderSync(this.modals, "_renderThroneChoice");
  if (this.root) {
   this.mount(this.root);
  }
 }
 mount(rootElement) {
  this.root = rootElement;
  this.root.classList.add("ib-ui-root");
  const doc = this.root.ownerDocument;
  const allowPortrait = this._isPortraitAllowedByQuery();
  this.portraitGuard = doc.createElement("div");
  this.portraitGuard.className = allowPortrait
   ? "ib-portrait-guard force-dismissed"
   : "ib-portrait-guard";
  this.portraitGuard.setAttribute("data-portrait-guard", "true");
  this.portraitGuard.setAttribute("data-portrait-active", "false");
  this.portraitGuard.setAttribute("aria-hidden", "true");
  this.portraitGuard.innerHTML = `
   <div class="ib-portrait-card">
    <div class="ib-portrait-filigree" aria-hidden="true">
     <span class="ib-portrait-filigree-line"></span>
     <span class="ib-portrait-filigree-gem">◆</span>
     <span class="ib-portrait-filigree-line is-right"></span>
    </div>
    <div class="ib-rotate-glyph-stage" aria-hidden="true">
     <div class="ib-rotate-orbit-ring"></div>
     <div class="ib-rotate-glyph">
      <svg viewBox="0 0 96 58" width="96" height="58" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
       <rect x="3" y="3" width="90" height="52" rx="11" stroke="#EEC462" stroke-width="2.6" fill="rgba(9, 15, 25, 0.92)" />
       <rect x="7" y="7" width="82" height="44" rx="7.5" stroke="rgba(107, 228, 255, 0.42)" stroke-width="1.1" />
       <rect x="11.5" y="22.5" width="4.2" height="13" rx="2.1" fill="#FFE28C" opacity="0.88" />
       <path d="M36 29L60 29M60 29L53 22.5M60 29L53 35.5" stroke="#6BE4FF" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
     </div>
    </div>
    <div class="ib-portrait-kicker">CITADEL WIDESCREEN PRESENTATION</div>
    <div class="ib-portrait-title">ROTATE DEVICE TO LANDSCAPE</div>
    <div class="ib-portrait-sub">Ebbsworn is made for widescreen landscape. Rotate your phone horizontally to resume.</div>
    <div class="ib-portrait-filigree" aria-hidden="true">
     <span class="ib-portrait-filigree-line"></span>
     <span class="ib-portrait-filigree-gem">❖</span>
     <span class="ib-portrait-filigree-line is-right"></span>
    </div>
   </div>
  `;
  this.root.appendChild(this.portraitGuard);
  this.toastEl = doc.createElement("div");
  this.toastEl.className = "ib-achievement-toast is-hidden";
  this.toastEl.style.display = "none";
  this.root.appendChild(this.toastEl);
  this.zetaPillEl = doc.createElement("div");
  this.zetaPillEl.className = "ib-zeta-hud-pill is-hidden";
  this.zetaPillEl.setAttribute("data-zeta-hud-pill", "true");
  this.zetaPillEl.setAttribute("data-zeta-active", "false");
  this.zetaPillEl.setAttribute("aria-hidden", "true");
  this.zetaPillEl.style.display = "none";
  this.root.appendChild(this.zetaPillEl);
  this._mountLoadingScreen(doc);
  this.titleScreen.mount(this.root);
  this.cutscenePlayer.mount(this.root);
  this.explorationHUD.mount(this.root);
  this.combatHUD.mount(this.root);
  this.characterStoreUI.mount(this.root);
  this.modals.mount(this.root);
  this.arenaHUD.mount(this.root);
  this.on("OPEN_MAGIC_CANVAS", () => this.audio?.setSlowMoDucking?.(true));
  this.on("SUBMIT_MAGIC_RUNE_STROKES", () => this.audio?.setSlowMoDucking?.(false));
  this.on("EXPORT_SAVE_BACKUP", () => this.exportSaveBackup());
  this.on("IMPORT_SAVE_BACKUP", (payload) => {
   if (payload && Object.prototype.hasOwnProperty.call(payload, "json")) {
    this.importSaveBackup(payload.json);
   }
  });
  this.on("LOCKED_CHEST_PROMPT", (payload) => {
   this.showLockedChestToast(payload?.message || "REQUIRES SKELETON KEY");
  });
  this.on("SET_COACHING_HINTS", (payload) => {
   const enabled = Boolean(payload?.enabled);
   this.combatHUD?.update?.({ coachingHintsEnabled: enabled });
   this.characterStoreUI?.update?.({ coachingHintsEnabled: enabled });
  });
  this.on("SET_ACCESSIBILITY_OPTIONS", (payload) => {
   if (this._applyingAccessibility) return;
   this.setAccessibilityOptions(payload || {}, { fromSubScreenEvent: true });
  });
  this.on("OPEN_SAVE_SLOTS", (payload) => {
   this.openSaveSlotsModal(payload || {});
  });
  const activeWin = doc?.defaultView || (typeof window !== "undefined" ? window : null);
  this._bindGamepadEvents(activeWin);
  this._bindEscapeEvents(activeWin);
  this.root.setAttribute?.("data-input-mode", this.inputMode);
  this._syncAccessibilityAttributes();
  this.combatHUD?.update?.({
   colorblindMode: this.accessibilityOptions.colorblindMode,
   reducedMotionScale: this.accessibilityOptions.reducedMotionScale,
   subtitleSize: this.accessibilityOptions.subtitleSize,
  });
  this.characterStoreUI?.update?.({
   colorblindMode: this.accessibilityOptions.colorblindMode,
   reducedMotionScale: this.accessibilityOptions.reducedMotionScale,
   subtitleSize: this.accessibilityOptions.subtitleSize,
  });
  this.syncAccessibleSemantics();
  return this;
 }
 _isPortraitAllowedByQuery() {
  if (this._allowPortraitOverride !== null) {
   return Boolean(this._allowPortraitOverride);
  }
  const win =
   this.root?.ownerDocument?.defaultView ||
   (typeof window !== "undefined" ? window : null);
  const rawSearch =
   win?.location?.search ??
   (typeof location !== "undefined" ? location.search : "");
  if (!rawSearch) return false;
  try {
   return new URLSearchParams(String(rawSearch)).get("allow_portrait") === "1";
  } catch {
   return String(rawSearch).includes("allow_portrait=1");
  }
 }
 setPortraitGuardActive(active = false, { allowPortrait = undefined } = {}) {
  if (allowPortrait !== undefined) {
   this._allowPortraitOverride = Boolean(allowPortrait);
  }
  const dismissed = this._isPortraitAllowedByQuery();
  const next = dismissed ? false : Boolean(active);
  this._portraitGuardActive = next;
  if (this.portraitGuard) {
   this.portraitGuard.classList.toggle("force-dismissed", dismissed);
   this.portraitGuard.classList.toggle("force-visible", next);
   this.portraitGuard.setAttribute("data-portrait-active", next ? "true" : "false");
   this.portraitGuard.setAttribute("aria-hidden", next ? "false" : "true");
  }
  this.root?.setAttribute?.("data-portrait-active", next ? "true" : "false");
  return next;
 }
 isPortraitGuardActive() {
  return Boolean(this._portraitGuardActive);
 }
 _mountLoadingScreen(doc) {
  if (!doc || !this.root) return;
  const overlay = doc.createElement("div");
  overlay.className = "ib-loading-screen is-hidden";
  overlay.setAttribute("data-ib-loading-screen", "true");
  overlay.setAttribute("data-loading-visible", "false");
  overlay.setAttribute("data-loading-fading", "false");
  overlay.setAttribute("aria-hidden", "true");
  overlay.style.display = "none";
  const vignette = doc.createElement("div");
  vignette.className = "ib-loading-vignette";
  vignette.setAttribute("aria-hidden", "true");
  const center = doc.createElement("div");
  center.className = "ib-loading-center";
  const crest = doc.createElement("div");
  crest.className = "ib-loading-crest";
  crest.setAttribute("data-loading-crest", "true");
  crest.setAttribute("aria-hidden", "true");
  const outerRing = doc.createElement("div");
  outerRing.className = "ib-loading-crest-outer";
  const innerRing = doc.createElement("div");
  innerRing.className = "ib-loading-crest-inner";
  const glyph = doc.createElement("div");
  glyph.className = "ib-loading-crest-glyph";
  glyph.innerHTML = `<svg viewBox="0 0 36 48" width="30" height="40" fill="none"><path d="M18 3L21.5 11L20 31H16L14.5 11L18 3Z" fill="#FFE69A" stroke="#C59638" stroke-width="1.2"/><path d="M9 31H27L24 34.5H12L9 31Z" fill="#EEC462"/><rect x="16.4" y="34.5" width="3.2" height="8" rx="1" fill="#A97926"/><circle cx="18" cy="44" r="2.2" fill="#6BE4FF"/></svg>`;
  crest.append(outerRing, innerRing, glyph);
  const kicker = doc.createElement("div");
  kicker.className = "ib-loading-kicker";
  kicker.textContent = "EBBSWORN • SLACK WATER";
  const titleEl = doc.createElement("div");
  titleEl.className = "ib-loading-title";
  titleEl.setAttribute("data-loading-title", "true");
  titleEl.textContent = this._loadingScreenState.title;
  const subtitleEl = doc.createElement("div");
  subtitleEl.className = "ib-loading-subtitle is-hidden";
  subtitleEl.setAttribute("data-loading-subtitle", "true");
  const progWrap = doc.createElement("div");
  progWrap.className = "ib-loading-progress-wrap";
  progWrap.setAttribute("data-loading-progress", "true");
  const track = doc.createElement("div");
  track.className = "ib-loading-bar-track";
  const fill = doc.createElement("div");
  fill.className = "ib-loading-bar-fill";
  fill.setAttribute("data-loading-bar-fill", "true");
  fill.style.width = "0%";
  track.appendChild(fill);
  const pctEl = doc.createElement("div");
  pctEl.className = "ib-loading-pct";
  pctEl.setAttribute("data-loading-pct", "true");
  pctEl.textContent = "0%";
  progWrap.append(track, pctEl);
  const tipEl = doc.createElement("div");
  tipEl.className = "ib-loading-tip";
  tipEl.setAttribute("data-loading-tip", "true");
  tipEl.textContent = this._loadingScreenState.tip;
  center.append(crest, kicker, titleEl, subtitleEl, progWrap, tipEl);
  overlay.append(vignette, center);
  this.root.appendChild(overlay);
  this.loadingScreenEl = overlay;
  this._loadingNodes = { titleEl, subtitleEl, fill, pctEl, tipEl };
 }
 setLoadingScreen(spec = {}) {
  const normalized =
   typeof spec === "boolean"
    ? { visible: spec }
    : spec === null
     ? { visible: false }
     : { ...spec };
  const nextVisible = normalized.visible !== undefined ? Boolean(normalized.visible) : true;
  const immediate = Boolean(normalized.immediate);
  const el = this.loadingScreenEl;
  const nodes = this._loadingNodes;
  if (!nextVisible) {
   if (this._loadingFadeTimer) {
    clearTimeout(this._loadingFadeTimer);
    this._loadingFadeTimer = null;
   }
   const wasMountedVisible = Boolean(
    el && (!el.classList.contains("is-hidden") || this._loadingScreenState.visible)
   );
   this._loadingScreenState.visible = false;
   this._loadingScreenState.progressPct = 100;
   if (nodes) {
    nodes.fill.style.width = "100%";
    nodes.pctEl.textContent = "100%";
   }
   this.root?.setAttribute?.("data-loading-active", "false");
   if (!el || immediate || !wasMountedVisible) {
    this._loadingScreenState.fadingOut = false;
    if (el) {
     el.classList.remove("is-fading-out");
     el.classList.add("is-hidden");
     el.style.display = "none";
     el.setAttribute("data-loading-visible", "false");
     el.setAttribute("data-loading-fading", "false");
     el.setAttribute("aria-hidden", "true");
    }
    return this.getLoadingScreenState();
   }
   this._loadingScreenState.fadingOut = true;
   el.classList.add("is-fading-out");
   el.setAttribute("data-loading-visible", "false");
   el.setAttribute("data-loading-fading", "true");
   el.setAttribute("aria-hidden", "true");
   const timer = setTimeout(() => {
    this._loadingFadeTimer = null;
    this._loadingScreenState.fadingOut = false;
    if (!this.loadingScreenEl || this._loadingScreenState.visible) return;
    this.loadingScreenEl.classList.remove("is-fading-out");
    this.loadingScreenEl.classList.add("is-hidden");
    this.loadingScreenEl.style.display = "none";
    this.loadingScreenEl.setAttribute("data-loading-fading", "false");
   }, 180);
   timer?.unref?.();
   this._loadingFadeTimer = timer;
   return this.getLoadingScreenState();
  }
  if (this._loadingFadeTimer) {
   clearTimeout(this._loadingFadeTimer);
   this._loadingFadeTimer = null;
  }
  const wasVisible = Boolean(this._loadingScreenState.visible);
  this._loadingScreenState.visible = true;
  this._loadingScreenState.fadingOut = false;
  if (normalized.title !== undefined && normalized.title !== null) {
   this._loadingScreenState.title = String(normalized.title).trim() || "THE CITADEL — PREPARING DUEL";
  } else if (!wasVisible && !this._loadingScreenState.title) {
   this._loadingScreenState.title = "THE CITADEL — PREPARING DUEL";
  }
  if (normalized.subtitle !== undefined) {
   this._loadingScreenState.subtitle = String(normalized.subtitle || "").trim();
  } else if (!wasVisible) {
   this._loadingScreenState.subtitle = "";
  }
  if (normalized.progressPct !== undefined && normalized.progressPct !== null) {
   this._loadingScreenState.progressPct = Math.max(0, Math.min(100, Number(normalized.progressPct) || 0));
  } else if (!wasVisible) {
   this._loadingScreenState.progressPct = 18;
  }
  if (normalized.tip !== undefined && normalized.tip !== null && String(normalized.tip).trim()) {
   this._loadingScreenState.tip = String(normalized.tip).trim();
  } else if (!wasVisible) {
   this._loadingTipIndex = (this._loadingTipIndex + 1) % LOADING_TACTICAL_TIPS.length;
   this._loadingScreenState.tip = LOADING_TACTICAL_TIPS[this._loadingTipIndex];
  }
  if (nodes) {
   nodes.titleEl.textContent = this._loadingScreenState.title;
   const sub = this._loadingScreenState.subtitle;
   nodes.subtitleEl.textContent = sub;
   nodes.subtitleEl.classList.toggle("is-hidden", !sub);
   const pct = Math.round(this._loadingScreenState.progressPct);
   nodes.fill.style.width = `${pct}%`;
   nodes.pctEl.textContent = `${pct}%`;
   nodes.tipEl.textContent = this._loadingScreenState.tip;
  }
  if (el) {
   el.classList.remove("is-hidden", "is-fading-out");
   el.style.display = "flex";
   el.setAttribute("data-loading-visible", "true");
   el.setAttribute("data-loading-fading", "false");
   el.setAttribute("aria-hidden", "false");
  }
  this.root?.setAttribute?.("data-loading-active", "true");
  return this.getLoadingScreenState();
 }
 hideLoadingScreen({ immediate = false } = {}) {
  return this.setLoadingScreen({ visible: false, immediate });
 }
 isLoadingScreenVisible() {
  return Boolean(this._loadingScreenState?.visible);
 }
 getLoadingScreenState() {
  return { ...this._loadingScreenState };
 }
 _loadPersistedAccessibilityOptions(rootHint = null) {
  const win =
   rootHint?.ownerDocument?.defaultView ||
   this.root?.ownerDocument?.defaultView ||
   (typeof window !== "undefined" ? window : null);
  let prefersReduced = false;
  try {
   prefersReduced = Boolean(win?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
  } catch {}
  const defaults = {
   colorblindMode: "NONE",
   reducedMotionScale: prefersReduced ? 0.0 : 1.0,
   subtitleSize: "STANDARD",
  };
  try {
   const backend =
    this.saveSystem?.storageBackend ||
    this.saveSystem?.storage ||
    (typeof localStorage !== "undefined" ? localStorage : null);
   migrateLegacyStorageKeys(backend);
   const raw = backend?.getItem?.(ACCESSIBILITY_STORAGE_KEY);
   if (raw) {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
     return {
      colorblindMode: normalizeColorblindMode(parsed.colorblindMode ?? defaults.colorblindMode),
      reducedMotionScale: normalizeReducedMotionScale(
       parsed.reducedMotionScale,
       defaults.reducedMotionScale
      ),
      subtitleSize: normalizeSubtitleSize(parsed.subtitleSize ?? defaults.subtitleSize),
     };
    }
   }
  } catch {}
  return defaults;
 }
 _syncAccessibilityAttributes() {
  const opts = this.accessibilityOptions || {
   colorblindMode: "NONE",
   reducedMotionScale: 1.0,
   subtitleSize: "STANDARD",
  };
  const pal = resolveColorblindPalette(opts.colorblindMode);
  const motionStr = opts.reducedMotionScale.toFixed(1);
  const subScaleStr = opts.subtitleSize === "LARGE" ? "1.25" : "1";
  for (const target of [
   this.root,
   this.combatHUD?.el,
   this.characterStoreUI?.el,
   this.cutscenePlayer?.el,
  ]) {
   if (!target) continue;
   target.setAttribute?.("data-colorblind-mode", opts.colorblindMode);
   target.setAttribute?.("data-reduced-motion-scale", motionStr);
   target.setAttribute?.("data-subtitle-size", opts.subtitleSize);
  }
  for (const styleHost of [this.root?.style, this.root?.ownerDocument?.documentElement?.style]) {
   if (!styleHost?.setProperty) continue;
   styleHost.setProperty("--ib-cb-player-hp", pal.playerHp);
   styleHost.setProperty("--ib-cb-enemy-hp", pal.enemyHp);
   styleHost.setProperty("--ib-cb-pos-delta", pal.posDelta);
   styleHost.setProperty("--ib-cb-neg-delta", pal.negDelta);
   styleHost.setProperty("--ib-cb-stab-ring", pal.stabRing);
   styleHost.setProperty("--ib-subtitle-scale", subScaleStr);
   styleHost.setProperty("--ib-motion-scale", motionStr);
  }
 }
 setAccessibilityOptions(patch = {}, { fromSubScreenEvent = false } = {}) {
  const prev = this.accessibilityOptions || {
   colorblindMode: "NONE",
   reducedMotionScale: 1.0,
   subtitleSize: "STANDARD",
  };
  const next = {
   colorblindMode:
    patch?.colorblindMode !== undefined
     ? normalizeColorblindMode(patch.colorblindMode)
     : prev.colorblindMode,
   reducedMotionScale:
    patch?.reducedMotionScale !== undefined
     ? normalizeReducedMotionScale(patch.reducedMotionScale, prev.reducedMotionScale)
     : prev.reducedMotionScale,
   subtitleSize:
    patch?.subtitleSize !== undefined
     ? normalizeSubtitleSize(patch.subtitleSize)
     : prev.subtitleSize,
  };
  this.accessibilityOptions = next;
  try {
   const backend =
    this.saveSystem?.storageBackend ||
    this.saveSystem?.storage ||
    (typeof localStorage !== "undefined" ? localStorage : null);
   backend?.setItem?.(ACCESSIBILITY_STORAGE_KEY, JSON.stringify(next));
  } catch {}
  this._syncAccessibilityAttributes();
  this.combatHUD?.update?.({
   colorblindMode: next.colorblindMode,
   reducedMotionScale: next.reducedMotionScale,
   subtitleSize: next.subtitleSize,
  });
  this.characterStoreUI?.update?.({
   colorblindMode: next.colorblindMode,
   reducedMotionScale: next.reducedMotionScale,
   subtitleSize: next.subtitleSize,
  });
  if (this.activeScreen === UI_SCREENS.VICTORY && this._lastVictorySummary) {
   this._augmentVictoryRankSeal(this._lastVictorySummary);
  }
  const eventPayload = {
   ...(patch && typeof patch === "object" ? patch : {}),
   ...next,
  };
  this._applyingAccessibility = true;
  try {
   this.emit("ACCESSIBILITY_CHANGED", eventPayload);
   this.emit("ACCESSIBILITY_OPTIONS_CHANGED", eventPayload);
  } finally {
   this._applyingAccessibility = false;
  }
  return this.getAccessibilityOptions();
 }
 getAccessibilityOptions() {
  return { ...this.accessibilityOptions };
 }
 setStoreFilter(filterMode = "ALL") {
  return this.characterStoreUI?.setStoreFilter?.(filterMode) || "ALL";
 }
 getStoreFilter() {
  return this.characterStoreUI?.getStoreFilter?.() || "ALL";
 }
 updateZetaRealtimeOverlay(telemetry = null) {
  if (
   !telemetry ||
   typeof telemetry !== "object" ||
   telemetry.active === false ||
   telemetry.enabled === false
  ) {
   this._zetaTelemetry = null;
   if (this.zetaPillEl) {
    this.zetaPillEl.textContent = "";
    this.zetaPillEl.style.display = "none";
    this.zetaPillEl.setAttribute("data-zeta-active", "false");
    this.zetaPillEl.classList.add("is-hidden");
   }
   return null;
  }
  const text = formatZetaOverlayText(telemetry);
  const winMs = Math.max(
   1,
   Math.round(Number(telemetry.windowMs ?? telemetry.actionWindowMs ?? 200) || 200)
  );
  const goal = String(
   telemetry.goal ??
    telemetry.strategicGoal ??
    telemetry.brainGoal ??
    telemetry.phaseGoal ??
    "EXPLORE"
  )
   .trim()
   .toUpperCase()
   .slice(0, 22);
  const action = String(
   telemetry.action ??
    telemetry.currentAction ??
    telemetry.activeSlice ??
    telemetry.intent ??
    "HOLD"
  )
   .trim()
   .toUpperCase()
   .slice(0, 22);
  this._zetaTelemetry = {
   active: true,
   windowMs: winMs,
   goal,
   action,
   text,
  };
  if (this.zetaPillEl) {
   this.zetaPillEl.textContent = text;
   this.zetaPillEl.setAttribute("data-zeta-active", "true");
   this.zetaPillEl.setAttribute("data-zeta-window-ms", String(winMs));
   this.zetaPillEl.setAttribute("data-zeta-goal", goal);
   this.zetaPillEl.setAttribute("data-zeta-action", action);
   this.zetaPillEl.style.display = "inline-flex";
   this.zetaPillEl.classList.remove("is-hidden");
  }
  return { ...this._zetaTelemetry };
 }
 updateZetaOverlay(telemetry = null) {
  return this.updateZetaRealtimeOverlay(telemetry);
 }
 getZetaRealtimeTelemetry() {
  return this._zetaTelemetry ? { ...this._zetaTelemetry } : null;
 }
 _augmentVictoryRankSeal(summary = {}) {
  if (!this.modals?.el) return null;
  const existing = this.modals.el.querySelector("[data-victory-duel-craft]");
  if (existing) existing.remove();
  const rawReport =
   summary?.duelReport ?? summary?.duelPerformanceReport ?? summary?.performanceReport ?? null;
  if (!rawReport || typeof rawReport !== "object") return null;
  const cbMode = this.accessibilityOptions?.colorblindMode || "NONE";
  const formatted = formatVictoryDuelReport(rawReport, { colorblindMode: cbMode });
  if (!formatted) return null;
  const doc = this.modals.el.ownerDocument;
  const victoryCard = this.modals.el.querySelector(".ib-victory-card") || this.modals.el;
  const strip = doc.createElement("div");
  strip.className = `ib-victory-rank-strip is-grade-${formatted.grade.replace("+", "-plus").toLowerCase()}${
   formatted.flawlessVictory ? " is-flawless" : ""
  }`;
  strip.setAttribute("data-victory-duel-craft", "true");
  strip.setAttribute("data-colorblind-mode", cbMode);
  const seal = doc.createElement("div");
  seal.className = "ib-victory-rank-seal";
  seal.setAttribute("data-victory-grade", formatted.grade);
  seal.setAttribute("data-flawless", formatted.flawlessVictory ? "true" : "false");
  seal.setAttribute("data-rank-color", formatted.sealColor);
  seal.style.color = formatted.sealColor;
  seal.style.borderColor = formatted.sealBorder;
  seal.textContent = formatted.sealText;
  const masteryWrap = doc.createElement("div");
  masteryWrap.className = "ib-victory-mastery-chips";
  masteryWrap.setAttribute("data-victory-mastery-strip", "true");
  for (const ch of formatted.chips) {
   const pill = doc.createElement("span");
   pill.className = `ib-victory-mastery-chip${ch.isFlawlessGold ? " is-flawless-gold" : ""}`;
   pill.setAttribute("data-mastery-chip", ch.key);
   pill.setAttribute("data-chip-color", ch.color);
   pill.style.color = ch.color;
   pill.textContent = ch.text;
   masteryWrap.appendChild(pill);
  }
  strip.append(seal, masteryWrap);
  const tallyEl = victoryCard.querySelector("[data-victory-tally]");
  if (tallyEl && typeof victoryCard.insertBefore === "function") {
   victoryCard.insertBefore(strip, tallyEl.nextSibling || null);
  } else if (tallyEl && Array.isArray(victoryCard.children)) {
   const idx = victoryCard.children.indexOf(tallyEl);
   strip.parentNode = victoryCard;
   if (idx >= 0) victoryCard.children.splice(idx + 1, 0, strip);
   else victoryCard.children.push(strip);
  } else {
   victoryCard.appendChild(strip);
  }
  return formatted;
 }
 setInputMode(mode = "TOUCH") {
  const raw = String(mode || "TOUCH").trim().toUpperCase();
  let norm = "TOUCH";
  if (raw === "GAMEPAD" || raw === "CONTROLLER") norm = "GAMEPAD";
  else if (raw === "KEYBOARD" || raw === "MOUSE" || raw === "DESKTOP") norm = "KEYBOARD";
  if (norm !== "GAMEPAD") {
   this._lastNonGamepadMode = norm;
  }
  this.inputMode = norm;
  this.root?.setAttribute?.("data-input-mode", norm);
  this.combatHUD?.setInputMode?.(norm);
  this._syncControlsGuideCards();
  this.emit("INPUT_MODE_CHANGED", { mode: norm });
  return norm;
 }
 getInputMode() {
  return this.inputMode;
 }
 _bindGamepadEvents(win) {
  if (this._gamepadCleanup) {
   this._gamepadCleanup();
   this._gamepadCleanup = null;
  }
  if (this._escapeCleanup) {
   this._escapeCleanup();
   this._escapeCleanup = null;
  }
  if (!win?.addEventListener) return;
  const onConnected = (e) => {
   const id = e?.gamepad?.id || "";
   this.audio?.playSFX?.("ui_equip");
   this.setInputMode("GAMEPAD");
   this.showControllerToast(true, id);
   this.emit("CONTROLLER_CONNECTED", { id });
  };
  const onDisconnected = (e) => {
   const id = e?.gamepad?.id || "";
   this.audio?.playSFX?.("ui_tap");
   this.setInputMode(this._lastNonGamepadMode || "TOUCH");
   this.showControllerToast(false, id);
   this.emit("CONTROLLER_DISCONNECTED", { id });
  };
  win.addEventListener("gamepadconnected", onConnected);
  win.addEventListener("gamepaddisconnected", onDisconnected);
  this._gamepadCleanup = () => {
   win.removeEventListener?.("gamepadconnected", onConnected);
   win.removeEventListener?.("gamepaddisconnected", onDisconnected);
  };
 }
 showControllerToast(connected = true, controllerId = "") {
  if (!this.toastEl) return;
  const doc = this.toastEl.ownerDocument;
  this.toastEl.innerHTML = "";
  this.toastEl.classList.remove("is-emerald", "is-crimson", "is-key-prompt", "is-controller-toast");
  this.toastEl.classList.add("is-controller-toast");
  const orb = doc.createElement("span");
  orb.className = "ib-ach-trophy-orb";
  orb.setAttribute("aria-hidden", "true");
  orb.textContent = "🎮";
  const copy = doc.createElement("span");
  copy.className = "ib-ach-copy";
  const kicker = doc.createElement("span");
  kicker.className = "ib-ach-kicker";
  const cleanModel = String(controllerId || "").trim().slice(0, 36);
  kicker.textContent = cleanModel
   ? cleanModel.toUpperCase()
   : connected
    ? "GAMEPAD INPUT ACTIVE"
    : "GAMEPAD INPUT ENDED";
  const headline = doc.createElement("span");
  headline.className = "ib-ach-headline";
  headline.textContent = connected ? "CONTROLLER CONNECTED" : "CONTROLLER DISCONNECTED";
  copy.append(kicker, headline);
  this.toastEl.append(orb, copy);
  this.toastEl.style.display = "flex";
  this.toastEl.classList.remove("is-hidden");
  if (this._toastTimer) clearTimeout(this._toastTimer);
  const timer = setTimeout(() => {
   if (!this.toastEl) return;
   this.toastEl.innerHTML = "";
   this.toastEl.textContent = "";
   this.toastEl.style.display = "none";
   this.toastEl.classList.remove("is-emerald", "is-crimson", "is-key-prompt", "is-controller-toast");
   this.toastEl.classList.add("is-hidden");
  }, 3000);
  timer?.unref?.();
  this._toastTimer = timer;
 }
 setSaveSystem(saveSystem) {
  if (saveSystem) this.saveSystem = saveSystem;
  return this;
 }
 exportSaveBackup() {
  if (!this.saveSystem?.exportAllSlotsBundleJSON) return null;
  const json = this.saveSystem.exportAllSlotsBundleJSON();
  this.lastExportedBackupJSON = json;
  try {
   globalThis.navigator?.clipboard?.writeText?.(json)?.catch?.(() => {});
  } catch {}
  try {
   if (typeof Blob === "function" && typeof URL?.createObjectURL === "function" && this.root?.ownerDocument) {
    const doc = this.root.ownerDocument;
    const a = doc.createElement("a");
    if (typeof a.click === "function") {
     const blob = new Blob([json], { type: "application/json" });
     const url = URL.createObjectURL(blob);
     a.href = url;
     a.download = "ebbsworn_saves.json";
     a.click();
     setTimeout(() => URL.revokeObjectURL?.(url), 500);
    }
   }
  } catch {}
  this.showValidationToast("BACKUP EXPORTED • 5 SLOTS SAVED", "emerald", "SAVE BACKUP");
  this.emit("SAVE_BACKUP_EXPORTED", { json });
  return json;
 }
 importSaveBackup(rawJson) {
  if (!this.saveSystem?.importAllSlotsBundleJSON) {
   return { ok: false, error: "NO_SAVE_SYSTEM", importedCount: 0 };
  }
  const res = this.saveSystem.importAllSlotsBundleJSON(rawJson);
  if (res.ok) {
   this.audio?.playSFX?.("ui_mastered");
   if (typeof this.saveSystem.listSlots === "function") {
    const summaries = this.saveSystem.listSlots().map((sl) => ({
     slot: sl.slotIndex + 1,
     label: sl.exists
      ? `Slot ${sl.slotIndex + 1} — BL ${sl.bloodline} • LVL ${sl.level}`
      : `Slot ${sl.slotIndex + 1} — Empty`,
    }));
    this.characterStoreUI?.update?.({ saveSlotsSummary: summaries });
   }
   this.showValidationToast(`BACKUP RESTORED • ${res.importedCount} SLOTS`, "emerald", "5-SLOT BACKUP");
   this.emit("SAVE_BACKUP_RESTORED", res);
  } else {
   this.audio?.playSFX?.("magic_fizzle");
   this.showValidationToast("INVALID BACKUP JSON", "crimson", "IMPORT REJECTED");
   this.emit("SAVE_BACKUP_INVALID", res);
  }
  return res;
 }
 on(action, handler) {
  if (!this.listeners.has(action)) this.listeners.set(action, new Set());
  this.listeners.get(action).add(handler);
  return () => this.listeners.get(action)?.delete(handler);
 }
 emit(action, payload = {}) {
  const handlers = this.listeners.get(action);
  if (handlers) {
   for (const fn of handlers) fn(payload, action);
  }
  const wildcard = this.listeners.get("*");
  if (wildcard) {
   for (const fn of wildcard) fn(action, payload);
  }
  if (action === "OPEN_ACHIEVEMENTS" && this.root) {
   const existingAch = this.root.querySelector?.("[data-achievements-modal]");
   if (existingAch) {
    existingAch.setAttribute?.("role", "dialog");
    existingAch.setAttribute?.("aria-modal", "true");
    if (!existingAch.getAttribute?.("aria-label")) {
     existingAch.setAttribute?.("aria-label", "Achievements");
    }
    this.syncAccessibleSemantics();
   } else if (!wildcard || wildcard.size === 0) {
    this.openAchievementsModal(payload || {});
   }
  }
 }
 showScreen(screenId, options = {}) {
  this._hideAllScreens();
  this.activeScreen = screenId;
  this.root?.setAttribute?.("data-active-screen", String(screenId || ""));
  if (options.autoMusic !== false && this.audio) {
   if (typeof this.audio.transitionMusicForState === "function") {
    this.audio.transitionMusicForState({
     screen: screenId,
     nodeId: options.nodeId || this.explorationHUD.state.nodeId,
     titanId: options.titanId || null,
     rigClass: options.rigClass || null,
     isMiniboss: Boolean(options.isMiniboss),
    });
   } else {
    const trackId = resolveIB1MusicTrack({
     screen: screenId,
     nodeId: options.nodeId || this.explorationHUD.state.nodeId,
     titanId: options.titanId || null,
     rigClass: options.rigClass || null,
    });
    this.audio.playMusic(trackId);
   }
  }
  switch (screenId) {
   case UI_SCREENS.TITLE:
    this.titleScreen.show(options);
    break;
   case UI_SCREENS.CUTSCENE:
    this.cutscenePlayer.playScene(options.scene);
    break;
   case UI_SCREENS.CREDITS:
    this.cutscenePlayer.playCredits(options);
    break;
   case UI_SCREENS.EXPLORATION:
    this.explorationHUD.show();
    break;
   case UI_SCREENS.COMBAT:
    this.combatHUD.show();
    break;
   case UI_SCREENS.CHARACTER_STORE:
    this.characterStoreUI.show(options);
    break;
   case UI_SCREENS.VICTORY:
    this.modals.showVictory(options);
    break;
   case UI_SCREENS.DEFEAT:
    this.modals.showDefeat(options);
    break;
   case UI_SCREENS.BLOODLINE_CARD:
    this.modals.showBloodlineTransition(options);
    break;
   case UI_SCREENS.THRONE_CHOICE:
    this.combatHUD.show(); // Keep Throne Room duel context visible behind diegetic 3D circles
    this.modals.showThroneDiegeticChoice(options);
    break;
   case UI_SCREENS.HOLOGRAM_CONSOLE:
    this.modals.showHologramPrompt(options);
    break;
   case UI_SCREENS.ARENA_PVP:
    this.arenaHUD.show(options);
    break;
   default:
    break;
  }
  this.syncAccessibleSemantics();
 }
 syncAccessibleSemantics() {
  if (!this.root) return;
  this._syncControlsGuideCards();
  const pauseBackdrop = this.combatHUD?.nodes?.pauseHost?.querySelector?.(".ib-modal-backdrop");
  if (pauseBackdrop) {
   pauseBackdrop.setAttribute("role", "dialog");
   pauseBackdrop.setAttribute("aria-modal", "true");
   pauseBackdrop.setAttribute("aria-label", "Combat Paused");
  }
  const optBackdrop = this.characterStoreUI?.el?.querySelector?.("[data-options-modal], .ib-modal-backdrop");
  if (optBackdrop) {
   optBackdrop.setAttribute("role", "dialog");
   optBackdrop.setAttribute("aria-modal", "true");
   if (!optBackdrop.getAttribute("aria-label")) {
    optBackdrop.setAttribute("aria-label", "Options and Lineage Settings");
   }
  }
  if (this.modals?.el && !this.modals.el.classList.contains("is-hidden")) {
   const modBackdrop = this.modals.el.querySelector(".ib-modal-backdrop");
   if (modBackdrop && (this.modals.mode === "VICTORY" || this.modals.mode === "DEFEAT")) {
    modBackdrop.setAttribute("role", "dialog");
    modBackdrop.setAttribute("aria-modal", "true");
    modBackdrop.setAttribute(
     "aria-label",
     this.modals.mode === "VICTORY" ? "Battle Victory Summary" : "Battle Defeat"
    );
   }
  }
  const achModal = this.root.querySelector?.("[data-achievements-modal]");
  if (achModal) {
   achModal.setAttribute("role", "dialog");
   achModal.setAttribute("aria-modal", "true");
   if (!achModal.getAttribute("aria-label")) {
    achModal.setAttribute("aria-label", "Achievements");
   }
  }
  const slotsModal = this.root.querySelector?.("[data-save-slots-modal]");
  if (slotsModal) {
   slotsModal.setAttribute("role", "dialog");
   slotsModal.setAttribute("aria-modal", "true");
   if (!slotsModal.getAttribute("aria-label")) {
    slotsModal.setAttribute("aria-label", "5-Slot Bloodline Save Selector");
   }
  }
  const titanCards = this.arenaHUD?.el?.querySelectorAll?.("[data-pick-titan]") || [];
  for (const card of titanCards) {
   const isSel = card.classList.contains("is-selected");
   card.setAttribute("aria-pressed", isSel ? "true" : "false");
  }
  const ffBtn = this.cutscenePlayer?.el?.querySelector?.("[data-credits-ff]");
  if (ffBtn) {
   const isFast = this.cutscenePlayer.creditsSpeed === 2 || ffBtn.classList.contains("ib-btn-gold");
   ffBtn.setAttribute("aria-pressed", isFast ? "true" : "false");
   if (!ffBtn._ibAriaSynced) {
    ffBtn._ibAriaSynced = true;
    ffBtn.addEventListener("click", () => {
     const nowFast = this.cutscenePlayer.creditsSpeed === 2 || ffBtn.classList.contains("ib-btn-gold");
     ffBtn.setAttribute("aria-pressed", nowFast ? "true" : "false");
    });
   }
  }
  const inspBtn = this.explorationHUD?.el?.querySelector?.(".ib-inspect-btn");
  if (inspBtn) {
   inspBtn.setAttribute("aria-pressed", this.explorationHUD.inspectOpen ? "true" : "false");
   if (!inspBtn.getAttribute("aria-label")) {
    inspBtn.setAttribute("aria-label", "Toggle Area Info");
   }
  }
  const worldNodes = this.root.querySelectorAll?.(".ib-world-node") || [];
  for (const wn of worldNodes) {
   if (!wn.getAttribute("role")) wn.setAttribute("role", "button");
   if (!wn.getAttribute("tabindex")) wn.setAttribute("tabindex", "0");
  }
  const allButtons = this.root.querySelectorAll?.("button") || [];
  for (const btn of allButtons) {
   const existingAria = (btn.getAttribute?.("aria-label") || "").trim();
   if (existingAria.length > 0) continue;
   const directText = String(btn.textContent || "").trim();
   if (directText.length > 0) continue;
   const titleHint = String(btn.title || btn.getAttribute?.("title") || "").trim();
   if (titleHint.length > 0) {
    btn.setAttribute("aria-label", titleHint);
    continue;
   }
   if (btn.classList?.contains("ib-top-sword-notch")) {
    btn.setAttribute("aria-label", "Open Inventory and Character");
   } else if (btn.hasAttribute?.("data-pause-btn")) {
    btn.setAttribute("aria-label", "Pause Combat");
   } else if (btn.hasAttribute?.("data-super-btn")) {
    btn.setAttribute("aria-label", "Trigger Super Attack");
   } else if (btn.hasAttribute?.("data-magic-btn")) {
    btn.setAttribute("aria-label", "Open Magic Rune Canvas");
   } else {
    btn.setAttribute("aria-label", "Action Button");
   }
  }
 }
 _syncControlsGuideCards() {
  const mode = this.inputMode || "TOUCH";
  const storeRef = this.characterStoreUI?.el?.querySelector?.("[data-controls-ref]");
  if (storeRef) {
   upgradeControlsGuideCard(storeRef, { activeInputMode: mode, context: "OPTIONS" });
  }
  const pauseRef = this.combatHUD?.nodes?.pauseHost?.querySelector?.("[data-controls-ref]");
  if (pauseRef) {
   upgradeControlsGuideCard(pauseRef, { activeInputMode: mode, context: "PAUSE" });
  }
 }
 openAchievementsModal({ achievements = null } = {}) {
  if (!this.root?.ownerDocument) return null;
  this.closeAchievementsModal();
  const doc = this.root.ownerDocument;
  const backdrop = doc.createElement("div");
  backdrop.className = "ib-modal-backdrop ib-interactive";
  backdrop.setAttribute("data-achievements-modal", "1");
  backdrop.setAttribute("role", "dialog");
  backdrop.setAttribute("aria-modal", "true");
  backdrop.setAttribute("aria-label", "Game Center Achievements");
  const card = doc.createElement("div");
  card.className = "ib-panel ib-panel-gold ib-modal-card";
  card.style.maxWidth = "600px";
  const title = doc.createElement("div");
  title.className = "ib-dialog-title";
  title.textContent = "GAME CENTER ACHIEVEMENTS (15)";
  const listWrap = doc.createElement("div");
  listWrap.className = "ib-achievements-list";
  const items =
   Array.isArray(achievements) && achievements.length > 0
    ? achievements
    : Array.from({ length: 15 }, (_, idx) => ({
      id: `ach_${String(idx + 1).padStart(2, "0")}`,
      title: `Achievement ${idx + 1}`,
      points: 20,
      unlocked: idx < (this.titleScreen?.state?.unlockedAchievementCount || 0),
     }));
  for (const ach of items) {
   const row = doc.createElement("div");
   row.className = `ib-ach-modal-row${ach.unlocked ? " is-unlocked" : ""}`;
   row.textContent = `${ach.unlocked ? "🏆" : "•"} ${ach.title} (${ach.points || 10}G)`;
   listWrap.appendChild(row);
  }
  const closeBtn = doc.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "ib-btn ib-btn-gold";
  closeBtn.setAttribute("data-close-achievements", "true");
  closeBtn.setAttribute("aria-label", "Close Achievements Dialog");
  closeBtn.textContent = "CLOSE";
  closeBtn.addEventListener("click", () => {
   this.audio?.playSFX?.("ui_tap");
   this.closeAchievementsModal();
   this.emit("CLOSE_ACHIEVEMENTS", {});
  });
  const footer = doc.createElement("div");
  footer.style.cssText = "display:flex;justify-content:center;margin-top:8px;";
  footer.appendChild(closeBtn);
  card.append(title, listWrap, footer);
  backdrop.appendChild(card);
  this.root.appendChild(backdrop);
  this.syncAccessibleSemantics();
  return backdrop;
 }
 closeAchievementsModal() {
  const existing = this.root?.querySelector?.("[data-achievements-modal]");
  if (existing) {
   existing.remove();
   return true;
  }
  return false;
 }
 openSaveSlotsModal({ slots = null, activeSlot = null } = {}) {
  if (!this.root?.ownerDocument) return null;
  this.closeSaveSlotsModal();
  const doc = this.root.ownerDocument;
  const resolvedActive = Number(activeSlot ?? this.characterStoreUI?.state?.activeSlot ?? 1) || 1;
  let resolvedSlots = slots || this.characterStoreUI?.state?.saveSlotsSummary || null;
  if ((!resolvedSlots || !resolvedSlots.length) && typeof this.saveSystem?.listSlots === "function") {
   resolvedSlots = this.saveSystem.listSlots().map((sl) => ({
    slot: sl.slotIndex + 1,
    label: sl.exists
     ? `Slot ${sl.slotIndex + 1} — BL ${sl.bloodline} • LVL ${sl.level}`
     : `Slot ${sl.slotIndex + 1} — Empty`,
   }));
  }
  const modal = mountSaveSlotsModal(doc, {
   slots: resolvedSlots,
   activeSlot: resolvedActive,
   audio: this.audio,
   onAction: (act, p) => this.emit(act, p),
   onSelectSlot: (slotNum) => {
    this.characterStoreUI?.update?.({ activeSlot: slotNum });
    this.titleScreen?.update?.({ activeSlot: slotNum });
    this.closeSaveSlotsModal();
    this.emit("SWITCH_SAVE_SLOT", { slot: slotNum });
   },
   onClose: () => {
    this.closeSaveSlotsModal();
    this.emit("CLOSE_SAVE_SLOTS", {});
   },
  });
  this.root.appendChild(modal);
  this.syncAccessibleSemantics();
  return modal;
 }
 closeSaveSlotsModal() {
  const existing = this.root?.querySelector?.("[data-save-slots-modal]");
  if (existing) {
   existing.remove();
   return true;
  }
  return false;
 }
 _bindEscapeEvents(win) {
  if (this._escapeCleanup) {
   this._escapeCleanup();
   this._escapeCleanup = null;
  }
  if (!win?.addEventListener) return;
  const onKeyDown = (e) => {
   if (!e || (e.key !== "Escape" && e.code !== "Escape")) return;
   const hasGameOrchestrator =
    this.listeners.has("*") && (this.listeners.get("*")?.size || 0) > 0;
   const hasSaveSlotsModal = Boolean(this.root?.querySelector?.("[data-save-slots-modal]"));
   const hasStoreOptionsOpen =
    this.activeScreen === UI_SCREENS.CHARACTER_STORE && Boolean(this.characterStoreUI?.optionsOpen);
   if (hasGameOrchestrator && !hasSaveSlotsModal && !hasStoreOptionsOpen) {
    return;
   }
   const handled = this.handleEscapeKey(e);
   if (handled) {
    e.preventDefault?.();
    e.stopImmediatePropagation?.();
   }
  };
  win.addEventListener("keydown", onKeyDown, true);
  this._escapeCleanup = () => win.removeEventListener?.("keydown", onKeyDown, true);
 }
 handleEscapeKey() {
  if (!this.root) return null;
  if (this.closeAchievementsModal()) {
   this.audio?.playSFX?.("ui_tap");
   this.emit("CLOSE_ACHIEVEMENTS", {});
   return "CLOSED_ACHIEVEMENTS";
  }
  if (this.closeSaveSlotsModal()) {
   this.audio?.playSFX?.("ui_tap");
   this.emit("CLOSE_SAVE_SLOTS", {});
   return "CLOSED_SAVE_SLOTS";
  }
  if (this.activeScreen === UI_SCREENS.CHARACTER_STORE && this.characterStoreUI?.optionsOpen) {
   this.audio?.playSFX?.("ui_tap");
   this.characterStoreUI.optionsOpen = false;
   this.characterStoreUI._render();
   this.emit("CLOSE_OPTIONS", {});
   return "CLOSED_OPTIONS";
  }
  if (this.activeScreen === UI_SCREENS.CHARACTER_STORE) {
   this.audio?.playSFX?.("ui_tap");
   this.showScreen(UI_SCREENS.EXPLORATION, { autoMusic: false });
   this.emit("CLOSE_CHARACTER_HUB", {});
   return "CLOSED_STORE_TO_EXPLORATION";
  }
  if (this.activeScreen === UI_SCREENS.COMBAT && this.combatHUD) {
   this.audio?.playSFX?.("ui_tap");
   this.combatHUD.pauseModalOpen = !this.combatHUD.pauseModalOpen;
   this.combatHUD._syncDOM();
   this.emit(this.combatHUD.pauseModalOpen ? "PAUSE_COMBAT" : "RESUME_COMBAT", {});
   return this.combatHUD.pauseModalOpen ? "OPENED_COMBAT_PAUSE" : "RESUMED_COMBAT";
  }
  return null;
 }
 showAchievementToast(title, points = 10) {
  if (!this.toastEl || !title) return;
  const doc = this.toastEl.ownerDocument;
  this.toastEl.innerHTML = "";
  this.toastEl.classList.remove("is-emerald", "is-crimson", "is-key-prompt", "is-controller-toast");
  const orb = doc.createElement("span");
  orb.className = "ib-ach-trophy-orb";
  orb.setAttribute("aria-hidden", "true");
  orb.textContent = "🏆";
  const copy = doc.createElement("span");
  copy.className = "ib-ach-copy";
  const kicker = doc.createElement("span");
  kicker.className = "ib-ach-kicker";
  kicker.textContent = "ACHIEVEMENT UNLOCKED";
  const headline = doc.createElement("span");
  headline.className = "ib-ach-headline";
  headline.textContent = `${String(title).toUpperCase()} • ${points}G`;
  copy.append(kicker, headline);
  this.toastEl.append(orb, copy);
  this.toastEl.style.display = "flex";
  this.toastEl.classList.remove("is-hidden");
  this.audio?.playSFX?.("ui_mastered");
  if (this._toastTimer) clearTimeout(this._toastTimer);
  this._toastTimer = setTimeout(() => {
   if (!this.toastEl) return;
   this.toastEl.innerHTML = "";
   this.toastEl.textContent = "";
   this.toastEl.style.display = "none";
   this.toastEl.classList.remove("is-emerald", "is-crimson", "is-key-prompt", "is-controller-toast");
   this.toastEl.classList.add("is-hidden");
  }, 3400);
 }
 showValidationToast(headlineText, tone = "emerald", kickerText = "5-SLOT BACKUP") {
  if (!this.toastEl || !headlineText) return;
  const doc = this.toastEl.ownerDocument;
  this.toastEl.innerHTML = "";
  this.toastEl.classList.remove("is-emerald", "is-crimson", "is-key-prompt", "is-controller-toast");
  this.toastEl.classList.add(tone === "crimson" ? "is-crimson" : "is-emerald");
  const orb = doc.createElement("span");
  orb.className = "ib-ach-trophy-orb";
  orb.setAttribute("aria-hidden", "true");
  orb.textContent = tone === "crimson" ? "!" : "✓";
  const copy = doc.createElement("span");
  copy.className = "ib-ach-copy";
  const kicker = doc.createElement("span");
  kicker.className = "ib-ach-kicker";
  kicker.textContent = String(kickerText).toUpperCase();
  const headline = doc.createElement("span");
  headline.className = "ib-ach-headline";
  headline.textContent = String(headlineText).toUpperCase();
  copy.append(kicker, headline);
  this.toastEl.append(orb, copy);
  this.toastEl.style.display = "flex";
  this.toastEl.classList.remove("is-hidden");
  if (this._toastTimer) clearTimeout(this._toastTimer);
  this._toastTimer = setTimeout(() => {
   if (!this.toastEl) return;
   this.toastEl.innerHTML = "";
   this.toastEl.textContent = "";
   this.toastEl.style.display = "none";
   this.toastEl.classList.remove("is-emerald", "is-crimson", "is-key-prompt", "is-controller-toast");
   this.toastEl.classList.add("is-hidden");
  }, 3200);
 }
 showLockedChestToast(message = "REQUIRES SKELETON KEY") {
  if (!this.toastEl) return;
  const doc = this.toastEl.ownerDocument;
  this.toastEl.innerHTML = "";
  this.toastEl.classList.remove("is-emerald", "is-crimson", "is-key-prompt", "is-controller-toast");
  this.toastEl.classList.add("is-key-prompt");
  const orb = doc.createElement("span");
  orb.className = "ib-ach-trophy-orb";
  orb.setAttribute("aria-hidden", "true");
  orb.textContent = "🗝️";
  const copy = doc.createElement("span");
  copy.className = "ib-ach-copy";
  const kicker = doc.createElement("span");
  kicker.className = "ib-ach-kicker";
  kicker.textContent = "DEATHLESS RELIQUARY LOCKED";
  const headline = doc.createElement("span");
  headline.className = "ib-ach-headline";
  headline.textContent = String(message || "REQUIRES SKELETON KEY").toUpperCase();
  copy.append(kicker, headline);
  this.toastEl.append(orb, copy);
  this.toastEl.style.display = "flex";
  this.toastEl.classList.remove("is-hidden");
  if (this._toastTimer) clearTimeout(this._toastTimer);
  this._toastTimer = setTimeout(() => {
   if (!this.toastEl) return;
   this.toastEl.innerHTML = "";
   this.toastEl.textContent = "";
   this.toastEl.style.display = "none";
   this.toastEl.classList.remove("is-emerald", "is-crimson", "is-key-prompt", "is-controller-toast");
   this.toastEl.classList.add("is-hidden");
  }, 3000);
 }
 setDodgeButtonScale(scale) {
  const clamped = Math.max(0.75, Math.min(1.50, Number(scale) || 1.0));
  this.root?.ownerDocument?.documentElement?.style?.setProperty?.("--dodge-scale", String(clamped));
  this.combatHUD.update({ dodgeScale: clamped });
  this.characterStoreUI.update({ dodgeScale: clamped });
 }
 _hideAllScreens() {
  this.audio?.setSlowMoDucking?.(false);
  this.titleScreen.hide();
  this.cutscenePlayer.hide();
  this.explorationHUD.hide();
  this.combatHUD.hide();
  this.characterStoreUI.hide();
  this.modals.hide();
  this.arenaHUD.hide();
 }
 destroy() {
  if (this._toastTimer) clearTimeout(this._toastTimer);
  if (this._loadingFadeTimer) {
   clearTimeout(this._loadingFadeTimer);
   this._loadingFadeTimer = null;
  }
  if (this._gamepadCleanup) {
   this._gamepadCleanup();
   this._gamepadCleanup = null;
  }
  if (this._escapeCleanup) {
   this._escapeCleanup();
   this._escapeCleanup = null;
  }
  this.titleScreen.destroy();
  this.cutscenePlayer.destroy();
  this.explorationHUD.destroy();
  this.combatHUD.destroy();
  this.characterStoreUI.destroy();
  this.modals.destroy();
  this.arenaHUD.destroy();
  this.portraitGuard?.remove();
  this.toastEl?.remove();
  this.zetaPillEl?.remove();
  this.loadingScreenEl?.remove();
  this.loadingScreenEl = null;
  this._loadingNodes = null;
 }
}
function rectBox(left, top, width, height) {
 return { left, top, width, height, right: left + width, bottom: top + height };
}
function pairOverlapArea(a, b) {
 const ox = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
 const oy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
 return ox * oy;
}
export function auditScreenViewportCell(
 ui,
 screenKey,
 vpSpec,
 { catalog = [], victoryOptions = null, statsOptions = null, storeOptions = null } = {}
) {
 const W = vpSpec.width;
 const H = vpSpec.height;
 const st = vpSpec.safeInsets.top;
 const sr = vpSpec.safeInsets.right;
 const sb = vpSpec.safeInsets.bottom;
 const sl = vpSpec.safeInsets.left;
 const isCompact = H <= 395;
 const isQhd = W >= 1920;
 const minTouch = vpSpec.minTouchPx || (isCompact ? 36 : 40);
 let namedBoxes = [];
 let interactiveIndices = [];
 let unobstructedTurntableRatio = null;
 let mountedNodeCount = 0;
 switch (screenKey) {
  case "01_TITLE": {
   ui.showScreen(UI_SCREENS.TITLE, { skipSplash: true, autoMusic: false });
   mountedNodeCount = ui.titleScreen.el.querySelectorAll("button").length;
   const topBarH = isCompact ? 38 : 42;
   const modeW = Math.min(540, W - sl - sr - 20);
   const btnW = Math.floor((modeW - 20) / 3);
   const btnH = isCompact ? 38 : 44;
   const botY = H - sb - btnH - 6;
   const startX = W * 0.5 - modeW * 0.5;
   namedBoxes = [
    ["titleTopBackup", rectBox(sl, st + 6, Math.min(240, W * 0.36), topBarH)],
    ["titleTopAchieve", rectBox(W - sr - 160, st + 6, 160, topBarH)],
    ["titleLogo", rectBox(W * 0.5 - 170, Math.round(H * 0.28), 340, isCompact ? 76 : 96)],
    ["campaignBtn", rectBox(startX, botY, btnW, btnH)],
    ["survivorBtn", rectBox(startX + btnW + 10, botY, btnW, btnH)],
    ["pvpBtn", rectBox(startX + (btnW + 10) * 2, botY, btnW, btnH)],
   ];
   interactiveIndices = [0, 1, 3, 4, 5];
   break;
  }
  case "02_CUTSCENE": {
   ui.showScreen(UI_SCREENS.CUTSCENE, {
    autoMusic: false,
    scene: {
     id: "SCENE_04A_THRONE_CONFRONTATION_FIRST",
     chapterTitle: "THE THRONE OF THE GOD KING",
     chapterSubtitle: "HIGH SANCTUARY OF RAIDRIAR",
     lines: [{ voiceId: "vo_01", speaker: "Raidriar", pangean: "Anlath!", english: "Your bloodline ends here.", durationSec: 8 }],
    },
   });
   mountedNodeCount = ui.cutscenePlayer.el.querySelectorAll("button").length;
   const isLargeSub = ui.getAccessibilityOptions?.()?.subtitleSize === "LARGE";
   const chapW = isCompact ? Math.min(268, W * 0.40) : Math.min(372, W * 0.38);
   const hudW = isCompact ? Math.min(268, W * 0.40) : Math.min(368, W * 0.38);
   const subW = isLargeSub
    ? (isQhd ? Math.min(980, W * 0.64) : isCompact ? Math.min(580, W * 0.84) : Math.min(780, W * 0.78))
    : (isQhd ? Math.min(820, W * 0.56) : isCompact ? Math.min(520, W * 0.76) : Math.min(660, W * 0.70));
   const subH = isLargeSub ? Math.round((isCompact ? 62 : 76) * 1.25) : (isCompact ? 62 : 76);
   const hudH = isCompact ? 36 : 40;
   namedBoxes = [
    ["chapterPlate", rectBox(sl, st + 10, chapW, isCompact ? 48 : 56)],
    ["topSwordNotch", rectBox(W * 0.5 - 26, st, 52, 36)],
    ["cutsceneHudBar", rectBox(W - sr - hudW, st + 10, hudW, hudH)],
    ["subtitleRibbon", rectBox(W * 0.5 - subW * 0.5, H - sb - 8 - subH, subW, subH)],
   ];
   interactiveIndices = [2];
   break;
  }
  case "03_EXPLORATION": {
   ui.explorationHUD.update({
    nodeId: "NODE_14",
    gold: 54000,
    level: 16,
    pathTargets: [{ id: "NODE_11", label: "THRONE ROOM", screenX: 0.48, screenY: 0.46 }],
    lootTargets: [{ id: "chest_1", kind: "chest", chestType: "ornate", requiresKey: true, screenX: 0.28, screenY: 0.72 }],
   });
   ui.showScreen(UI_SCREENS.EXPLORATION, { autoMusic: false });
   mountedNodeCount = ui.explorationHUD.el.querySelectorAll("button").length;
   const inspSz = isCompact ? 48 : 56;
   namedBoxes = [
    ["expSwordNotch", rectBox(W * 0.5 - 28, st, 56, isCompact ? 36 : 40)],
    ["expGoldHub", rectBox(W - sr - 168, st + 2, 168, isCompact ? 36 : 40)],
    ["diamondRouteNode", rectBox(W * 0.48 - 56, H * 0.46 - 28, 112, 56)],
    ["ornateChestBadge", rectBox(W * 0.28 - 64, H * 0.72 - 20, 128, 40)],
    ["inspectBtn", rectBox(W - sr - inspSz, H - sb - inspSz, inspSz, inspSz)],
   ];
   interactiveIndices = [0, 1, 2, 3, 4];
   break;
  }
  case "04_COMBAT_HUD": {
   ui.showScreen(UI_SCREENS.COMBAT, { autoMusic: false });
   ui.combatHUD.update({
    pauseModalOpen: false,
    runeCanvasActive: false,
    stabReticle: { id: "s1", screenX: 0.54, screenY: 0.50, remainingPct: 0.9 },
    hasMagicRing: true,
    superPct: 100,
    magicPct: 100,
    bloodline: 1,
   });
   ui.combatHUD.showCallout("HUGE HIT!", "cyan");
   ui.combatHUD.showCallout("RIPOSTE! (1.35x)", "riposte");
   ui.combatHUD.showCoachingPrompt("PARRY");
   mountedNodeCount = ui.combatHUD.el.querySelectorAll("button").length;
   const orbSz = isCompact ? 46 : 56;
   const dodgeSz = isCompact ? 58 : 70;
   const shW = isCompact ? 66 : 78;
   const shH = isCompact ? 62 : 74;
   const stabSz = isCompact ? 64 : 78;
   const callTop = st + (isCompact ? 38 : 42);
   const subTop = st + (isCompact ? 66 : 84);
   const coachTop = st + (isCompact ? 92 : 116);
   const coachW = isCompact ? Math.min(256, W * 0.50) : Math.min(296, W * 0.48);
   namedBoxes = [
    ["playerWing", rectBox(sl, st + 4, W * 0.5 - 34 - sl, 18)],
    ["pauseNotch", rectBox(W * 0.5 - 28, st, 56, isCompact ? 36 : 40)],
    ["titanWing", rectBox(W * 0.5 + 34, st + 4, W - sr - (W * 0.5 + 34), 18)],
    ["superOrb", rectBox(sl, st + (isCompact ? 24 : 28), orbSz, orbSz)],
    ["magicOrb", rectBox(W - sr - orbSz, st + (isCompact ? 24 : 28), orbSz, orbSz)],
    ["mainCallout", rectBox(W * 0.5 - 120, callTop, 240, isCompact ? 26 : 34)],
    ["subAlert", rectBox(W * 0.5 - 110, subTop, 220, isCompact ? 22 : 26)],
    ["coachingPill", rectBox(W * 0.5 - coachW * 0.5, coachTop, coachW, isCompact ? 22 : 26)],
    ["stabReticle", rectBox(W * 0.54 - stabSz * 0.5, H * 0.50 - stabSz * 0.5, stabSz, stabSz)],
    ["dodgeLeft", rectBox(sl, H - sb - dodgeSz, dodgeSz, dodgeSz)],
    ["shieldCrest", rectBox(W * 0.5 - shW * 0.5, H - sb - shH, shW, shH)],
    ["dodgeRight", rectBox(W - sr - dodgeSz, H - sb - dodgeSz, dodgeSz, dodgeSz)],
   ];
   interactiveIndices = [1, 3, 4, 8, 9, 10, 11];
   break;
  }
  case "05_COMBAT_PAUSE": {
   ui.showScreen(UI_SCREENS.COMBAT, { autoMusic: false });
   ui.combatHUD.pauseModalOpen = true;
   ui.combatHUD.update({ runeCanvasActive: false, stabReticle: null });
   mountedNodeCount = ui.combatHUD.nodes.pauseHost.querySelectorAll("button").length;
   const mW = Math.min(650, Math.round(W * 0.88));
   const mH = isCompact ? Math.min(346, H - 16) : Math.min(318, Math.round(H * 0.86));
   const mL = Math.round((W - mW) * 0.5);
   const mT = Math.round((H - mH) * 0.5);
   const btnH = isCompact ? 36 : 40;
   const setH = isCompact ? 62 : 66;
   const refH = isCompact ? 112 : 132;
   namedBoxes = [
    ["pauseSettingsGrid", rectBox(mL + 14, mT + 34, mW - 28, setH)],
    ["pauseControlsRef", rectBox(mL + 14, mT + 34 + setH + 8, mW - 28, refH)],
    ["resumeDuelBtn", rectBox(W * 0.5 - 154, mT + mH - btnH - 10, 146, btnH)],
    ["exitToTitleBtn", rectBox(W * 0.5 + 8, mT + mH - btnH - 10, 146, btnH)],
   ];
   interactiveIndices = [2, 3];
   ui.combatHUD.pauseModalOpen = false;
   break;
  }
  case "06_MAGIC_RUNE_CANVAS": {
   ui.showScreen(UI_SCREENS.COMBAT, { autoMusic: false });
   ui.combatHUD.update({
    hasMagicRing: true,
    equippedRingSpells: [{ spellId: "fire", tier: 3 }, { spellId: "ice", tier: 3 }],
    runeCanvasActive: true,
    runeRemainingPct: 0.82,
   });
   mountedNodeCount =
    ui.combatHUD.nodes.runeHost.querySelectorAll("canvas").length +
    ui.combatHUD.nodes.runeHost.querySelectorAll("[data-rune-watermark]").length;
   const wmSz = isCompact ? 148 : 196;
   const guidesH = isCompact ? 68 : 88;
   namedBoxes = [
    ["runeTimerWrap", rectBox(W * 0.5 - 120, st + (isCompact ? 20 : 34), 240, 28)],
    ["runeWatermarkGuide", rectBox(W * 0.5 - wmSz * 0.5, H * 0.46 - wmSz * 0.5, wmSz, wmSz)],
    ["runeGuidesBottom", rectBox(W * 0.5 - 140, H - sb - guidesH - 4, 280, guidesH)],
   ];
   interactiveIndices = [];
   ui.combatHUD.update({ runeCanvasActive: false });
   break;
  }
  case "07_CHARACTER_STORE": {
   ui.characterStoreUI.update({
    catalog,
    ownedIds: ["wpn_01", "shd_01", "hlm_01", "arm_01", "rng_01"],
    ...(storeOptions || {}),
   });
   ui.showScreen(UI_SCREENS.CHARACTER_STORE, {
    category: storeOptions?.category || "weapon",
    viewMode: "STORE",
    storeFilter: storeOptions?.storeFilter ?? undefined,
    openOptions: false,
    autoMusic: false,
   });
   mountedNodeCount = ui.characterStoreUI.el.querySelectorAll("button").length;
   const railW = isQhd ? Math.min(Math.round(W * 0.32), 480) : isCompact ? Math.min(Math.round(W * 0.37), 252) : Math.min(Math.round(W * 0.40), 460);
   const cardW = isQhd ? 440 : isCompact ? Math.min(308, Math.round(W * 0.48)) : Math.min(390, Math.round(W * 0.50));
   const cardH = isCompact ? 88 : 108;
   const topBarW = W - railW - sr - 16;
   const topBarH = isCompact ? 36 : 40;
   const railHeadH = isCompact ? 54 : 62;
   const qFilterH = isCompact ? 36 : 40;
   const botCatH = isCompact ? 36 : 40;
   const carouselAvailH = Math.max(96, H - st - sb - railHeadH - qFilterH - botCatH - 12);
   namedBoxes = [
    ["storeRailHeader", rectBox(0, st, railW, railHeadH)],
    ["storeQuickFilterBar", rectBox(0, st + railHeadH + 4, railW, qFilterH)],
    ["storeCarouselBody", rectBox(0, st + railHeadH + 4 + qFilterH + 4, railW, carouselAvailH)],
    ["storeBottomCategoryBar", rectBox(0, H - sb - botCatH, railW, botCatH)],
    ["storeRightTopBar", rectBox(railW + 10, st + 6, topBarW, topBarH)],
    ["storeDetailCard", rectBox(W - sr - 8 - cardW, H - sb - 6 - cardH, cardW, cardH)],
   ];
   interactiveIndices = [1, 3, 4];
   const occludedArea = railW * H + topBarW * topBarH + cardW * cardH;
   unobstructedTurntableRatio = Math.max(0, (W * H - occludedArea) / (W * H));
   break;
  }
  case "08_STORE_STATS": {
   ui.characterStoreUI.update({
    catalog,
    unspentStatPoints: 4,
    gold: 250000,
    potions: 2,
    ...(statsOptions || {}),
   });
   ui.showScreen(UI_SCREENS.CHARACTER_STORE, { viewMode: "STATS", openOptions: false, autoMusic: false });
   mountedNodeCount =
    ui.characterStoreUI.el.querySelectorAll("[data-alloc-stat]").length +
    ui.characterStoreUI.el.querySelectorAll("[data-career-chronicle]").length;
   const railW = isQhd ? Math.min(Math.round(W * 0.32), 480) : isCompact ? Math.min(Math.round(W * 0.37), 252) : Math.min(Math.round(W * 0.40), 460);
   const cardW = isQhd ? 440 : isCompact ? Math.min(308, Math.round(W * 0.48)) : Math.min(390, Math.round(W * 0.50));
   const cardH = isCompact ? 88 : 108;
   const topBarW = W - railW - sr - 16;
   const topBarH = isCompact ? 36 : 40;
   const filterBarH = isCompact ? 36 : 40;
   const railHeadH = isCompact ? 34 : 38;
   const chronH = isCompact ? 82 : 94;
   const statsBodyAvailH = Math.max(96, H - st - sb - railHeadH - filterBarH - chronH - 12);
   namedBoxes = [
    ["statsRailHeader", rectBox(0, st, railW, railHeadH)],
    ["statsAllocAndUtilBody", rectBox(0, st + railHeadH + 4, railW, statsBodyAvailH)],
    ["statsCareerChronicle", rectBox(0, st + railHeadH + 4 + statsBodyAvailH + 4, railW, chronH)],
    ["statsBottomFilterBar", rectBox(0, H - sb - filterBarH, railW, filterBarH)],
    ["statsRightTopBar", rectBox(railW + 10, st + 6, topBarW, topBarH)],
    ["statsDetailCard", rectBox(W - sr - 8 - cardW, H - sb - 6 - cardH, cardW, cardH)],
   ];
   interactiveIndices = [3, 4];
   const occludedArea = railW * H + topBarW * topBarH + cardW * cardH;
   unobstructedTurntableRatio = Math.max(0, (W * H - occludedArea) / (W * H));
   break;
  }
  case "09_STORE_OPTIONS": {
   ui.showScreen(UI_SCREENS.CHARACTER_STORE, { openOptions: true, autoMusic: false });
   mountedNodeCount = ui.characterStoreUI.el.querySelectorAll("[data-close-opt]").length;
   const mW = Math.min(670, Math.round(W * 0.90));
   const mH = isCompact ? Math.min(352, H - 14) : Math.min(324, Math.round(H * 0.86));
   const mL = Math.round((W - mW) * 0.5);
   const mT = Math.round((H - mH) * 0.5);
   const setH = isCompact ? 64 : 68;
   const refH = isCompact ? 112 : 132;
   const btnH = isCompact ? 36 : 40;
   const slotW = Math.floor((mW - 28 - 24) / 4);
   const btnTop = mT + mH - btnH - 8;
   namedBoxes = [
    ["optSettingsGrid", rectBox(mL + 14, mT + 34, mW - 28, setH)],
    ["optControlsRef", rectBox(mL + 14, mT + 34 + setH + 8, mW - 28, refH)],
    ["restartBl1Btn", rectBox(mL + 14, btnTop, slotW, btnH)],
    ["replayTutBtn", rectBox(mL + 14 + (slotW + 8), btnTop, slotW, btnH)],
    ["creditsBtn", rectBox(mL + 14 + (slotW + 8) * 2, btnTop, slotW, btnH)],
    ["doneBtn", rectBox(mL + 14 + (slotW + 8) * 3, btnTop, slotW, btnH)],
   ];
   interactiveIndices = [2, 3, 4, 5];
   break;
  }
  case "10_VICTORY": {
   const vicPayload = victoryOptions || {
    autoMusic: false,
    totalXp: 1450,
    goldEarned: 1850,
    leveledUp: true,
    newLevel: 12,
    unspentStatPoints: 2,
    slotResults: [{ itemName: "Dead Reckoning", justMastered: true, xpGained: 300, pct: 100 }],
   };
   ui.showScreen(UI_SCREENS.VICTORY, { autoMusic: false, ...vicPayload });
   mountedNodeCount = ui.modals.el.querySelectorAll("button").length;
   const hasDuelSeal = Boolean(ui.modals.el.querySelector("[data-victory-grade]"));
   const mW = Math.min(540, Math.round(W * 0.88));
   const mH = isCompact ? Math.min(350, H - 14) : 356;
   const mL = Math.round((W - mW) * 0.5);
   const mT = Math.round((H - mH) * 0.5);
   const btnH = isCompact ? 36 : 40;
   const halfW = Math.floor((mW - 36) * 0.5);
   if (hasDuelSeal) {
    namedBoxes = [
     ["victoryTallyHero", rectBox(mL + 14, mT + (isCompact ? 30 : 32), mW - 28, isCompact ? 34 : 36)],
     ["victoryRankSealStrip", rectBox(mL + 14, mT + (isCompact ? 68 : 72), mW - 28, isCompact ? 28 : 32)],
     ["victoryBreakdown", rectBox(mL + 14, mT + (isCompact ? 102 : 110), mW - 28, isCompact ? 156 : 166)],
     ["allocatePtsBtn", rectBox(mL + 14, mT + mH - btnH - 10, halfW, btnH)],
     ["victoryContinueBtn", rectBox(mL + mW - 14 - halfW, mT + mH - btnH - 10, halfW, btnH)],
    ];
    interactiveIndices = [3, 4];
   } else {
    namedBoxes = [
     ["victoryTallyHero", rectBox(mL + 14, mT + 36, mW - 28, 38)],
     ["victoryBreakdown", rectBox(mL + 14, mT + 82, mW - 28, isCompact ? 170 : 186)],
     ["allocatePtsBtn", rectBox(mL + 14, mT + mH - btnH - 10, halfW, btnH)],
     ["victoryContinueBtn", rectBox(mL + mW - 14 - halfW, mT + mH - btnH - 10, halfW, btnH)],
    ];
    interactiveIndices = [2, 3];
   }
   break;
  }
  case "11_DEFEAT": {
   ui.showScreen(UI_SCREENS.DEFEAT, { isMidCastle: true, autoMusic: false });
   mountedNodeCount = ui.modals.el.querySelectorAll("button").length;
   const mW = Math.min(460, Math.round(W * 0.86));
   const mH = isCompact ? 200 : 220;
   const mL = Math.round((W - mW) * 0.5);
   const mT = Math.round((H - mH) * 0.5);
   const btnH = isCompact ? 36 : 40;
   const btnW = Math.floor((mW - 40) * 0.5);
   namedBoxes = [
    ["defeatHeadline", rectBox(mL + 16, mT + 18, mW - 32, 96)],
    ["restartBattleBtn", rectBox(mL + 16, mT + mH - btnH - 14, btnW, btnH)],
    ["nextBloodlineBtn", rectBox(mL + mW - 16 - btnW, mT + mH - btnH - 14, btnW, btnH)],
   ];
   interactiveIndices = [1, 2];
   break;
  }
  case "12_BLOODLINE_CARD": {
   ui.showScreen(UI_SCREENS.BLOODLINE_CARD, { yearsLater: 20, bloodline: 2, autoMusic: false });
   mountedNodeCount = ui.modals.el.querySelectorAll("[data-begin-bl]").length;
   const cx = W * 0.5;
   const cy = H * 0.5;
   const btnH = isCompact ? 36 : 42;
   namedBoxes = [
    ["blTopFiligree", rectBox(cx - 180, cy - 96, 360, 14)],
    ["blTitleStack", rectBox(cx - 200, cy - 74, 400, 108)],
    ["blBotFiligree", rectBox(cx - 180, cy + 40, 360, 14)],
    ["enterCitadelBtn", rectBox(cx - 110, cy + 62, 220, btnH)],
   ];
   interactiveIndices = [3];
   break;
  }
  case "13_THRONE_AND_HOLOGRAM": {
   ui.showScreen(UI_SCREENS.THRONE_CHOICE, { raidriarScreenX: 0.62, raidriarScreenY: 0.40, swordScreenX: 0.34, swordScreenY: 0.72, autoMusic: false });
   mountedNodeCount = ui.modals.el.querySelectorAll(".ib-world-node").length;
   namedBoxes = [
    ["throneTopPrompt", rectBox(W * 0.5 - 160, st + 12, 320, 32)],
    ["joinGodKingCircle", rectBox(W * 0.62 - 68, H * 0.40 - 34, 136, 68)],
    ["reclaimSwordCircle", rectBox(W * 0.34 - 74, H * 0.72 - 34, 148, 68)],
   ];
   interactiveIndices = [1, 2];
   break;
  }
  case "14_ARENA_PVP_AND_CREDITS": {
   ui.showScreen(UI_SCREENS.ARENA_PVP, { subMode: "MP_LOBBY", arenaGold: 2400, autoMusic: false });
   const pvpCards = ui.arenaHUD.el.querySelectorAll("[data-pick-titan]").length;
   ui.showScreen(UI_SCREENS.CREDITS, { endingId: "ENDING_C", subtitle: "THE TRUE AWAKENING", autoMusic: false });
   mountedNodeCount = pvpCards + ui.cutscenePlayer.el.querySelectorAll("button").length;
   const cx = W * 0.5;
   const rollH = isCompact ? Math.min(124, Math.round(H * 0.33)) : Math.min(172, Math.round(H * 0.40));
   const rollW = Math.min(540, Math.round(W * 0.78));
   const headTop = st + (isCompact ? 16 : 28);
   const headH = isCompact ? 44 : 52;
   const rollTop = headTop + headH + 10;
   const btnH = isCompact ? 36 : 40;
   const actTop = rollTop + rollH + 16;
   const totalActW = Math.min(560, W - sl - sr - 12);
   const wSide = Math.floor((totalActW - 20) * 0.28);
   const wMid = totalActW - 20 - wSide * 2;
   const actL = Math.round(cx - totalActW * 0.5);
   namedBoxes = [
    ["creditsHeader", rectBox(cx - 190, headTop, 380, headH)],
    ["creditsRollViewport", rectBox(cx - rollW * 0.5, rollTop, rollW, rollH)],
    ["creditsFastForwardBtn", rectBox(actL, actTop, wSide, btnH)],
    ["creditsContinueBtn", rectBox(actL + wSide + 10, actTop, wMid, btnH)],
    ["creditsReturnTitleBtn", rectBox(actL + wSide + 10 + wMid + 10, actTop, wSide, btnH)],
   ];
   interactiveIndices = [2, 3, 4];
   break;
  }
  default:
   throw new Error(`Unknown screenKey in 70-cell audit: ${screenKey}`);
 }
 if (ui?.zetaPillEl && !ui.zetaPillEl.classList.contains("is-hidden")) {
  namedBoxes.push(["zetaRealtimeHudPill", computeZetaOverlayBox(vpSpec, screenKey)]);
 }
 let maxPairOverlapPx2 = 0;
 let clippedCount = 0;
 let minInteractiveTargetPx = Infinity;
 for (let i = 0; i < namedBoxes.length; i += 1) {
  const [, r] = namedBoxes[i];
  if (r.left < -0.5 || r.top < -0.5 || r.right > W + 0.5 || r.bottom > H + 0.5) {
   clippedCount += 1;
  }
  if (interactiveIndices.includes(i)) {
   minInteractiveTargetPx = Math.min(minInteractiveTargetPx, r.width, r.height);
  }
  for (let j = i + 1; j < namedBoxes.length; j += 1) {
   const area = pairOverlapArea(r, namedBoxes[j][1]);
   if (area > maxPairOverlapPx2) maxPairOverlapPx2 = area;
  }
 }
 if (!Number.isFinite(minInteractiveTargetPx)) {
  minInteractiveTargetPx = minTouch;
 }
 return {
  screenKey,
  viewportId: vpSpec.id,
  width: W,
  height: H,
  mountedNodeCount,
  maxPairOverlapPx2,
  clippedCount,
  minInteractiveTargetPx,
  requiredMinTouchPx: minTouch,
  unobstructedTurntableRatio,
  ok:
   mountedNodeCount > 0 &&
   maxPairOverlapPx2 === 0 &&
   clippedCount === 0 &&
   minInteractiveTargetPx >= minTouch &&
   (unobstructedTurntableRatio === null || unobstructedTurntableRatio >= 0.42),
 };
}
export function auditAll70ScreenViewportCells(ui, { catalog = [] } = {}) {
 const results = [];
 for (const vp of RESPONSIVE_5_VIEWPORTS) {
  for (const screenKey of ALL_14_SCREEN_LAYOUT_IDS) {
   results.push(auditScreenViewportCell(ui, screenKey, vp, { catalog }));
  }
 }
 return results;
}
