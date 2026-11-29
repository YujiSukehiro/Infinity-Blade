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
import { SaveSystem } from "../world/save_system.js";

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

    // Cycle 12: 5-Slot Save Backup Export & Import handlers
    this.on("EXPORT_SAVE_BACKUP", () => this.exportSaveBackup());
    this.on("IMPORT_SAVE_BACKUP", (payload) => {
      if (payload && Object.prototype.hasOwnProperty.call(payload, "json")) {
        this.importSaveBackup(payload.json);
      }
    });

    // Cycle 15: Locked Ornate Reliquary Chest Skeleton-Key Prompt Toast
    this.on("LOCKED_CHEST_PROMPT", (payload) => {
      this.showLockedChestToast(payload?.message || "REQUIRES SKELETON KEY");
    });

    // Cycle 20: Sync Bloodline-1 Coaching Hints toggle across Store OPTIONS & Combat PAUSE
    this.on("SET_COACHING_HINTS", (payload) => {
      const enabled = Boolean(payload?.enabled);
      this.combatHUD?.update?.({ coachingHintsEnabled: enabled });
      this.characterStoreUI?.update?.({ coachingHintsEnabled: enabled });
    });

    // Cycle 21: Bind window `gamepadconnected` / `gamepaddisconnected` events for live HUD adaptation & toast
    this._bindGamepadEvents(doc?.defaultView || (typeof window !== "undefined" ? window : null));
    this.root.setAttribute?.("data-input-mode", this.inputMode);

    return this;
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

    // Best-effort clipboard copy + browser `.json` file download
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
          a.download = "infinity_blade_5slot_backup.json";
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
  }

  /**
   * Transitions cleanly to any of the 9 IB1 screens and optionally cues the canonical Josh Aker music stem.
   */
  showScreen(screenId, options = {}) {
    this._hideAllScreens();
    this.activeScreen = screenId;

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
    if (this._gamepadCleanup) {
      this._gamepadCleanup();
      this._gamepadCleanup = null;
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
  }
}
