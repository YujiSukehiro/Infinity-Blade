/**
 * Infinity Blade (2010, v1.0-v1.4) — Screen 02 & Credits: Cutscene Player & Pangean Subtitles
 * Plays real-time cutscene subtitle timelines (Scenes 1-8 from 03_world_story_and_progression.md),
 * triggers Pangean VO via WebAudioMixer, handles tap-to-reveal SKIP >>, and renders End Credits.
 */

export class CutscenePlayer {
  constructor({ onAction = () => {}, audio = null } = {}) {
    this.onAction = onAction;
    this.audio = audio;
    this.el = null;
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

    this.el.append(catcher, topNotchWrap, botBar, ffBtn);
  }

  _revealSkipPill() {
    this.skipVisible = true;
    this._renderCutsceneLine();
    if (this._skipHideTimer) clearTimeout(this._skipHideTimer);
    this._skipHideTimer = setTimeout(() => {
      this.skipVisible = false;
      if (this.mode === "CUTSCENE" && this.el && !this.el.classList.contains("is-hidden")) {
        this._renderCutsceneLine();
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
