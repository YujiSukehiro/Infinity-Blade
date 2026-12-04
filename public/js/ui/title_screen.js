/**
 * Ebbsworn — Screen 01: Boot Splash & Live 3D Title Screen
 * Covers the two-card boot splash, live 3D Garrow Stack vista overlay,
 * Tap-to-Start prompt, and the Dry Dock Mode Selector (Solo / Survivor / Multiplayer 1v1).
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
      ebb: 1,
      level: 1,
      ngPlusCycle: 0,
      hasSave: false,
      unlockedAchievementCount: 0,
      totalAchievements: 15,
    };
  }

  mount(parent) {
    this.el = parent.ownerDocument.createElement("section");
    this.el.className = "eb-screen eb-title-screen is-hidden";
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
        crest.textContent = "THE SEA RETURNS";
        sub.textContent = "WHAT THE LIGHT HAS TAKEN";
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
      splash.className = "eb-splash-overlay";
      splash.innerHTML = `
        <div class="eb-splash-crest" data-splash-crest>EBBSWORN</div>
        <div class="eb-splash-sub" data-splash-sub>SLACK WATER ON THE VENNAR REACH</div>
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
    layout.className = "eb-title-layout";

    // Top metadata bar: Game Center Achievements & Save Slot badge
    const topbar = doc.createElement("div");
    topbar.className = "eb-title-topbar";

    const achBtn = doc.createElement("button");
    achBtn.className = "eb-btn";
    achBtn.textContent = `ACHIEVEMENTS (${this.state.unlockedAchievementCount}/${this.state.totalAchievements})`;
    achBtn.addEventListener("click", () => {
      this.audio?.unlockAudio?.();
      this.audio?.playSFX?.("ui_modal_open");
      this.onAction("OPEN_ACHIEVEMENTS", {});
    });

    const slotBadge = doc.createElement("button");
    slotBadge.className = "eb-btn eb-btn-gold";
    const ngTag = this.state.ngPlusCycle > 0 ? ` NG+${this.state.ngPlusCycle}` : "";
    slotBadge.textContent = `SLOT ${this.state.activeSlot}: EBB ${this.state.ebb}${ngTag} • LVL ${this.state.level}`;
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

    // Center EBBSWORN wordmark, drawn from text in the page (no image asset): salt letters engraved on tar,
    // a verdigris tide line and the one tallow point of the Light (bible section 7 palette).
    const logo = doc.createElement("div");
    logo.className = "eb-title-wordmark";
    logo.setAttribute("role", "img");
    logo.setAttribute("aria-label", "EBBSWORN");
    logo.innerHTML = buildEbbswornWordmarkSVG();
    // Bottom Tap-to-Start OR Update 1.3 Mode Selector Bar
    const bottomWrap = doc.createElement("div");
    if (!this.modeSelectExpanded) {
      const tapStart = doc.createElement("div");
      tapStart.className = "eb-tap-start-prompt";
      tapStart.innerHTML = `
        <div class="eb-filigree-rule" style="width:100%;" aria-hidden="true">
          <span class="eb-filigree-line"></span>
          <svg class="eb-filigree-diamond" viewBox="0 0 20 10" fill="none">
            <path d="M2 5 L10 1 L18 5 L10 9 Z" stroke="#eec462" stroke-width="1.2" fill="rgba(107,228,255,0.32)"/>
          </svg>
          <span class="eb-filigree-line is-right"></span>
        </div>
        <span>TAP SCREEN TO START</span>
        <div class="eb-filigree-rule" style="width:100%;" aria-hidden="true">
          <span class="eb-filigree-line"></span>
          <svg class="eb-filigree-diamond" viewBox="0 0 20 10" fill="none">
            <path d="M2 5 L10 1 L18 5 L10 9 Z" stroke="#eec462" stroke-width="1.2" fill="rgba(107,228,255,0.32)"/>
          </svg>
          <span class="eb-filigree-line is-right"></span>
        </div>
      `;
      const startFromTap = (ev) => {
        // the whole screen starts the game, except the top bar's own buttons and save controls
        const t = ev?.target;
        if (t && typeof t.closest === "function" && t.closest(".eb-title-topbar, button, input, label, a, select")) return;
        if (this.modeSelectExpanded) return;
        this.audio?.unlockAudio?.();
        this.audio?.playSFX?.("ui_engage_duel");
        this.modeSelectExpanded = true;
        this._render();
      };
      tapStart.addEventListener("click", startFromTap);
      layout.addEventListener("click", startFromTap);
      layout.classList.add("is-tap-to-start");
      bottomWrap.appendChild(tapStart);
    } else {
      const modeBar = doc.createElement("div");
      modeBar.className = "eb-mode-bar";
      const modes = [
        {
          id: "START_CAMPAIGN",
          label: this.state.hasSave ? `CONTINUE EBB ${this.state.ebb}` : "SOLO CAMPAIGN",
          cls: "eb-btn eb-btn-gold eb-title-medallion-btn",
          svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="4" y1="20" x2="20" y2="4"/><polyline points="13,4 20,4 20,11"/><line x1="6" y1="13" x2="11" y2="18"/></svg>`,
        },
        {
          id: "START_SURVIVOR",
          label: "SURVIVOR ARENA",
          cls: "eb-btn eb-btn-cyan eb-title-medallion-btn",
          svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round"><path d="M12 3 L20 6 V12 C20 17 16.5 20.2 12 22 C7.5 20.2 4 17 4 12 V6 Z"/></svg>`,
        },
        {
          id: "START_MULTIPLAYER",
          label: "MULTIPLAYER 1v1 (PILOT / WRECKER)",
          cls: "eb-btn eb-title-medallion-btn",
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

/** EBBSWORN wordmark as inline SVG text. Palette: Tar #14181A, Verdigris #4FA08B, Salt #E9E4D4, Sea-glass #8FD3C8, Tallow #F2C14E (the Light only). */
export function buildEbbswornWordmarkSVG() {
  const serif = "Copperplate, 'Copperplate Gothic', Optima, 'Iowan Old Style', Palatino, Georgia, serif";
  return `<svg class="eb-title-wordmark-svg" viewBox="0 0 640 176" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <linearGradient id="ebWmSalt" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#F4F0E4"/><stop offset="0.55" stop-color="#E9E4D4"/><stop offset="1" stop-color="#B9B4A4"/>
    </linearGradient>
    <radialGradient id="ebWmLight" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#F2C14E" stop-opacity="1"/><stop offset="0.35" stop-color="#F2C14E" stop-opacity="0.55"/><stop offset="1" stop-color="#F2C14E" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <circle cx="320" cy="20" r="18" fill="url(#ebWmLight)"/>
  <circle cx="320" cy="20" r="3.2" fill="#F2C14E"/>
  <path d="M320 26 L320 40" stroke="#4FA08B" stroke-width="1.4"/>
  <text x="320" y="104" text-anchor="middle" font-family="${serif}" font-size="76" font-weight="700" letter-spacing="10"
    fill="url(#ebWmSalt)" stroke="#14181A" stroke-width="5" paint-order="stroke" stroke-linejoin="round">EBBSWORN</text>
  <path d="M40 126 C 90 116, 130 136, 180 126 S 270 116, 320 126 S 410 136, 460 126 S 550 116, 600 126" fill="none" stroke="#4FA08B" stroke-width="2.2" stroke-linecap="round"/>
  <path d="M110 138 C 150 131, 180 145, 220 138 M420 138 C 460 131, 490 145, 530 138" fill="none" stroke="#4FA08B" stroke-opacity="0.55" stroke-width="1.4" stroke-linecap="round"/>
  <text x="320" y="164" text-anchor="middle" font-family="${serif}" font-size="17" letter-spacing="7" fill="#8FD3C8"
    stroke="#14181A" stroke-width="3" paint-order="stroke">TWO HUNDRED AND TWELVE NAMES</text>
</svg>`;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
