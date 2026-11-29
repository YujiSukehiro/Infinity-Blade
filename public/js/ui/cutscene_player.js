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
    this.mode = "CUTSCENE";
    this.activeScene = scene || {
      id: "SCENE_VOW",
      lines: [{ voiceId: "vow_01", pangean: "Padre, vego vonzé!", english: "Father, I will avenge you!", durationSec: 2.8 }],
    };
    this.lineIndex = 0;
    this.skipVisible = false;
    if (this.el) {
      this.el.classList.remove("is-hidden");
      this._renderCutsceneLine();
      this._advanceLineSchedule();
    }
  }

  /**
   * Renders canonical IB1 End Credits roll (after Ending A, B, or C).
   */
  playCredits({ endingId = "ENDING_B", subtitle = "THE CYCLE CONTINUES" } = {}) {
    this._clearTimers();
    this.mode = "CREDITS";
    this.activeScene = { endingId, subtitle };
    if (!this.el) return;
    this.el.classList.remove("is-hidden");
    this.audio?.playMusic?.("track_11", { fadeSec: 0.9 });

    const doc = this.el.ownerDocument;
    this.el.innerHTML = "";
    const wrap = doc.createElement("div");
    wrap.className = "ib-bloodline-blackout";
    wrap.innerHTML = `
      <div style="font-family:var(--ib-font-display);font-size:clamp(1.5rem,3.4vw,2.5rem);color:var(--ib-gold-bright);letter-spacing:0.14em;">
        INFINITY BLADE
      </div>
      <div style="color:var(--ib-shield-soft);font-size:0.9rem;letter-spacing:0.12em;">${escapeHtml(subtitle)}</div>
      <div style="max-width:520px;text-align:center;color:var(--ib-text-silver);font-size:0.86rem;line-height:1.65;margin:10px 0;">
        <div><strong>CREATED BY</strong> — ChAIR Entertainment &amp; Epic Games (2010)</div>
        <div><strong>DIRECTOR &amp; DESIGN</strong> — Donald Mustard</div>
        <div><strong>PROGRAMMING</strong> — Geremy Mustard, Scott K. Bowen</div>
        <div><strong>ART DIRECTION</strong> — Adam Ford</div>
        <div><strong>ORIGINAL MUSIC &amp; SOUND</strong> — Josh Aker</div>
        <div><strong>LORE &amp; AWAKENING</strong> — Brandon Sanderson</div>
      </div>
    `;
    const contBtn = doc.createElement("button");
    contBtn.className = "ib-btn ib-btn-gold";
    contBtn.textContent = endingId === "ENDING_C" ? "PROCEED TO POST-GAME / NEWGAME+ >" : "CONTINUE BLOODLINE >";
    contBtn.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_equip");
      this.hide();
      this.onAction("CREDITS_COMPLETE", { endingId });
    });
    wrap.appendChild(contBtn);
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
    botBar.className = "ib-letterbox-bottom";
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

    // Bottom-right brushed-silver `>>` skip chevron (step_356_shot_1_ib1_approach_332s.png!)
    const ffBtn = doc.createElement("button");
    ffBtn.className = `ib-cutscene-ff-btn${this.skipVisible ? " is-revealed" : ""}`;
    ffBtn.title = "Skip Cutscene";
    ffBtn.textContent = this.skipVisible ? "SKIP >>" : ">>";
    ffBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.audio?.playSFX?.("ui_tap");
      this._finishScene(true);
    });
    this._ffBtn = ffBtn;

    if (chapterPlate) {
      this.el.append(catcher, topNotchWrap, chapterPlate, botBar, ffBtn);
    } else {
      this.el.append(catcher, topNotchWrap, botBar, ffBtn);
    }
  }

  _revealSkipPill() {
    this.skipVisible = true;
    if (this._ffBtn) {
      this._ffBtn.className = "ib-cutscene-ff-btn is-revealed";
      this._ffBtn.textContent = "SKIP >>";
    } else {
      this._renderCutsceneLine();
    }
    if (this._skipHideTimer) clearTimeout(this._skipHideTimer);
    this._skipHideTimer = setTimeout(() => {
      this.skipVisible = false;
      if (this.mode === "CUTSCENE" && this.el && !this.el.classList.contains("is-hidden")) {
        if (this._ffBtn) {
          this._ffBtn.className = "ib-cutscene-ff-btn";
          this._ffBtn.textContent = ">>";
        }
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
    this.audio?.stopVoiceLine?.();
    if (this.el) this.el.classList.add("is-hidden");
  }

  _clearTimers() {
    if (this._lineTimer) clearTimeout(this._lineTimer);
    if (this._skipHideTimer) clearTimeout(this._skipHideTimer);
    this._lineTimer = null;
    this._skipHideTimer = null;
  }

  destroy() {
    this._clearTimers();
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
