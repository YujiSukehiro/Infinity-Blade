/**
 * Infinity Blade (2010, Update 1.3 "The Arena") — Screen 09: Survivor & 1v1 Titan Multiplayer HUD
 * Canonical Spec: 01_combat_and_controls.md (Sec 8), 04_enemies_and_bosses.md (Sec 7), 05 (Sec 3.4)
 *
 * Implements:
 * 1. Single-Player Survivor Wave Overlay & Inter-Round Store Banner (reminding player HP persists
 *    across waves and buying/equipping new Armor restores 100% MaxHP!)
 * 2. 1v1 Multiplayer Match Inter-Round Lobby (First-to-4 wins, 15s Comeback Gold Shop & 6-Tier Playable Titan Picker)
 * 3. Human-Controlled Titan Combat HUD:
 *    - Left Vertical Attack Speed/Power Slider (0.0 Fast 1.25x .. 1.0 Heavy 0.75x)
 *    - Top-Center-Left Attack Chain Pips (3-6 pips)
 *    - 4.0s Idle Exhaustion Dizzy Countdown Bar below Titan HP
 *    - Damage-Popping Red Fury Skulls on Titan body + Tier 1-3 Unparryable Fury Attack Button!
 */

export class ArenaPvPHUD {
  constructor({ onAction = () => {}, audio = null } = {}) {
    this.onAction = onAction;
    this.audio = audio;
    this.el = null;

    this.state = {
      subMode: "TITAN_COMBAT", // 'SURVIVOR_BANNER' | 'MP_LOBBY' | 'TITAN_COMBAT'
      waveNumber: 1,
      knightWins: 0,
      titanWins: 0,
      playerRole: "TITAN", // 'TITAN' | 'KNIGHT'
      lobbyCountdownSec: 15,
      arenaGold: 500,
      playableTitans: [
        { id: "titan_01", name: "Hedge Knight (Tier 1)", cost: 0 },
        { id: "titan_09", name: "Horned Guardian (Tier 2)", cost: 300 },
        { id: "titan_19", name: "Wood Jester (Tier 3)", cost: 700 },
        { id: "titan_22", name: "Feral Troll (Tier 4)", cost: 1200 },
        { id: "titan_26", name: "Iron Golem (Tier 5)", cost: 1800 },
        { id: "titan_17", name: "The Dark Knight (Tier 6)", cost: 2600 },
      ],
      selectedTitanId: "titan_09",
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
    const wrap = doc.createElement("div");
    wrap.className = "ib-modal-backdrop";
    wrap.innerHTML = `
      <div class="ib-panel ib-panel-gold ib-modal-card" style="max-width:500px;text-align:center;">
        <div style="font-family:var(--ib-font-display);font-size:1.45rem;color:var(--ib-gold-bright);">
          SURVIVOR ARENA — WAVE ${s.waveNumber} CLEARED!
        </div>
        <div style="font-size:0.82rem;color:var(--ib-text-silver);margin:10px 0 16px;">
          Endurance Rule: Health (${Math.ceil(s.knightHP)} / ${Math.ceil(s.knightMaxHP)} HP) does NOT regenerate between waves,
          except when purchasing &amp; equipping a new suit of Armor! Shield &amp; Super carry forward.
        </div>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
          <button class="ib-btn ib-btn-gold" data-surv-store>OPEN STORE / EQUIP</button>
          <button class="ib-btn ib-btn-cyan" data-surv-next>START WAVE ${s.waveNumber + 1} &gt;</button>
        </div>
      </div>
    `;
    wrap.querySelector("[data-surv-store]")?.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_tap");
      this.onAction("SURVIVOR_OPEN_STORE", {});
    });
    wrap.querySelector("[data-surv-next]")?.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_equip");
      this.hide();
      this.onAction("SURVIVOR_NEXT_WAVE", { nextWave: s.waveNumber + 1 });
    });
    this.el.appendChild(wrap);
  }

  _renderMultiplayerLobby(doc) {
    const s = this.state;
    const wrap = doc.createElement("div");
    wrap.className = "ib-modal-backdrop";

    const titanCards = (s.playableTitans || [])
      .map((t) => {
        const sel = t.id === s.selectedTitanId;
        return `
          <button class="ib-btn ${sel ? "ib-btn-gold" : ""}" data-pick-titan="${t.id}" style="font-size:0.74rem;padding:7px 10px;">
            ${escapeHtml(t.name)} (${t.cost === 0 ? "FREE" : `฿${t.cost}`})
          </button>
        `;
      })
      .join("");

    wrap.innerHTML = `
      <div class="ib-panel ib-panel-gold ib-modal-card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <strong style="font-family:var(--ib-font-display);font-size:1.15rem;color:var(--ib-gold-bright);">
            ARENA 1v1 (FIRST TO 4 WINS)
          </strong>
          <span style="color:var(--ib-shield-soft);font-weight:800;">
            KNIGHT ${s.knightWins} — ${s.titanWins} TITAN • ${s.lobbyCountdownSec}s
          </span>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;font-size:0.82rem;">
          <span>ROLE: <strong style="color:#fff;">PLAY AS ${s.playerRole}</strong></span>
          <span style="color:var(--ib-gold-bright);">ARENA GOLD: ฿ ${Number(s.arenaGold).toLocaleString()}</span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:14px;">
          ${titanCards}
        </div>
        <div style="display:flex;gap:10px;justify-content:space-between;flex-wrap:wrap;">
          <button class="ib-btn" data-toggle-role>SWITCH ROLE (KNIGHT / TITAN)</button>
          <button class="ib-btn ib-btn-cyan" data-start-round>FIGHT ROUND &gt;</button>
        </div>
      </div>
    `;

    wrap.querySelectorAll("[data-pick-titan]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tid = btn.getAttribute("data-pick-titan");
        this.audio?.playSFX?.("ui_tap");
        this.selectedTitanId = tid;
        this.state.selectedTitanId = tid;
        this.onAction("ARENA_SELECT_TITAN", { titanId: tid });
        this._render();
      });
    });
    wrap.querySelector("[data-toggle-role]")?.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_tap");
      this.state.playerRole = this.state.playerRole === "TITAN" ? "KNIGHT" : "TITAN";
      this.onAction("ARENA_SWITCH_ROLE", { role: this.state.playerRole });
      this._render();
    });
    wrap.querySelector("[data-start-round]")?.addEventListener("click", () => {
      this.audio?.playSFX?.("ui_equip");
      this.onAction("ARENA_START_ROUND", { role: this.state.playerRole, titanId: this.state.selectedTitanId });
    });

    this.el.appendChild(wrap);
  }

  _renderHumanTitanHUD(doc) {
    const s = this.state;

    // Top Bridge: Knight HP (Blue Left) vs Human-Controlled Titan HP (Red Right) + Score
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

    // High-Contrast 4.0s Idle Exhaustion Dizzy Countdown Bar below Titan HP (#64 item 6e!)
    const idleWrap = doc.createElement("div");
    idleWrap.style.cssText = "position:absolute;top:calc(var(--safe-top) + 28px);right:var(--safe-right);width:248px;padding:6px 10px;border-radius:6px;background:rgba(6,10,18,0.94);border:2px solid #ffd24c;box-shadow:0 4px 16px rgba(0,0,0,0.92);z-index:26;";
    const idlePct = Math.max(0, Math.min(100, (s.idleTimerRemainingSec / Math.max(0.1, s.idleTimerMaxSec)) * 100));
    const urgent = s.idleTimerRemainingSec <= 1.25;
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
      this.onAction("TITAN_SET_SPEED_POWER", { value: val });
    });

    // Fury Attack Skull Button (Tier 1-3 Unparryable Combo) beside Left Slider
    const skullSvg = `<svg viewBox="0 0 28 28" width="22" height="22" fill="none" stroke="#ffd6d6" stroke-width="2" stroke-linejoin="round" style="pointer-events:none;"><path d="M14 4 C8.5 4 5 8 5 13 C5 16.5 6.8 18.8 9 20 V23 H19 V20 C21.2 18.8 23 16.5 23 13 C23 8 19.5 4 14 4 Z"/><circle cx="10.5" cy="13" r="1.8" fill="#ffd6d6"/><circle cx="17.5" cy="13" r="1.8" fill="#ffd6d6"/><line x1="12" y1="20" x2="12" y2="23"/><line x1="16" y1="20" x2="16" y2="23"/></svg>`;
    const furyBtn = doc.createElement("button");
    furyBtn.className = "ib-radial-btn";
    furyBtn.style.cssText = "left:calc(var(--safe-left) + 60px);top:50%;transform:translateY(-50%);border-color:#ff5c5c;background:radial-gradient(circle,#7a1820 0%,#26070b 100%);";
    if (s.furyTier >= 1) furyBtn.classList.add("is-ready");
    furyBtn.innerHTML = `
      <div style="text-align:center;line-height:1.0;display:flex;flex-direction:column;align-items:center;pointer-events:none;">
        ${skullSvg}
        <div style="font-size:0.60rem;font-weight:900;color:#ffb8b8;">T${s.furyTier}</div>
      </div>
    `;
    furyBtn.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      if (s.furyTier >= 1) {
        this.audio?.playSFX?.("super_burst");
        this.onAction("TITAN_TRIGGER_FURY_COMBO", { tier: s.furyTier });
      }
    });

    // Damage-Popping Fury Skulls when Knight slashes stunned Titan
    const skullHost = doc.createElement("div");
    skullHost.style.cssText = "position:absolute;inset:0;pointer-events:none;";
    for (const sk of s.activeFurySkulls || []) {
      const skEl = doc.createElement("div");
      skEl.className = "ib-fury-skull-pop";
      skEl.style.left = `${Math.round((sk.screenX ?? 0.5) * 100)}%`;
      skEl.style.top = `${Math.round((sk.screenY ?? 0.5) * 100)}%`;
      skEl.innerHTML = skullSvg;
      skEl.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        this.audio?.playSFX?.("ui_equip");
        this.onAction("TITAN_TAP_FURY_SKULL", { skullId: sk.id });
      });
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
