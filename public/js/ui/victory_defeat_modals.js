/**
 * Infinity Blade (2010, v1.0-v1.4) — Screens 06-08: Victory Summary, Defeat Modal,
 * Generational Bloodline Card & Diegetic 3D Throne Room Choice
 * Canonical Spec: docs/research/05_visuals_ui_audio_and_references.md (Sec 3.6)
 *
 * Strictly enforces:
 * - 5 IB1 Victory Performance Modifiers (Kill Speed, Finishing Bonus, Shield Remaining, Super Used, Magic Used)
 * - 1/N Equipped-Slot Mastery XP Split (20% x 5 or 25% x 4) where already-Mastered items discard their share in CRIMSON RED!
 * - Mid-castle Defeat (Restart Battle vs Save & Next Bloodline) + Prologue Negative Bloodlines (-1..-10)
 * - "20 YEARS LATER... BLOODLINE X" black-and-gold generational card
 * - Diegetic 3D Throne Choice Circles at ~33% God King HP (Tap Raidriar "Join Me" vs Tap Fallen Sword "Fight")
 */

export function toRomanNumeral(num) {
  const n = Math.max(1, Math.min(3999, Math.abs(Math.trunc(Number(num) || 1))));
  const table = [
    [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"],
    [100, "C"], [90, "XC"], [50, "L"], [40, "XL"],
    [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
  ];
  let rem = n;
  let out = "";
  for (const [val, sym] of table) {
    while (rem >= val) {
      out += sym;
      rem -= val;
    }
  }
  return out;
}

export class VictoryDefeatModals {
  constructor({ onAction = () => {}, audio = null } = {}) {
    this.onAction = onAction;
    this.audio = audio;
    this.el = null;
    this.mode = null; // 'VICTORY' | 'DEFEAT' | 'BLOODLINE_CARD' | 'THRONE_CHOICE' | 'HOLOGRAM_CONSOLE'
    this.data = {};
  }

  mount(parent) {
    this.el = parent.ownerDocument.createElement("section");
    this.el.className = "ib-screen ib-modals-screen is-hidden";
    this.el.dataset.screen = "MODALS";
    parent.appendChild(this.el);
    return this;
  }

  showVictory(summary = {}) {
    this.mode = "VICTORY";
    this.data = summary;
    if (!this.el) return;
    this.el.classList.remove("is-hidden");
    if (summary.leveledUp || (summary.newlyMasteredIds || []).length > 0) {
      this.audio?.playSFX?.("ui_mastered");
    }
    this._renderVictory();
  }

  showDefeat(info = {}) {
    this.mode = "DEFEAT";
    this.data = info;
    if (!this.el) return;
    this.el.classList.remove("is-hidden");
    this._renderDefeat();
  }

  showBloodlineTransition({
    yearsLater = 20,
    bloodline = 2,
    headline = null,
    subheadline = null,
    note = "Retains Gold, XP, Level & Equipment",
  } = {}) {
    this.mode = "BLOODLINE_CARD";
    this.data = { yearsLater, bloodline, headline, subheadline, note };
    if (!this.el) return;
    this.el.classList.remove("is-hidden");
    this.audio?.playMusic?.("track_02", { fadeSec: 0.6 });
    this._renderBloodlineCard();
  }

  /**
   * Renders the iconic ~33% HP God King disarm diegetic 3D tap circles in world-projected space!
   */
  showThroneDiegeticChoice({ raidriarScreenX = 0.52, raidriarScreenY = 0.36, swordScreenX = 0.38, swordScreenY = 0.76 } = {}) {
    this.mode = "THRONE_CHOICE";
    this.data = { raidriarScreenX, raidriarScreenY, swordScreenX, swordScreenY };
    if (!this.el) return;
    this.el.classList.remove("is-hidden");
    this._renderThroneChoice();
  }

  showHologramPrompt({ endingId = "ENDING_B", canStartNgPlus = false, consoleScreenX = 0.50, consoleScreenY = 0.58 } = {}) {
    this.mode = "HOLOGRAM_CONSOLE";
    this.data = { endingId, canStartNgPlus, consoleScreenX, consoleScreenY };
    if (!this.el) return;
    this.el.classList.remove("is-hidden");
    this._renderHologramPrompt();
  }

  hide() {
    this.mode = null;
    if (this.el) this.el.classList.add("is-hidden");
  }

  _renderVictory() {
    const doc = this.el.ownerDocument;
    const d = this.data;
    this.el.innerHTML = "";

    const mods = d.modifiers || {};
    const slots = d.slotResults || []; // [{ slot, itemName, xpGained, wastedXp, pct, wasAlreadyMastered, justMastered }]
    const newlyMasteredSlots = slots.filter((sl) => Boolean(sl.justMastered));
    const justMasteredCount = Math.max(newlyMasteredSlots.length, (d.newlyMasteredIds || []).length);

    const slotRowsHtml = slots
      .map((sl) => {
        const pct = sl.wasAlreadyMastered || sl.justMastered ? 100 : Math.min(100, Math.round(sl.pct ?? 0));
        let statusHtml = "";
        if (sl.justMastered) {
          statusHtml = `<span class="ib-victory-mastered-badge" data-item-mastered-badge>★ ITEM MASTERED (+1 SP)</span>`;
        } else if (sl.wasAlreadyMastered) {
          statusHtml = `<span class="ib-xp-slot-wasted">MASTERED — DISCARDED -${Number(sl.wastedXp || 0).toLocaleString("en-US")} XP!</span>`;
        } else {
          statusHtml = `<span style="color:var(--ib-shield-soft);">+${Number(sl.xpGained || 0).toLocaleString("en-US")} XP (${pct}%)</span>`;
        }

        const fillMod = sl.wasAlreadyMastered ? " is-wasted" : (sl.justMastered ? " is-mastered" : "");
        const rowMod = sl.justMastered ? " is-just-mastered" : "";
        return `
          <div class="ib-victory-slot-row${rowMod}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:0.72rem;line-height:1.15;">
              <strong>${escapeHtml(sl.itemName)}</strong>
              ${statusHtml}
            </div>
            <div class="ib-victory-xp-track">
              <div class="ib-victory-xp-fill${fillMod}" style="width:${pct}%;"></div>
            </div>
          </div>
        `;
      })
      .join("");

    const masteredSummaryHtml =
      justMasteredCount > 0 && newlyMasteredSlots.length === 0
        ? `<div class="ib-victory-mastered-banner" data-item-mastered-badge>★ ITEM MASTERED (+${justMasteredCount} SP)</div>`
        : "";

    const skillPtsAwarded = Math.max(2, (Number(d.levelsGained) || 1) * 2);
    const levelUpBannerHtml = d.leveledUp
      ? `<div class="ib-victory-levelup-banner" data-levelup-banner>⚔ LEVEL UP!${
          d.newLevel ? ` LVL ${d.newLevel}` : ""
        } • +${skillPtsAwarded} SKILL POINTS EARNED</div>`
      : "";

    const formattedTotalXp = Number(d.totalXp ?? 0).toLocaleString("en-US");
    const formattedGold = Number(d.goldEarned ?? 0).toLocaleString("en-US");

    const backdrop = doc.createElement("div");
    backdrop.className = "ib-modal-backdrop";
    backdrop.innerHTML = `
      <div class="ib-panel ib-panel-gold ib-modal-card ib-victory-card" style="padding:10px 16px;">
        <div style="font-family:var(--ib-font-display);font-size:1.26rem;line-height:1.08;color:var(--ib-gold-bright);text-align:center;letter-spacing:0.14em;">
          VICTORY!
        </div>
        <div class="ib-filigree-rule" style="width:72%;margin:3px auto 5px;" aria-hidden="true">
          <span class="ib-filigree-line"></span>
          <svg class="ib-filigree-diamond" viewBox="0 0 20 10" fill="none">
            <path d="M2 5 L10 1 L18 5 L10 9 Z" stroke="#eec462" stroke-width="1.2" fill="rgba(107,228,255,0.32)"/>
          </svg>
          <span class="ib-filigree-line is-right"></span>
        </div>

        <div class="ib-victory-tally-hero" data-victory-tally>
          <div class="ib-victory-tally-pill is-xp" data-victory-xp>+${formattedTotalXp} XP</div>
          <div class="ib-victory-tally-pill is-gold" data-victory-gold>+${formattedGold} GOLD</div>
        </div>

        ${levelUpBannerHtml}
        ${masteredSummaryHtml}

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:3px 10px;margin:5px 0;padding:5px 9px;background:rgba(8,12,20,0.78);border-radius:6px;font-size:0.71rem;">
          <div>BASE BATTLE XP: <strong>+${Number(d.baseXp ?? 110).toLocaleString("en-US")}</strong></div>
          <div style="text-align:right;color:var(--ib-gold-bright);">GOLD LOOTED: <strong>+${formattedGold} GOLD</strong></div>
          <div>SPEED BONUS: <strong>+${Math.round((mods.speed ?? 0) * 100)}%</strong></div>
          <div style="text-align:right;">FINISHING BONUS: <strong>+${Math.round((mods.finishing ?? 0) * 100)}%</strong></div>
          <div>SHIELD INTACT: <strong>+${Math.round((mods.shield ?? 0) * 100)}%</strong></div>
          <div style="text-align:right;">SUPER / MAGIC: <strong>+${Math.round(((mods.super ?? 0) + (mods.magic ?? 0)) * 100)}%</strong></div>
          <div style="grid-column:1 / -1;border-top:1px solid rgba(238,196,98,0.3);padding-top:3px;display:flex;justify-content:space-between;">
            <span>TOTAL BATTLE XP (SPLIT 1/${slots.length || 5} PER GEAR SLOT):</span>
            <strong style="color:var(--ib-shield-soft);">+${formattedTotalXp} XP (CHAR +${Number(d.characterXpGained ?? d.totalXp ?? 0).toLocaleString("en-US")} XP)</strong>
          </div>
        </div>

        <div style="display:grid;gap:3px;margin-bottom:7px;">
          ${slotRowsHtml}
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
          <div data-levelup-slot></div>
          <button class="ib-btn ib-btn-cyan" data-continue>CONTINUE &gt;</button>
        </div>
      </div>
    `;

    if (d.leveledUp || (d.unspentStatPoints ?? 0) > 0) {
      const lvBtn = doc.createElement("button");
      lvBtn.className = "ib-btn ib-btn-gold";
      lvBtn.textContent = d.leveledUp
        ? `LEVEL UP! (+2 SKILL PTS) — ALLOCATE (${d.unspentStatPoints || 2})`
        : `ALLOCATE SKILL POINTS (${d.unspentStatPoints})`;
      lvBtn.addEventListener("click", () => {
        this.audio?.playSFX?.("ui_stat_upgrade");
        this.hide();
        this.onAction("VICTORY_OPEN_STATS", {});
      });
      backdrop.querySelector("[data-levelup-slot]")?.appendChild(lvBtn);
    }

    backdrop.querySelector("[data-continue]")?.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_modal_close");
      this.hide();
      this.onAction("VICTORY_CONTINUE", {});
    });

    this.el.appendChild(backdrop);
  }

  _renderDefeat() {
    const doc = this.el.ownerDocument;
    const d = this.data;
    this.el.innerHTML = "";

    const isPrologueTutorial = Boolean(d.isPrologueTutorial);
    const isGodKingExecution = Boolean(d.isGodKing);

    const backdrop = doc.createElement("div");
    backdrop.className = "ib-modal-backdrop";
    backdrop.innerHTML = `
      <div class="ib-panel ib-modal-card" style="max-width:480px;border-color:#ff4d4d;text-align:center;">
        <div style="font-family:var(--ib-font-display);font-size:1.45rem;color:#ff4d4d;letter-spacing:0.1em;margin-bottom:8px;">
          YOU HAVE BEEN DEFEATED
        </div>
        <div style="font-size:0.85rem;color:var(--ib-text-silver);margin-bottom:18px;">
          ${isGodKingExecution
            ? "The God King claims another Sacrifice. Your descendant will inherit your level, gold, and blades."
            : (isPrologueTutorial
              ? "Retry the Dark Knight, or Restart Castle to enter the secret Negative Bloodline!"
              : "Retry this Titan encounter, or save your progress and advance to the next Bloodline.")}
        </div>
        <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap;" data-defeat-actions></div>
      </div>
    `;

    const actHost = backdrop.querySelector("[data-defeat-actions]");
    if (!isGodKingExecution) {
      const retryBtn = doc.createElement("button");
      retryBtn.className = "ib-btn ib-btn-cyan";
      retryBtn.textContent = "RESTART BATTLE";
      retryBtn.addEventListener("click", () => {
        this.audio?.playSFX?.("ui_engage_duel");
        this.hide();
        this.onAction("DEFEAT_RESTART_BATTLE", {});
      });
      actHost.appendChild(retryBtn);
    }

    const nextBlBtn = doc.createElement("button");
    nextBlBtn.className = "ib-btn ib-btn-gold";
    nextBlBtn.textContent = isPrologueTutorial ? "RESTART CASTLE" : "SAVE & NEXT BLOODLINE";
    nextBlBtn.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_modal_open");
      this.hide();
      this.onAction(isPrologueTutorial ? "PROLOGUE_ENTER_NEGATIVE_BLOODLINE" : "DEFEAT_NEXT_BLOODLINE", {});
    });
    actHost.appendChild(nextBlBtn);

    this.el.appendChild(backdrop);
  }

  _renderBloodlineCard() {
    const doc = this.el.ownerDocument;
    const { yearsLater = 20, bloodline = 2, headline = null, subheadline = null, note = "Retains Gold, XP, Level & Equipment" } = this.data;
    this.el.innerHTML = "";

    const blNum = Number(bloodline) || 1;
    const isNegative = blNum < 0;
    const roman = toRomanNumeral(Math.abs(blNum));

    const blackout = doc.createElement("div");
    blackout.className = `ib-bloodline-card-vignette${isNegative ? " is-negative-eclipse" : ""}`;
    blackout.setAttribute("data-bloodline-theme", isNegative ? "negative-eclipse" : "golden-scion");

    const diamondStroke = isNegative ? "#ff6868" : "#eec462";
    const diamondFill = isNegative ? "rgba(255, 72, 88, 0.38)" : "rgba(107, 228, 255, 0.32)";
    const ruleSvg = `
      <div class="ib-filigree-rule${isNegative ? " is-crimson-eclipse" : ""}" data-filigree-divider style="width:min(460px,72vw);" aria-hidden="true">
        <span class="ib-filigree-line"></span>
        <span class="ib-pangean-filigree-glyph" aria-hidden="true">──❖──</span>
        <svg class="ib-filigree-diamond" viewBox="0 0 20 10" fill="none">
          <path d="M2 5 L10 1 L18 5 L10 9 Z" stroke="${diamondStroke}" stroke-width="1.2" fill="${diamondFill}"/>
        </svg>
        <span class="ib-filigree-line is-right"></span>
      </div>
    `;

    const kickerText = headline
      ? String(headline).toUpperCase()
      : isNegative
        ? `ECLIPSE OF THE SACRIFICE • DEPTH ${Math.abs(blNum)}`
        : `${yearsLater} YEARS LATER...`;
    const mainTitle = subheadline ? String(subheadline).toUpperCase() : `BLOODLINE ${blNum}`;
    const scionSubtitle = isNegative
      ? `NEGATIVE BLOODLINE ${roman} — CRIMSON ECLIPSE`
      : `BLOODLINE ${roman} — YEARS LATER`;

    blackout.innerHTML = `
      ${ruleSvg}
      <div class="ib-bloodline-kicker">
        ${escapeHtml(kickerText)}
      </div>
      <div class="ib-bloodline-main-title">
        ${escapeHtml(mainTitle)}
      </div>
      <div class="ib-bloodline-scion-sub" data-bloodline-subtitle>
        ${escapeHtml(scionSubtitle)}
      </div>
      <div style="font-size:0.82rem;color:${isNegative ? "#ffb8c0" : "var(--ib-shield-soft)"};margin-bottom:2px;">
        ${escapeHtml(note)}
      </div>
      ${ruleSvg}
      <button class="ib-btn ${isNegative ? "ib-btn-crimson" : "ib-btn-gold"}" data-begin-bl style="margin-top:4px;">ENTER THE CITADEL &gt;</button>
    `;
    blackout.querySelector("[data-begin-bl]")?.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_engage_duel");
      this.hide();
      this.onAction("BLOODLINE_CARD_COMPLETE", { bloodline: blNum });
    });
    this.el.appendChild(blackout);
  }

  _renderThroneChoice() {
    const doc = this.el.ownerDocument;
    const d = this.data;
    this.el.innerHTML = "";

    // Subtitle bar at bottom + two diegetic 3D world-projected selection circles!
    const topHint = doc.createElement("div");
    topHint.style.cssText = "position:absolute;top:calc(var(--safe-top) + 14px);left:50%;transform:translateX(-50%);padding:6px 16px;border-radius:999px;background:rgba(8,12,20,0.86);border:1.5px solid var(--ib-bevel-gold);font-family:var(--ib-font-display);font-size:0.85rem;color:var(--ib-gold-bright);";
    topHint.textContent = "\"JOIN ME, AND SERVE AT MY SIDE...\"";

    const joinNode = doc.createElement("div");
    joinNode.className = "ib-world-node";
    joinNode.style.left = `${Math.round(d.raidriarScreenX * 100)}%`;
    joinNode.style.top = `${Math.round(d.raidriarScreenY * 100)}%`;
    joinNode.innerHTML = `
      <div class="ib-blue-path-ring" style="border-color:var(--ib-gold-bright);">
        <svg viewBox="0 0 28 28" width="24" height="24" fill="none" stroke="#ffe28c" stroke-width="2.1" stroke-linejoin="round">
          <path d="M4 20 L6 9 L11 14 L14 7 L17 14 L22 9 L24 20 Z" />
        </svg>
      </div>
      <div style="margin-top:6px;padding:3px 11px;border-radius:4px;background:rgba(16,12,6,0.92);border:1px solid var(--ib-gold-bright);color:var(--ib-gold-bright);font-family:var(--ib-font-display);font-weight:800;font-size:0.76rem;">
        JOIN THE GOD KING
      </div>
    `;
    joinNode.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_modal_open");
      this.hide();
      this.onAction("THRONE_CHOICE_JOIN", {});
    });

    const swordNode = doc.createElement("div");
    swordNode.className = "ib-world-node";
    swordNode.style.left = `${Math.round(d.swordScreenX * 100)}%`;
    swordNode.style.top = `${Math.round(d.swordScreenY * 100)}%`;
    swordNode.innerHTML = `
      <div class="ib-blue-path-ring">
        <svg viewBox="0 0 28 28" width="24" height="24" fill="none" stroke="#eefaff" stroke-width="2.3" stroke-linecap="round">
          <line x1="6" y1="22" x2="22" y2="6" /><line x1="7" y1="16" x2="12" y2="21" />
          <line x1="22" y1="22" x2="6" y2="6" /><line x1="21" y1="16" x2="16" y2="21" />
        </svg>
      </div>
      <div style="margin-top:6px;padding:3px 11px;border-radius:4px;background:rgba(6,14,24,0.94);border:1px solid var(--ib-shield-cyan);color:#fff;font-family:var(--ib-font-display);font-weight:800;font-size:0.76rem;">
        RECLAIM SWORD &amp; FIGHT!
      </div>
    `;
    swordNode.addEventListener("click", () => {
      this.audio?.playSFX?.("parry_clang");
      this.hide();
      this.onAction("THRONE_CHOICE_FIGHT", {});
    });

    this.el.append(topHint, joinNode, swordNode);
  }

  _renderHologramPrompt() {
    const doc = this.el.ownerDocument;
    const { endingId, canStartNgPlus, consoleScreenX, consoleScreenY } = this.data;
    this.el.innerHTML = "";

    const isEarthMoon = endingId === "ENDING_C";
    const holoTitle = isEarthMoon
      ? "EARTH &amp; SHATTERED MOON TELEMETRY ACTIVE"
      : "GLOBAL CITADEL BEACONS HOLOGRAM ACTIVE";
    const holoSvg = isEarthMoon
      ? `<svg viewBox="0 0 48 48" width="42" height="42" fill="none">
           <circle cx="21" cy="26" r="12" stroke="#6be4ff" stroke-width="2" />
           <ellipse cx="21" cy="26" rx="12" ry="4.5" stroke="rgba(107,228,255,0.55)" stroke-width="1.2" />
           <circle cx="35" cy="13" r="4.2" stroke="#ffe28c" stroke-width="1.8" stroke-dasharray="4 2" />
           <circle cx="41" cy="17" r="1.4" fill="#ffe28c" />
           <circle cx="38" cy="8" r="1.1" fill="#ffe28c" />
         </svg>`
      : `<svg viewBox="0 0 48 48" width="42" height="42" fill="none">
           <circle cx="24" cy="24" r="14" stroke="#6be4ff" stroke-width="2" />
           <ellipse cx="24" cy="24" rx="14" ry="5.5" stroke="rgba(107,228,255,0.55)" stroke-width="1.2" />
           <ellipse cx="24" cy="24" rx="5.5" ry="14" stroke="rgba(107,228,255,0.55)" stroke-width="1.2" />
           <circle cx="19" cy="18" r="2" fill="#ffe28c" />
           <circle cx="29" cy="22" r="2" fill="#ffe28c" />
           <circle cx="23" cy="30" r="2" fill="#ffe28c" />
         </svg>`;

    const node = doc.createElement("div");
    node.className = "ib-world-node";
    node.style.left = `${Math.round(consoleScreenX * 100)}%`;
    node.style.top = `${Math.round(consoleScreenY * 100)}%`;
    node.innerHTML = `
      <div class="ib-holo-reticle">${holoSvg}</div>
      <div class="ib-holo-console-plate">
        <div style="color:var(--ib-gold-bright);font-size:0.68rem;letter-spacing:0.14em;margin-bottom:2px;">AEGIS ORBITAL PROJECTION</div>
        <div style="font-weight:900;">${holoTitle}</div>
        <div style="color:#ffffff;font-size:0.72rem;margin-top:3px;">TAP CONSOLE TO CONTINUE &gt;</div>
      </div>
    `;
    node.addEventListener("click", () => {
      this.audio?.playSFX?.("magic_ready");
      if (!canStartNgPlus) {
        this.hide();
        this.onAction("HOLOGRAM_PROCEED_NEXT_BLOODLINE", { endingId });
        return;
      }
      // Ending C choice: Continue Current Lineage OR Start NewGame+ (Item^2 re-mastery!)
      this._renderNgPlusChoiceModal(doc, endingId);
    });
    this.el.appendChild(node);
  }

  _renderNgPlusChoiceModal(doc, endingId) {
    this.el.innerHTML = "";
    const backdrop = doc.createElement("div");
    backdrop.className = "ib-modal-backdrop";
    backdrop.innerHTML = `
      <div class="ib-panel ib-panel-gold ib-modal-card" style="max-width:520px;text-align:center;">
        <div style="font-family:var(--ib-font-display);font-size:1.35rem;color:var(--ib-gold-bright);letter-spacing:0.12em;">
          ALL GOOD THINGS...
        </div>
        <div class="ib-filigree-rule" style="width:76%;margin:4px auto 10px;" aria-hidden="true">
          <span class="ib-filigree-line"></span>
          <svg class="ib-filigree-diamond" viewBox="0 0 20 10" fill="none">
            <path d="M2 5 L10 1 L18 5 L10 9 Z" stroke="#eec462" stroke-width="1.2" fill="rgba(107,228,255,0.32)"/>
          </svg>
          <span class="ib-filigree-line is-right"></span>
        </div>
        <div style="font-size:0.84rem;color:var(--ib-text-silver);margin-bottom:14px;line-height:1.45;">
          Archarin has fallen. Continue your current Bloodline with all gear, or begin <strong style="color:var(--ib-gold-bright);">NewGame+</strong> to unlock uncapped Item Re-Mastery (<strong style="color:var(--ib-shield-soft);">Item²</strong>) and higher-tier rewards!
        </div>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
          <button class="ib-btn ib-btn-cyan" data-cont-bl>CONTINUE NEXT BLOODLINE</button>
          <button class="ib-btn ib-btn-gold" data-start-ngp>BEGIN NEWGAME+ &gt;</button>
        </div>
      </div>
    `;
    backdrop.querySelector("[data-cont-bl]")?.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_modal_close");
      this.hide();
      this.onAction("HOLOGRAM_PROCEED_NEXT_BLOODLINE", { endingId });
    });
    backdrop.querySelector("[data-start-ngp]")?.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_mastered");
      this.hide();
      this.onAction("START_NEW_GAME_PLUS", { endingId });
    });
    this.el.appendChild(backdrop);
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
