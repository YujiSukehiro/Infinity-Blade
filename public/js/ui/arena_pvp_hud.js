/**
 * Ebbsworn (the Dry Dock) — Screen 09: Survivor & 1v1 Wrecker Multiplayer HUD
 * Canonical Spec: 01_combat_and_controls.md (Sec 8), 04_enemies_and_bosses.md (Sec 7), 05 (Sec 3.4)
 *
 * Implements:
 * 1. Single-Player Survivor Wave Overlay & Inter-Round Store Banner (reminding player HP persists
 *    across waves and buying/equipping new Armor restores 100% MaxHP!)
 * 2. 1v1 Multiplayer Match Inter-Round Lobby (First-to-4 wins, 15s Comeback Gold Shop & 6-Tier Playable Wrecker Picker)
 * 3. Human-Controlled Wrecker Combat HUD:
 *    - Left Vertical Attack Speed/Power Slider (0.0 Fast 1.25x .. 1.0 Heavy 0.75x)
 *    - Top-Center-Left Attack Chain Pips (3-6 pips)
 *    - 4.0s Idle Exhaustion Dizzy Countdown Bar below Wrecker HP
 *    - Damage-Popping Red Fury Skulls on Wrecker body + Tier 1-3 Unparryable Fury Attack Button!
 */

export const TITAN_ARCHETYPE_META = Object.freeze({
  titan_01: {
    shortName: "Shingle-Picker",
    tierLabel: "TIER 1",
    archetype: "VANGUARD • SWORD & SHIELD",
    crestSvg: `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M10 2 L16 5 V10 C16 14 13.4 16.8 10 18 C6.6 16.8 4 14 4 10 V5 Z"/><line x1="10" y1="6" x2="10" y2="14"/><line x1="7" y1="9.5" x2="13" y2="9.5"/></svg>`,
  },
  titan_09: {
    shortName: "Figurehead-Bearer",
    tierLabel: "TIER 2",
    archetype: "MINOTAUR • GREATHELM",
    crestSvg: `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 5 C2 10 5 11 7 11 L7 16 L13 16 L13 11 C15 11 18 10 18 5"/><line x1="8.5" y1="12.5" x2="11.5" y2="12.5"/></svg>`,
  },
  titan_11: {
    shortName: "Flare Brute",
    tierLabel: "TIER 3",
    archetype: "PALADIN • SOLAR FLAME",
    crestSvg: `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M10 2 C13 6 15 8.5 15 12 A5 5 0 0 1 5 12 C5 9 7 6.5 10 2 Z"/><circle cx="10" cy="12.5" r="1.8"/></svg>`,
  },
  titan_14: {
    shortName: "Brute",
    tierLabel: "TIER 4",
    archetype: "COLOSSUS • HEAVY CLEAVER",
    crestSvg: `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 3 L15 6 L13 13 L6 11 Z"/><line x1="6" y1="3" x2="6" y2="18"/></svg>`,
  },
  titan_17: {
    shortName: "Brannoch Tole, the Shingle Reeve",
    tierLabel: "TIER 5",
    archetype: "LAMP COURT • CHAIN-LOCKER",
    crestSvg: `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 16 L6 4 L10 9 L14 4 L15 16 Z"/><line x1="7.5" y1="12" x2="12.5" y2="12"/></svg>`,
  },
  titan_26: {
    shortName: "Lamp-Engine",
    tierLabel: "TIER 6",
    archetype: "CONSTRUCT • JUGGERNAUT",
    crestSvg: `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><polygon points="10,2 17,6 17,14 10,18 3,14 3,6"/><circle cx="10" cy="10" r="2.6"/></svg>`,
  },
});

const DEFAULT_CREST_SVG = `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><line x1="4" y1="16" x2="16" y2="4"/><line x1="16" y1="16" x2="4" y2="4"/></svg>`;

export const FURY_TIER_LABELS = Object.freeze({
  0: "FURY",
  1: "T1 BASH",
  2: "T2 FLURRY",
  3: "T3 SLAM",
});

export class ArenaPvPHUD {
  constructor({ onAction = () => {}, audio = null } = {}) {
    this.onAction = onAction;
    this.audio = audio;
    this.el = null;
    this._lastFuryTriggerMs = 0;
    this._lastSkullTapMs = 0;

    this.state = {
      subMode: "TITAN_COMBAT", // 'SURVIVOR_BANNER' | 'MP_LOBBY' | 'TITAN_COMBAT'
      waveNumber: 1,
      goldMultiplier: null,
      knightWins: 0,
      titanWins: 0,
      playerRole: "TITAN", // 'TITAN' | 'KNIGHT'
      lobbyCountdownSec: 15,
      arenaGold: 500,
      playableTitans: [
        { id: "titan_01", name: "Shingle-Picker (Tier 1)", cost: 0 },
        { id: "titan_09", name: "Figurehead-Bearer (Tier 2)", cost: 300 },
        { id: "titan_11", name: "Flare Brute (Tier 3)", cost: 700 },
        { id: "titan_14", name: "Brute (Tier 4)", cost: 1200 },
        { id: "titan_17", name: "The Shingle Reeve (Tier 5)", cost: 1800 },
        { id: "titan_26", name: "Lamp-Engine (Tier 6)", cost: 2600 },
      ],
      selectedTitanId: "titan_01",
      knightHP: 1200,
      knightMaxHP: 1200,
      titanHP: 2400,
      titanMaxHP: 2400,
      speedPowerSlider: 0.50, // 0.0 Fast .. 1.0 Heavy
      chainPipsRemaining: 4,
      chainPipsMax: 5,
      idleTimerRemainingSec: 4.0,
      idleTimerMaxSec: 4.0,
      furyTier: 0, // 0..3
      furyChargePct: 0, // 0..100
      activeFurySkulls: [], // [{ id, screenX, screenY }]
    };
  }

  mount(parent) {
    this.el = parent.ownerDocument.createElement("section");
    this.el.className = "ib-screen ib-arena-screen is-hidden";
    this.el.dataset.screen = "ARENA_PVP";
    parent.appendChild(this.el);
    this._render();
    return this;
  }

  show(patch = {}) {
    Object.assign(this.state, patch);
    if (!this.el) return;
    this.el.classList.remove("is-hidden");
    this._render();
  }

  hide() {
    if (this.el) this.el.classList.add("is-hidden");
  }

  update(patch = {}) {
    Object.assign(this.state, patch);
    if (this.el && !this.el.classList.contains("is-hidden")) {
      this._render();
    }
  }

  _render() {
    if (!this.el) return;
    const doc = this.el.ownerDocument;
    this.el.innerHTML = "";

    if (this.state.subMode === "SURVIVOR_BANNER") {
      this._renderSurvivorBetweenWave(doc);
      return;
    }
    if (this.state.subMode === "MP_LOBBY") {
      this._renderMultiplayerLobby(doc);
      return;
    }
    this._renderHumanTitanHUD(doc);
  }

  _renderSurvivorBetweenWave(doc) {
    const s = this.state;
    const wave = Math.max(1, Number(s.waveNumber) || 1);
    const goldMult = s.goldMultiplier != null ? Number(s.goldMultiplier) : 1.0 + wave * 0.15;
    const hpPct = Math.max(0, Math.min(100, (s.knightHP / Math.max(1, s.knightMaxHP)) * 100));
    const milestoneText = wave >= 10 ? "SURVIVOR CHAMPION UNLOCKED!" : `${10 - wave} WAVES TO SURVIVOR CREST`;

    const wrap = doc.createElement("div");
    wrap.className = "ib-modal-backdrop";
    wrap.innerHTML = `
      <div class="ib-panel ib-panel-gold ib-modal-card" style="max-width:560px;text-align:center;">
        <div style="font-family:var(--ib-font-display);font-weight:900;font-size:0.66rem;letter-spacing:0.16em;color:#9edcff;margin-bottom:2px;">
          ARENA ENDURANCE GAUNTLET • ${milestoneText}
        </div>
        <div style="font-family:var(--ib-font-display);font-weight:900;font-size:1.32rem;letter-spacing:0.06em;color:var(--ib-gold-bright);">
          SURVIVOR ARENA — WAVE ${wave} CLEARED!
        </div>
        <div class="ib-survivor-streak-strip">
          <div class="ib-survivor-stat-box">
            <span class="ib-survivor-stat-kicker">WAVE STREAK</span>
            <span class="ib-survivor-stat-val">🔥 ${wave} IN A ROW</span>
          </div>
          <div class="ib-survivor-stat-box">
            <span class="ib-survivor-stat-kicker">GOLD MULTIPLIER</span>
            <span class="ib-survivor-stat-val">🪙 ${goldMult.toFixed(2)}x BOUNTY</span>
          </div>
          <div class="ib-survivor-stat-box">
            <span class="ib-survivor-stat-kicker">CARRYOVER HP</span>
            <span class="ib-survivor-stat-val" style="color:${hpPct <= 35 ? "#ff7c84" : "#9effc4"};">${Math.ceil(s.knightHP)} / ${Math.ceil(s.knightMaxHP)}</span>
          </div>
        </div>
        <div class="ib-victory-xp-track" style="height:8px;margin-bottom:8px;">
          <div class="ib-victory-xp-fill" style="width:${hpPct.toFixed(1)}%;"></div>
        </div>
        <div style="font-size:0.75rem;color:var(--ib-text-silver);margin:0 0 12px;line-height:1.35;">
          Endurance Rule: Health (${Math.ceil(s.knightHP)} / ${Math.ceil(s.knightMaxHP)} HP) does NOT regenerate between waves,
          except on Level-Up or when purchasing &amp; equipping a new suit of Armor!
        </div>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
          <button class="ib-btn ib-btn-gold" data-surv-store>OPEN STORE / EQUIP</button>
          <button class="ib-btn ib-btn-cyan" data-surv-next>START WAVE ${wave + 1} &gt;</button>
        </div>
      </div>
    `;
    wrap.querySelector("[data-surv-store]")?.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_modal_open");
      this.onAction("SURVIVOR_OPEN_STORE", {});
    });
    wrap.querySelector("[data-surv-next]")?.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_engage_duel");
      this.hide();
      this.onAction("SURVIVOR_NEXT_WAVE", { nextWave: wave + 1 });
    });
    this.el.appendChild(wrap);
  }

  _renderMultiplayerLobby(doc) {
    const s = this.state;
    const wrap = doc.createElement("div");
    wrap.className = "ib-modal-backdrop";

    const titanCards = (s.playableTitans || [])
      .map((t, idx) => {
        const sel = t.id === s.selectedTitanId;
        const meta = TITAN_ARCHETYPE_META[t.id] || null;
        const cleanName = String(t.name || t.id).replace(/\s*\(Tier\s*\d+\)\s*/i, "").trim();
        const tierMatch = String(t.name || "").match(/Tier\s*(\d+)/i);
        const tierLabel = meta?.tierLabel || (tierMatch ? `TIER ${tierMatch[1]}` : `TIER ${idx + 1}`);
        const archetype = meta?.archetype || t.archetype || "ARENA CHAMPION";
        const crestSvg = meta?.crestSvg || DEFAULT_CREST_SVG;
        const isFree = Number(t.cost || 0) <= 0;
        const costText = isFree ? (idx === 0 ? "FREE" : "UNLOCKED") : `฿${Number(t.cost).toLocaleString()}`;
        return `
          <button type="button" class="ib-pvp-titan-card${sel ? " is-selected" : ""}" data-pick-titan="${escapeHtml(t.id)}">
            <div class="ib-pvp-card-top">
              <span class="ib-pvp-crest-wrap">
                <span class="ib-pvp-crest-orb" aria-hidden="true">${crestSvg}</span>
                <span class="ib-pvp-tier-tag">${escapeHtml(tierLabel)}</span>
              </span>
              <span class="ib-pvp-cost-pill${isFree ? " is-free" : ""}">${costText}</span>
            </div>
            <div class="ib-pvp-card-name">${escapeHtml(cleanName)}</div>
            <div class="ib-pvp-card-archetype">${escapeHtml(archetype)}</div>
          </button>
        `;
      })
      .join("");

    wrap.innerHTML = `
      <div class="ib-panel ib-panel-gold ib-modal-card" style="max-width:660px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
          <strong style="font-family:var(--ib-font-display);font-size:1.08rem;letter-spacing:0.06em;color:var(--ib-gold-bright);">
            ARENA 1v1 • FIRST TO 4 WINS
          </strong>
          <span style="font-family:var(--ib-font-display);color:var(--ib-shield-soft);font-weight:900;font-size:0.82rem;">
            KNIGHT ${s.knightWins} — ${s.titanWins} TITAN • ${s.lobbyCountdownSec}s
          </span>
        </div>
        <div class="ib-pvp-lobby-meta">
          <span>ACTIVE ROLE: <strong style="color:#fff;letter-spacing:0.05em;">PLAY AS ${escapeHtml(s.playerRole)}</strong></span>
          <span style="font-family:var(--ib-font-display);font-weight:900;color:var(--ib-gold-bright);">COMEBACK GOLD: ฿ ${Number(s.arenaGold).toLocaleString()}</span>
        </div>
        <div class="ib-pvp-titan-grid">
          ${titanCards}
        </div>
        <div style="display:flex;gap:10px;justify-content:space-between;align-items:center;flex-wrap:wrap;">
          <button class="ib-btn" style="padding:7px 13px;font-size:0.74rem;" data-toggle-role>SWITCH ROLE (KNIGHT / TITAN)</button>
          <button class="ib-btn ib-btn-cyan" style="padding:7px 18px;font-size:0.78rem;" data-start-round>FIGHT ROUND &gt;</button>
        </div>
      </div>
    `;

    wrap.querySelectorAll("[data-pick-titan]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tid = btn.getAttribute("data-pick-titan");
        this.audio?.playSFX?.("ui_card_select");
        this.selectedTitanId = tid;
        this.state.selectedTitanId = tid;
        this.onAction("ARENA_SELECT_TITAN", { titanId: tid });
        this._render();
      });
    });
    wrap.querySelector("[data-toggle-role]")?.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_tab_switch");
      this.state.playerRole = this.state.playerRole === "TITAN" ? "KNIGHT" : "TITAN";
      this.onAction("ARENA_SWITCH_ROLE", { role: this.state.playerRole });
      this._render();
    });
    wrap.querySelector("[data-start-round]")?.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_engage_duel");
      this.onAction("ARENA_START_ROUND", { role: this.state.playerRole, titanId: this.state.selectedTitanId });
    });

    this.el.appendChild(wrap);
  }

  _renderHumanTitanHUD(doc) {
    const s = this.state;

    // Top Bridge: Knight HP (Blue Left) vs Human-Controlled Wrecker HP (Red Right) + Score
    const topBridge = doc.createElement("div");
    topBridge.className = "ib-combat-top-bridge";
    const kPct = Math.max(0, Math.min(100, (s.knightHP / Math.max(1, s.knightMaxHP)) * 100));
    const tPct = Math.max(0, Math.min(100, (s.titanHP / Math.max(1, s.titanMaxHP)) * 100));
    topBridge.innerHTML = `
      <div class="ib-hp-wing-left">
        <div class="ib-hp-num-left">${Math.ceil(s.knightHP)}</div>
        <div class="ib-hp-track">
          <div class="ib-hp-fill-player" style="width:${kPct.toFixed(1)}%;"></div>
        </div>
      </div>
      <div class="ib-top-sword-notch" style="width:68px;font-family:var(--ib-font-display);font-weight:900;font-size:0.84rem;color:#fff;">
        <span>${s.knightWins} - ${s.titanWins}</span>
      </div>
      <div class="ib-hp-wing-right">
        <div class="ib-hp-num-right">${Math.ceil(s.titanHP)}</div>
        <div class="ib-hp-track">
          <div class="ib-hp-fill-titan" style="width:${tPct.toFixed(1)}%;"></div>
        </div>
      </div>
    `;

    // High-Contrast 4.0s Idle Exhaustion Dizzy Countdown Bar below Wrecker HP (#64 item 6e!)
    const idleWrap = doc.createElement("div");
    idleWrap.setAttribute("data-v2-styled", "1");
    const urgent = s.idleTimerRemainingSec <= 1.25;
    idleWrap.style.cssText = `position:absolute;top:calc(var(--safe-top) + 28px);right:var(--safe-right);width:248px;padding:6px 10px;border-radius:6px;background:rgba(6,10,18,0.94);border:2px solid ${urgent ? "#ff4848" : "#ffd24c"};box-shadow:0 4px 16px rgba(0,0,0,0.92);z-index:26;`;
    const idlePct = Math.max(0, Math.min(100, (s.idleTimerRemainingSec / Math.max(0.1, s.idleTimerMaxSec)) * 100));
    idleWrap.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;font-family:var(--ib-font-display);font-weight:900;font-size:0.74rem;color:${urgent ? "#ff6868" : "#ffe694"};text-shadow:0 1px 3px #000;margin-bottom:4px;">
        <span>ATTACK TIMER</span>
        <span style="color:#ffffff;font-size:0.82rem;">${s.idleTimerRemainingSec.toFixed(1)}s ${urgent ? "• DIZZY!" : ""}</span>
      </div>
      <div style="height:10px;background:#1a070a;border:1.5px solid #ff7a5c;border-radius:4px;overflow:hidden;">
        <div style="height:100%;width:${idlePct.toFixed(1)}%;background:linear-gradient(90deg, #ff3b2f 0%, #ffb326 100%);"></div>
      </div>
    `;

    // Attack Chain Pips (Top-Center)
    const pipsRow = doc.createElement("div");
    pipsRow.className = "ib-chain-pips";
    for (let i = 0; i < (s.chainPipsMax || 5); i++) {
      const pip = doc.createElement("div");
      pip.className = `ib-chain-pip${i < s.chainPipsRemaining ? " is-filled" : ""}`;
      pipsRow.appendChild(pip);
    }

    // Left Edge Vertical Speed / Power Slider (Top = Heavy 1.0, Bottom = Fast 0.0)
    const rail = doc.createElement("div");
    rail.className = "ib-titan-speed-rail";
    rail.innerHTML = `
      <span style="font-size:0.6rem;font-weight:800;color:var(--ib-gold-bright);">HEAVY</span>
      <input type="range" min="0" max="1" step="0.05" value="${s.speedPowerSlider}"
             data-titan-slider style="writing-mode:vertical-lr;direction:rtl;height:130px;" />
      <span style="font-size:0.6rem;font-weight:800;color:var(--ib-shield-soft);">FAST</span>
    `;
    rail.querySelector("[data-titan-slider]")?.addEventListener("input", (e) => {
      const val = Number(e.target.value);
      s.speedPowerSlider = val;
      const now = Date.now();
      if (now - (this._lastSliderTickMs || 0) >= 75) {
        this._lastSliderTickMs = now;
        this.audio?.playSFX?.("ui_card_select", { volume: 0.45 });
      }
      this.onAction("TITAN_SET_SPEED_POWER", { value: val });
    });

    // Fury Attack Skull Button (`[data-titan-special]` Tier 1-3 Unparryable Special) beside Left Slider
    const tierClamped = Math.max(0, Math.min(3, Number(s.furyTier) || 0));
    const skullSvg = `<svg viewBox="0 0 28 28" width="22" height="22" fill="none" stroke="#ffd6d6" stroke-width="2" stroke-linejoin="round" style="pointer-events:none;"><path d="M14 4 C8.5 4 5 8 5 13 C5 16.5 6.8 18.8 9 20 V23 H19 V20 C21.2 18.8 23 16.5 23 13 C23 8 19.5 4 14 4 Z"/><circle cx="10.5" cy="13" r="1.8" fill="#ffd6d6"/><circle cx="17.5" cy="13" r="1.8" fill="#ffd6d6"/><line x1="12" y1="20" x2="12" y2="23"/><line x1="16" y1="20" x2="16" y2="23"/></svg>`;
    const furyBtn = doc.createElement("button");
    furyBtn.type = "button";
    furyBtn.className = `ib-radial-btn ib-titan-fury-btn${tierClamped >= 1 ? ` is-ready is-tier-${tierClamped}` : ""}`;
    furyBtn.setAttribute("data-titan-special", "1");
    furyBtn.title = tierClamped >= 1 ? `Unleash ${FURY_TIER_LABELS[tierClamped]} (Space)` : "Collect Fury Skulls to Charge";
    furyBtn.innerHTML = `
      <div style="text-align:center;line-height:1.05;display:flex;flex-direction:column;align-items:center;pointer-events:none;">
        ${skullSvg}
        <div style="font-size:0.54rem;font-weight:900;letter-spacing:0.03em;color:#fff0d4;">${tierClamped >= 1 ? FURY_TIER_LABELS[tierClamped] : `T0 (${Math.round(s.furyChargePct || 0)}%)`}</div>
      </div>
    `;
    const fireFurySpecial = (e) => {
      e?.stopPropagation?.();
      const now = Date.now();
      if (now - this._lastFuryTriggerMs < 220) return;
      this._lastFuryTriggerMs = now;
      if (this.state.furyTier >= 1) {
        this.audio?.playSFX?.("super_burst");
        this.onAction("TITAN_TRIGGER_FURY_COMBO", { tier: this.state.furyTier });
      }
    };
    furyBtn.addEventListener("pointerdown", fireFurySpecial);
    furyBtn.addEventListener("click", fireFurySpecial);

    // Damage-Popping Fury Skulls when Knight slashes stunned Wrecker
    const skullHost = doc.createElement("div");
    skullHost.style.cssText = "position:absolute;inset:0;pointer-events:none;";
    for (const sk of s.activeFurySkulls || []) {
      const skEl = doc.createElement("div");
      skEl.className = "ib-fury-skull-pop";
      skEl.style.left = `${Math.round((sk.screenX ?? 0.5) * 100)}%`;
      skEl.style.top = `${Math.round((sk.screenY ?? 0.5) * 100)}%`;
      skEl.innerHTML = skullSvg;
      const tapSkull = (e) => {
        e?.stopPropagation?.();
        const now = Date.now();
        if (now - this._lastSkullTapMs < 120) return;
        this._lastSkullTapMs = now;
        this.audio?.playSFX?.("ui_stat_upgrade");
        this.onAction("TITAN_TAP_FURY_SKULL", { skullId: sk.id });
      };
      skEl.addEventListener("pointerdown", tapSkull);
      skEl.addEventListener("click", tapSkull);
      skullHost.appendChild(skEl);
    }

    this.el.append(topBridge, idleWrap, pipsRow, rail, furyBtn, skullHost);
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
