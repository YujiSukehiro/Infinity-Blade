/**
 * Infinity Blade (2010, v1.0-v1.4) — Screen 01: Boot Splash & Live 3D Title Screen
 * Covers ChAIR -> Epic/Unreal boot splash, live 3D Dark Citadel vista overlay,
 * Tap-to-Start prompt, and Update 1.3 Arena Mode Selector (Solo / Survivor / Multiplayer 1v1).
 */

import { buildSaveBackupRowHTML, bindSaveBackupControls } from "./title_options_ui.js";
import { deviceAssetStore } from "../engine/device_asset_store.js";

export class TitleScreen {
  constructor({ onAction = () => {}, audio = null } = {}) {
    this.onAction = onAction;
    this.audio = audio;
    this.el = null;
    this.splashDone = false;
    this.modeSelectExpanded = false;
    this._splashTimers = [];
    this.state = {
      activeSlot: 1,
      bloodline: 1,
      level: 1,
      ngPlusCycle: 0,
      hasSave: false,
      unlockedAchievementCount: 0,
      totalAchievements: 15,
    };
  }

  mount(parent) {
    this.el = parent.ownerDocument.createElement("section");
    this.el.className = "ib-screen ib-title-screen is-hidden";
    this.el.dataset.screen = "TITLE";
    parent.appendChild(this.el);
    this._render();
    return this;
  }

  update(patch = {}) {
    Object.assign(this.state, patch);
    if (this.el && !this.el.classList.contains("is-hidden")) {
      this._render();
    }
  }

  show({ skipSplash = false } = {}) {
    if (!this.el) return;
    this.el.classList.remove("is-hidden");
    if (skipSplash) {
      this.splashDone = true;
    }
    this._render();
    if (!this.splashDone) {
      this._runSplashSequence();
    }
  }

  hide() {
    this._clearSplashTimers();
    if (this.el) this.el.classList.add("is-hidden");
  }

  _clearSplashTimers() {
    for (const t of this._splashTimers) clearTimeout(t);
    this._splashTimers = [];
  }

  _runSplashSequence() {
    this._clearSplashTimers();
    const step1 = setTimeout(() => {
      const crest = this.el?.querySelector("[data-splash-crest]");
      const sub = this.el?.querySelector("[data-splash-sub]");
      if (crest && sub) {
        crest.textContent = "EPIC GAMES";
        sub.textContent = "POWERED BY UNREAL TECHNOLOGY";
      }
    }, 1350);

    const step2 = setTimeout(() => {
      this.splashDone = true;
      this._render();
    }, 2700);

    this._splashTimers.push(step1, step2);
  }

  _render() {
    if (!this.el) return;
    const doc = this.el.ownerDocument;
    this.el.innerHTML = "";

    if (!this.splashDone) {
      const splash = doc.createElement("div");
      splash.className = "ib-splash-overlay";
      splash.innerHTML = `
        <div class="ib-splash-crest" data-splash-crest>ChAIR ENTERTAINMENT</div>
        <div class="ib-splash-sub" data-splash-sub>A DONALD MUSTARD PRODUCTION</div>
      `;
      splash.addEventListener("pointerdown", () => {
        this.audio?.unlockAudio?.();
        this.audio?.playSFX?.("ui_tap");
        this.splashDone = true;
        this._clearSplashTimers();
        this._render();
      });
      this.el.appendChild(splash);
      return;
    }

    const layout = doc.createElement("div");
    layout.className = "ib-title-layout";

    // Top metadata bar: Game Center Achievements & Save Slot badge
    const topbar = doc.createElement("div");
    topbar.className = "ib-title-topbar";

    const achBtn = doc.createElement("button");
    achBtn.className = "ib-btn";
    achBtn.textContent = `ACHIEVEMENTS (${this.state.unlockedAchievementCount}/${this.state.totalAchievements})`;
    achBtn.addEventListener("click", () => {
      this.audio?.unlockAudio?.();
      this.audio?.playSFX?.("ui_modal_open");
      this.onAction("OPEN_ACHIEVEMENTS", {});
    });

    const slotBadge = doc.createElement("button");
    slotBadge.className = "ib-btn ib-btn-gold";
    const ngTag = this.state.ngPlusCycle > 0 ? ` NG+${this.state.ngPlusCycle}` : "";
    slotBadge.textContent = `SLOT ${this.state.activeSlot}: BL ${this.state.bloodline}${ngTag} • LVL ${this.state.level}`;
    slotBadge.addEventListener("click", () => {
      this.audio?.unlockAudio?.();
      this.audio?.playSFX?.("ui_card_select");
      this.onAction("CYCLE_SAVE_SLOT", {});
    });

    const rightSlotWrap = doc.createElement("div");
    rightSlotWrap.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;";
    const backupHolder = doc.createElement("div");
    backupHolder.innerHTML = buildSaveBackupRowHTML({ compact: true });
    bindSaveBackupControls(backupHolder, { onAction: this.onAction, audio: this.audio });
    rightSlotWrap.append(backupHolder, slotBadge);

    topbar.append(achBtn, rightSlotWrap);

    // Center Chiseled INFINITY BLADE Logo
    const logo = doc.createElement("img");
    logo.className = "ib-title-logo-img";
    if (
      typeof deviceAssetStore.bindImageElement === "function" &&
      typeof logo.addEventListener === "function"
    ) {
      deviceAssetStore.bindImageElement(logo, "assets/ui/title_logo.png");
    } else {
      logo.src = deviceAssetStore.resolveAssetUrlSync("assets/ui/title_logo.png");
    }
    logo.alt = "INFINITY BLADE";

    // Bottom Tap-to-Start OR Update 1.3 Mode Selector Bar
    const bottomWrap = doc.createElement("div");
    if (!this.modeSelectExpanded) {
      const tapStart = doc.createElement("div");
      tapStart.className = "ib-tap-start-prompt";
      tapStart.innerHTML = `
        <div class="ib-filigree-rule" style="width:100%;" aria-hidden="true">
          <span class="ib-filigree-line"></span>
          <svg class="ib-filigree-diamond" viewBox="0 0 20 10" fill="none">
            <path d="M2 5 L10 1 L18 5 L10 9 Z" stroke="#eec462" stroke-width="1.2" fill="rgba(107,228,255,0.32)"/>
          </svg>
          <span class="ib-filigree-line is-right"></span>
        </div>
        <span>TAP SCREEN TO START</span>
        <div class="ib-filigree-rule" style="width:100%;" aria-hidden="true">
          <span class="ib-filigree-line"></span>
          <svg class="ib-filigree-diamond" viewBox="0 0 20 10" fill="none">
            <path d="M2 5 L10 1 L18 5 L10 9 Z" stroke="#eec462" stroke-width="1.2" fill="rgba(107,228,255,0.32)"/>
          </svg>
          <span class="ib-filigree-line is-right"></span>
        </div>
      `;
      tapStart.addEventListener("click", () => {
        this.audio?.unlockAudio?.();
        this.audio?.playSFX?.("ui_engage_duel");
        this.modeSelectExpanded = true;
        this._render();
      });
      bottomWrap.appendChild(tapStart);
    } else {
      const modeBar = doc.createElement("div");
      modeBar.className = "ib-mode-bar";
      const modes = [
        {
          id: "START_CAMPAIGN",
          label: this.state.hasSave ? `CONTINUE BLOODLINE ${this.state.bloodline}` : "SOLO CAMPAIGN",
          cls: "ib-btn ib-btn-gold ib-title-medallion-btn",
          svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="4" y1="20" x2="20" y2="4"/><polyline points="13,4 20,4 20,11"/><line x1="6" y1="13" x2="11" y2="18"/></svg>`,
        },
        {
          id: "START_SURVIVOR",
          label: "SURVIVOR ARENA",
          cls: "ib-btn ib-btn-cyan ib-title-medallion-btn",
          svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round"><path d="M12 3 L20 6 V12 C20 17 16.5 20.2 12 22 C7.5 20.2 4 17 4 12 V6 Z"/></svg>`,
        },
        {
          id: "START_MULTIPLAYER",
          label: "MULTIPLAYER 1v1 (KNIGHT / TITAN)",
          cls: "ib-btn ib-title-medallion-btn",
          svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><line x1="4" y1="19" x2="19" y2="4"/><line x1="20" y1="19" x2="5" y2="4"/><circle cx="12" cy="12" r="2.2"/></svg>`,
        },
      ];
      for (const m of modes) {
        const b = doc.createElement("button");
        b.className = m.cls;
        b.innerHTML = `${m.svg}<span>${escapeHtml(m.label)}</span>`;
        b.addEventListener("click", () => {
          this.audio?.unlockAudio?.();
          this.audio?.playSFX?.("ui_engage_duel");
          this.onAction(m.id, { slot: this.state.activeSlot });
        });
        modeBar.appendChild(b);
      }
      bottomWrap.appendChild(modeBar);
    }

    layout.append(topbar, logo, bottomWrap);
    this.el.appendChild(layout);
  }

  destroy() {
    this._clearSplashTimers();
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
