/**
 * Infinity Blade (2010, v1.0-v1.4) — Master UI Manager & Screen Router
 * Coordinates all 9 Retina + iPhone Safe-Area UI Screens, the Portrait Rotate Guard,
 * Game Center Achievement Toasts, --dodge-scale CSS bindings, and WebAudioMixer cues.
 */

import { TitleScreen } from "./title_screen.js";
import { CutscenePlayer } from "./cutscene_player.js";
import { ExplorationHUD } from "./exploration_hud.js";
import { CombatHUD } from "./combat_hud.js";
import { CharacterStoreUI } from "./character_store_ui.js";
import { VictoryDefeatModals } from "./victory_defeat_modals.js";
import { ArenaPvPHUD } from "./arena_pvp_hud.js";
import { resolveIB1MusicTrack } from "../audio/webaudio_mixer.js";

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

export class UIManager {
  constructor({ root = null, audio = null } = {}) {
    this.root = root;
    this.audio = audio;
    this.activeScreen = null;
    this.listeners = new Map();
    this._toastTimer = null;

    const dispatch = (action, payload) => this.emit(action, payload);

    this.titleScreen = new TitleScreen({ onAction: dispatch, audio });
    this.cutscenePlayer = new CutscenePlayer({ onAction: dispatch, audio });
    this.explorationHUD = new ExplorationHUD({ onAction: dispatch, audio });
    this.combatHUD = new CombatHUD({ onAction: dispatch, audio });
    this.characterStoreUI = new CharacterStoreUI({ onAction: dispatch, audio });
    this.modals = new VictoryDefeatModals({ onAction: dispatch, audio });
    this.arenaHUD = new ArenaPvPHUD({ onAction: dispatch, audio });

    if (this.root) {
      this.mount(this.root);
    }
  }

  mount(rootElement) {
    this.root = rootElement;
    this.root.classList.add("ib-ui-root");
    const doc = this.root.ownerDocument;

    // Portrait Rotate Guard for iPhone / iPad
    this.portraitGuard = doc.createElement("div");
    this.portraitGuard.className = "ib-portrait-guard";
    this.portraitGuard.innerHTML = `
      <div class="ib-rotate-glyph" aria-hidden="true"></div>
      <div class="ib-portrait-title">ROTATE TO LANDSCAPE</div>
      <div class="ib-portrait-sub">Infinity Blade plays in fullscreen widescreen landscape.</div>
    `;
    this.root.appendChild(this.portraitGuard);

    // Achievement Toast Host — explicitly hidden & empty by default so zero stray pill ever renders!
    this.toastEl = doc.createElement("div");
    this.toastEl.className = "ib-achievement-toast is-hidden";
    this.toastEl.style.display = "none";
    this.root.appendChild(this.toastEl);

    // Mount all sub-screens
    this.titleScreen.mount(this.root);
    this.cutscenePlayer.mount(this.root);
    this.explorationHUD.mount(this.root);
    this.combatHUD.mount(this.root);
    this.characterStoreUI.mount(this.root);
    this.modals.mount(this.root);
    this.arenaHUD.mount(this.root);

    // Sync slow-mo music LPF ducking automatically with Magic Rune Canvas
    this.on("OPEN_MAGIC_CANVAS", () => this.audio?.setSlowMoDucking?.(true));
    this.on("SUBMIT_MAGIC_RUNE_STROKES", () => this.audio?.setSlowMoDucking?.(false));

    return this;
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
  }

  /**
   * Transitions cleanly to any of the 9 IB1 screens and optionally cues the canonical Josh Aker music stem.
   */
  showScreen(screenId, options = {}) {
    this._hideAllScreens();
    this.activeScreen = screenId;

    if (options.autoMusic !== false && this.audio) {
      const trackId = resolveIB1MusicTrack({
        screen: screenId,
        nodeId: options.nodeId || this.explorationHUD.state.nodeId,
        titanId: options.titanId || null,
        rigClass: options.rigClass || null,
      });
      this.audio.playMusic(trackId);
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
  }

  showAchievementToast(title, points = 10) {
    if (!this.toastEl || !title) return;
    const doc = this.toastEl.ownerDocument;
    this.toastEl.innerHTML = "";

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
      this.toastEl.classList.add("is-hidden");
    }, 3400);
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
    this.titleScreen.destroy();
    this.cutscenePlayer.destroy();
    this.explorationHUD.destroy();
    this.combatHUD.destroy();
    this.characterStoreUI.destroy();
    this.modals.destroy();
    this.arenaHUD.destroy();
    this.portraitGuard?.remove();
    this.toastEl?.remove();
  }
}
