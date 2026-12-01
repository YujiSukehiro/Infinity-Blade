/**
 * Infinity Blade (2010, v1.0-v1.4) — Screen 02 & Credits: Cutscene Player & Pangean Subtitles
 * Plays real-time cutscene subtitle timelines (Scenes 1-8 from 03_world_story_and_progression.md),
 * renders fading top-left gold-filigree Chapter Title Plates, triggers Pangean VO via WebAudioMixer,
 * handles tap-to-reveal SKIP >>, and renders End Credits.
 */

import { CUTSCENES } from "../data/dialogue_pangean.js";

export const CANONICAL_CHAPTER_PLATES = Object.freeze({
  SCENE_01_PROLOGUE_INTRO: {
    chapterTitle: "PROLOGUE • THE SACRIFICE",
    chapterSubtitle: "THE DARK CITADEL — 20 YEARS EARLIER",
  },
  SCENE_01_EXECUTION: {
    chapterTitle: "THE PRICE OF DEFIANCE",
    chapterSubtitle: "THRONE OF RAIDRIAR",
  },
  SCENE_02_BLOODLINE_VOW: {
    chapterTitle: "THE BLOODLINE AWAKENS",
    chapterSubtitle: "OUTER APPROACH OF LANTIMOR",
  },
  SCENE_03_PLAYER_DEATH_MIDCASTLE: {
    chapterTitle: "A FALLEN SCION",
    chapterSubtitle: "CITADEL RAMPARTS",
  },
  SCENE_04A_THRONE_CONFRONTATION_FIRST: {
    chapterTitle: "THE THRONE OF THE GOD KING",
    chapterSubtitle: "HIGH SANCTUARY OF RAIDRIAR",
  },
  SCENE_04B_THRONE_CONFRONTATION_REBORN: {
    chapterTitle: "THE THRONE OF THE GOD KING",
    chapterSubtitle: "THE DEATHLESS REBORN",
  },
  SCENE_04C_THRONE_PLAYER_DEFEAT: {
    chapterTitle: "THE CYCLE CLAIMS ANOTHER",
    chapterSubtitle: "SANCTUARY OF RAIDRIAR",
  },
  SCENE_05_JOIN_ME_DISARM_PROMPT: {
    chapterTitle: "THE SOVEREIGN'S GAMBIT",
    chapterSubtitle: "THE CHOICE OF THE SACRIFICE",
  },
  SCENE_05A_ENDING_A_COMPLIANCE: {
    chapterTitle: "ENDING A • THE NEW CHAMPION",
    chapterSubtitle: "DOMINION OF THE GOD KING",
  },
  SCENE_05B_REFUSE_JOIN_PHASE_2: {
    chapterTitle: "DEFIANCE OF THE BLOODLINE",
    chapterSubtitle: "FINAL DUEL ON THE DAIS",
  },
  SCENE_06_ENDING_B_USURPER: {
    chapterTitle: "THE USURPER ASCENDS",
    chapterSubtitle: "CITADEL BEACONS AWAKENED",
  },
  SCENE_07A_OBELISK_ACTIVATE: {
    chapterTitle: "THE DUNGEON OF SOULS",
    chapterSubtitle: "SEAL OF THE ANCIENT DEATHLESS",
  },
  SCENE_07B_KUERO_INTRO: {
    chapterTitle: "FIRST SEAL • KUERO",
    chapterSubtitle: "SILENT BLADE OF LANTIMOR",
  },
  SCENE_07C_GORTOEL_INTRO: {
    chapterTitle: "SECOND SEAL • GORTOEL",
    chapterSubtitle: "THE FERAL COLOSSUS",
  },
  SCENE_07D_EALOSEUM: {
    chapterTitle: "THIRD SEAL • EALOSEUM",
    chapterSubtitle: "THE IMPRISONED DEATHLESS KING",
  },
  SCENE_08A_ZEROMECH_INTRO: {
    chapterTitle: "THE REBIRTH CHAMBER",
    chapterSubtitle: "ZERO MECH TACTICAL GUARDIAN",
  },
  SCENE_08B_ARCHARIN_REVEAL: {
    chapterTitle: "THE REBIRTH CHAMBER",
    chapterSubtitle: "SECRETS OF THE CLONING VAULT",
  },
  SCENE_08C_EARTH_MOON_HOLOGRAM: {
    chapterTitle: "TRUE AWAKENING",
    chapterSubtitle: "SHATTERED ORBIT • BEYOND THE CYCLE",
  },
});

export class CutscenePlayer {
  constructor({ onAction = () => {}, audio = null } = {}) {
    this.onAction = onAction;
    this.audio = audio;
    this.el = null;
    this._ffBtn = null;
    this._hudBar = null;
    this._keyCleanup = null;
    this._holdTimer = null;
    this.activeScene = null;
    this.lineIndex = 0;
    this.skipVisible = false;
    this._lineTimer = null;
    this._skipHideTimer = null;
    this.mode = "CUTSCENE"; // "CUTSCENE" | "CREDITS"
  }

  mount(parent) {
    this.el = parent.ownerDocument.createElement("section");
    this.el.className = "ib-screen ib-cutscene-screen is-hidden";
    this.el.dataset.screen = "CUTSCENE";
    parent.appendChild(this.el);
    return this;
  }

  /**
   * Starts a scripted IB1 cutscene sequence.
   * @param {object} scene - { id, title, lines: [{ voiceId, pangean, english, durationSec, speaker }] }
   */
  playScene(scene) {
    this._clearTimers();
    this._unbindKeyListener();
    this.mode = "CUTSCENE";
    this.activeScene = scene || {
      id: "SCENE_VOW",
      lines: [{ voiceId: "vow_01", pangean: "Padre, vego vonzé!", english: "Father, I will avenge you!", durationSec: 2.8 }],
    };
    this.lineIndex = 0;
    this.skipVisible = false;
    if (this.el) {
      this.el.classList.remove("is-hidden");
      this._bindKeyListener();
      this._renderCutsceneLine();
      this._advanceLineSchedule();
    }
  }

  advanceBeat() {
    if (this.mode !== "CUTSCENE" || !this.activeScene) return;
    if (this._lineTimer) {
      clearTimeout(this._lineTimer);
      this._lineTimer = null;
    }
    this.audio?.stopVoiceLine?.();
    const lines = this.activeScene?.lines || [];
    this.lineIndex += 1;
    if (this.lineIndex < lines.length) {
      this._renderCutsceneLine();
      this._advanceLineSchedule();
      this.onAction("CUTSCENE_BEAT_ADVANCE", {
        sceneId: this.activeScene?.id || "SCENE",
        beatIndex: this.lineIndex,
        totalBeats: lines.length,
      });
    } else {
      this._finishScene(false);
    }
  }

  _bindKeyListener() {
    this._unbindKeyListener();
    const win = this.el?.ownerDocument?.defaultView || (typeof window !== "undefined" ? window : null);
    if (!win?.addEventListener) return;
    const onKeyDown = (e) => {
      if (this.mode !== "CUTSCENE" || !this.el || this.el.classList.contains("is-hidden")) return;
      if (e.code === "Space" || e.key === " ") {
        e.preventDefault?.();
        this.audio?.playSFX?.("ui_card_select");
        this.advanceBeat();
      }
    };
    win.addEventListener("keydown", onKeyDown);
    this._keyCleanup = () => win.removeEventListener("keydown", onKeyDown);
  }

  _unbindKeyListener() {
    if (this._keyCleanup) {
      this._keyCleanup();
      this._keyCleanup = null;
    }
  }

  /**
   * Renders canonical IB1 End Credits roll (after Ending A, B, or C).
   */
  playCredits({ endingId = "ENDING_B", subtitle = "THE CYCLE CONTINUES" } = {}) {
    this._clearTimers();
    this._unbindKeyListener();
    this.mode = "CREDITS";
    this.creditsSpeed = 1;
    this.activeScene = { endingId, subtitle };
    if (!this.el) return;
    this.el.classList.remove("is-hidden");
    this.audio?.playMusic?.("track_11", { fadeSec: 0.9 });

    const doc = this.el.ownerDocument;
    this.el.innerHTML = "";
    const wrap = doc.createElement("div");
    wrap.className = "ib-bloodline-blackout ib-credits-screen";
    wrap.setAttribute("data-credits-screen", endingId);

    const filigreeHtml = `
      <div class="ib-filigree-rule" data-filigree-divider style="width:min(480px,74vw);" aria-hidden="true">
        <span class="ib-filigree-line"></span>
        <span class="ib-pangean-filigree-glyph" aria-hidden="true">──❖──</span>
        <svg class="ib-filigree-diamond" viewBox="0 0 20 10" fill="none">
          <path d="M2 5 L10 1 L18 5 L10 9 Z" stroke="#eec462" stroke-width="1.2" fill="rgba(107,228,255,0.32)"/>
        </svg>
        <span class="ib-filigree-line is-right"></span>
      </div>
    `;

    wrap.innerHTML = `
      ${filigreeHtml}
      <div class="ib-credits-header">
        <div class="ib-credits-logo-title">INFINITY BLADE</div>
        <div class="ib-credits-subtitle">${escapeHtml(subtitle)}</div>
      </div>
      <div class="ib-credits-roll-viewport" data-credits-viewport>
        <div class="ib-credits-roll-track" data-credits-track style="animation-duration:18s;">
          <div><strong>CREATED BY</strong> — ChAIR Entertainment &amp; Epic Games (2010)</div>
          <div><strong>DIRECTOR &amp; CREATIVE DESIGN</strong> — Donald Mustard</div>
          <div><strong>LEAD PROGRAMMING</strong> — Geremy Mustard, Scott K. Bowen</div>
          <div><strong>ART DIRECTION</strong> — Adam Ford</div>
          <div><strong>ORIGINAL MUSIC &amp; AUDIO</strong> — Josh Aker</div>
          <div><strong>LORE &amp; THE AWAKENING</strong> — Brandon Sanderson</div>
          <div><strong>PANGEAN DIALOGUE &amp; WORLD</strong> — Temple of Lantimor Archive</div>
        </div>
      </div>
      ${filigreeHtml}
    `;

    const actionsBar = doc.createElement("div");
    actionsBar.className = "ib-credits-actions";
    actionsBar.setAttribute("data-credits-actions", "true");

    const ffBtn = doc.createElement("button");
    ffBtn.type = "button";
    ffBtn.className = "ib-btn ib-btn-cyan";
    ffBtn.setAttribute("data-credits-ff", "true");
    ffBtn.textContent = "2x FAST-FORWARD";
    ffBtn.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_tab_switch");
      this.creditsSpeed = this.creditsSpeed === 2 ? 1 : 2;
      const track = wrap.querySelector("[data-credits-track]");
      if (track) {
        track.classList.toggle("is-fast-forward", this.creditsSpeed === 2);
        track.style.animationDuration = this.creditsSpeed === 2 ? "9s" : "18s";
      }
      ffBtn.classList.toggle("ib-btn-gold", this.creditsSpeed === 2);
      ffBtn.textContent = this.creditsSpeed === 2 ? "2x FAST-FORWARD: ON" : "2x FAST-FORWARD";
      this.onAction("CREDITS_FAST_FORWARD", { speed: this.creditsSpeed, endingId });
    });

    const contBtn = doc.createElement("button");
    contBtn.type = "button";
    contBtn.className = "ib-btn ib-btn-gold";
    contBtn.setAttribute("data-credits-continue", "true");
    contBtn.textContent = endingId === "ENDING_C" ? "PROCEED TO POST-GAME / NEWGAME+ >" : "CONTINUE BLOODLINE >";
    contBtn.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_engage_duel");
      this.hide();
      this.onAction("CREDITS_COMPLETE", { endingId });
    });

    const titleBtn = doc.createElement("button");
    titleBtn.type = "button";
    titleBtn.className = "ib-btn";
    titleBtn.setAttribute("data-credits-title", "true");
    titleBtn.textContent = "RETURN TO TITLE";
    titleBtn.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_back");
      this.hide();
      this.onAction("CREDITS_RETURN_TO_TITLE", { endingId });
      this.onAction("RETURN_TO_TITLE", { from: "CREDITS", endingId });
    });

    actionsBar.append(ffBtn, contBtn, titleBtn);
    wrap.appendChild(actionsBar);
    this.el.appendChild(wrap);
  }

  _advanceLineSchedule() {
    const lines = this.activeScene?.lines || [];
    if (this.lineIndex >= lines.length) {
      this._finishScene(false);
      return;
    }
    const line = lines[this.lineIndex];
    if (line.voiceId) {
      this.audio?.playVoiceLine?.(line.voiceId, { durationHintSec: line.durationSec || 2.4 });
    }
    const durMs = Math.max(600, Math.round((line.durationSec || 2.8) * 1000));
    this._lineTimer = setTimeout(() => {
      this.lineIndex += 1;
      if (this.lineIndex < lines.length) {
        this._renderCutsceneLine();
        this._advanceLineSchedule();
      } else {
        this._finishScene(false);
      }
    }, durMs);
  }

  _resolveChapterPlate() {
    const sc = this.activeScene;
    if (!sc || sc.chapterTitle === null) return null;
    const catScene = sc.id && CUTSCENES ? CUTSCENES[sc.id] : null;
    const fallback = sc.id ? CANONICAL_CHAPTER_PLATES[sc.id] : null;
    const chapterTitle =
      sc.chapterTitle !== undefined
        ? sc.chapterTitle
        : (catScene?.chapterTitle ?? fallback?.chapterTitle ?? "");
    const chapterSubtitle =
      sc.chapterSubtitle !== undefined
        ? sc.chapterSubtitle
        : (catScene?.chapterSubtitle ?? fallback?.chapterSubtitle ?? "");
    if (!chapterTitle && !chapterSubtitle) return null;
    return { chapterTitle, chapterSubtitle };
  }

  _renderCutsceneLine() {
    if (!this.el) return;
    const doc = this.el.ownerDocument;
    const line = (this.activeScene?.lines || [])[this.lineIndex] || { pangean: "", english: "" };
    this.el.innerHTML = "";

    // Tap catcher to reveal / highlight SKIP >> chevron (step_356_shot_1 & step_315_shot_1!)
    const catcher = doc.createElement("div");
    catcher.className = "ib-interactive";
    catcher.style.cssText = "position:absolute;inset:0;z-index:20;";
    catcher.addEventListener("pointerdown", () => this._revealSkipPill());

    // Top-center silver trapezoidal crossed-swords notch visible in 2010 cutscenes (step_356_shot_1!)
    const topNotchWrap = doc.createElement("div");
    topNotchWrap.className = "ib-exp-top-center";
    topNotchWrap.style.zIndex = "26";
    topNotchWrap.innerHTML = `<div class="ib-top-sword-notch" aria-hidden="true"><svg viewBox="0 0 28 24" width="22" height="19" fill="none" stroke="#f2f8ff" stroke-width="2.2" stroke-linecap="round"><line x1="6" y1="19" x2="22" y2="4"/><line x1="7" y1="14" x2="11" y2="18"/><line x1="22" y1="19" x2="6" y2="4"/><line x1="21" y1="14" x2="17" y2="18"/></svg></div>`;

    // Optional top-left fading gold-filigree Chapter Title Plate on cutscene intro beat (Cycle 04)
    let chapterPlate = null;
    if (this.lineIndex === 0) {
      const plateMeta = this._resolveChapterPlate();
      if (plateMeta) {
        chapterPlate = doc.createElement("div");
        chapterPlate.className = "ib-chapter-plate";
        chapterPlate.setAttribute("aria-hidden", "true");

        if (plateMeta.chapterTitle) {
          const titleEl = doc.createElement("div");
          titleEl.className = "ib-chapter-title";
          titleEl.textContent = plateMeta.chapterTitle;
          chapterPlate.appendChild(titleEl);
        }

        const ruleEl = doc.createElement("div");
        ruleEl.className = "ib-chapter-rule";
        ruleEl.innerHTML = `<svg class="ib-chapter-rule-diamond" viewBox="0 0 16 10" fill="none"><path d="M1 5 L8 1 L15 5 L8 9 Z" stroke="#eec462" stroke-width="1.2" fill="rgba(107,228,255,0.34)"/></svg><span class="ib-chapter-rule-line"></span>`;
        chapterPlate.appendChild(ruleEl);

        if (plateMeta.chapterSubtitle) {
          const subEl = doc.createElement("div");
          subEl.className = "ib-chapter-subtitle";
          subEl.textContent = plateMeta.chapterSubtitle;
          chapterPlate.appendChild(subEl);
        }
      }
    }

    const makeFiligreeRule = () => {
      const rule = doc.createElement("div");
      rule.className = "ib-filigree-rule";
      rule.setAttribute("aria-hidden", "true");
      rule.innerHTML = `
        <span class="ib-filigree-line"></span>
        <svg class="ib-filigree-diamond" viewBox="0 0 20 10" fill="none">
          <path d="M2 5 L10 1 L18 5 L10 9 Z" stroke="#eec462" stroke-width="1.2" fill="rgba(107,228,255,0.32)"/>
        </svg>
        <span class="ib-filigree-line is-right"></span>
      `;
      return rule;
    };

    const botBar = doc.createElement("div");
    botBar.className = "ib-letterbox-bottom ib-subtitle-ribbon";
    botBar.setAttribute("data-subtitle-ribbon", "true");
    const hasSubtitleContent = Boolean(line.pangean || line.english);
    if (hasSubtitleContent) {
      botBar.appendChild(makeFiligreeRule());

      if (line.pangean) {
        const pEl = doc.createElement("div");
        pEl.className = "ib-subtitle-pangean";
        pEl.textContent = line.speaker ? `${line.speaker}: "${line.pangean}"` : `"${line.pangean}"`;
        botBar.appendChild(pEl);
      }
      const eEl = doc.createElement("div");
      eEl.className = "ib-subtitle-text";
      eEl.textContent = line.english || line.pangean || "";
      botBar.appendChild(eEl);

      botBar.appendChild(makeFiligreeRule());
    } else {
      botBar.style.background = "transparent";
      const eEl = doc.createElement("div");
      eEl.className = "ib-subtitle-text";
      eEl.textContent = "";
      botBar.appendChild(eEl);
    }

    // Cycle 13: Unified Top-Right Cutscene HUD Bar (`Beat k / N • Tap/Space Next • Skip`)
    // Placed in the top-right safe zone so it has 0 px² overlap with top-left `.ib-chapter-plate`,
    // top-center `.ib-top-sword-notch`, and bottom-center `.ib-subtitle-ribbon` on 932x430 & 1440x900!
    const totalBeats = Math.max(1, (this.activeScene?.lines || []).length);
    const beatNum = Math.min(totalBeats, this.lineIndex + 1);
    const hudBar = doc.createElement("div");
    hudBar.className = `ib-cutscene-hud-bar${this.skipVisible ? " is-revealed" : ""}`;
    hudBar.setAttribute("data-cutscene-hud-bar", "true");

    const beatBadge = doc.createElement("span");
    beatBadge.className = "ib-cutscene-beat-pill";
    beatBadge.setAttribute("data-cutscene-beat", `${beatNum}/${totalBeats}`);
    beatBadge.textContent = `Beat ${beatNum} / ${totalBeats}`;

    const sep1 = doc.createElement("span");
    sep1.className = "ib-cutscene-hud-sep";
    sep1.setAttribute("aria-hidden", "true");
    sep1.textContent = "•";

    const nextBtn = doc.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "ib-cutscene-next-btn";
    nextBtn.setAttribute("data-cutscene-next", "true");
    nextBtn.title = "Advance Beat (Tap / Space)";
    nextBtn.textContent = "Tap/Space Next";
    nextBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.audio?.playSFX?.("ui_card_select");
      this.advanceBeat();
    });

    const sep2 = doc.createElement("span");
    sep2.className = "ib-cutscene-hud-sep";
    sep2.setAttribute("aria-hidden", "true");
    sep2.textContent = "•";

    const ffBtn = doc.createElement("button");
    ffBtn.type = "button";
    ffBtn.className = `ib-cutscene-ff-btn${this.skipVisible ? " is-revealed" : ""}`;
    ffBtn.setAttribute("data-cutscene-skip", "true");
    ffBtn.title = "Skip Cutscene";
    ffBtn.innerHTML = `<span class="ib-skip-hold-fill" data-skip-hold-fill style="width:0%"></span><span class="ib-skip-label">Skip &gt;&gt;</span>`;
    const holdFill = ffBtn.querySelector("[data-skip-hold-fill]");
    const clearHold = () => {
      if (this._holdTimer) {
        clearTimeout(this._holdTimer);
        this._holdTimer = null;
      }
      if (holdFill) holdFill.style.width = "0%";
    };
    ffBtn.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      if (holdFill) holdFill.style.width = "100%";
      if (this._holdTimer) clearTimeout(this._holdTimer);
      this._holdTimer = setTimeout(() => {
        this._holdTimer = null;
        this.audio?.playSFX?.("ui_modal_close");
        this._finishScene(true);
      }, 420);
    });
    ffBtn.addEventListener("pointerup", clearHold);
    ffBtn.addEventListener("pointercancel", clearHold);
    ffBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      clearHold();
      this.audio?.playSFX?.("ui_modal_close");
      this._finishScene(true);
    });
    this._ffBtn = ffBtn;
    this._hudBar = hudBar;
    hudBar.append(beatBadge, sep1, nextBtn, sep2, ffBtn);

    if (chapterPlate) {
      this.el.append(catcher, topNotchWrap, chapterPlate, botBar, hudBar);
    } else {
      this.el.append(catcher, topNotchWrap, botBar, hudBar);
    }
  }

  _revealSkipPill() {
    this.skipVisible = true;
    if (this._hudBar) this._hudBar.classList.add("is-revealed");
    if (this._ffBtn) {
      this._ffBtn.classList.add("is-revealed");
    } else {
      this._renderCutsceneLine();
    }
    if (this._skipHideTimer) clearTimeout(this._skipHideTimer);
    this._skipHideTimer = setTimeout(() => {
      this.skipVisible = false;
      if (this.mode === "CUTSCENE" && this.el && !this.el.classList.contains("is-hidden")) {
        this._hudBar?.classList?.remove("is-revealed");
        this._ffBtn?.classList?.remove("is-revealed");
      }
    }, 2500);
  }

  _finishScene(skipped) {
    const sceneId = this.activeScene?.id || "SCENE";
    this.hide();
    this.onAction("CUTSCENE_COMPLETE", { sceneId, skipped });
  }

  hide() {
    this._clearTimers();
    this._unbindKeyListener();
    this.audio?.stopVoiceLine?.();
    if (this.el) this.el.classList.add("is-hidden");
  }

  _clearTimers() {
    if (this._lineTimer) clearTimeout(this._lineTimer);
    if (this._skipHideTimer) clearTimeout(this._skipHideTimer);
    if (this._holdTimer) clearTimeout(this._holdTimer);
    this._lineTimer = null;
    this._skipHideTimer = null;
    this._holdTimer = null;
  }

  destroy() {
    this._clearTimers();
    this._unbindKeyListener();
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
