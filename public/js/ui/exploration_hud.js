/**
 * Infinity Blade (2010, v1.0-v1.4) — Screen 03: V2 1:1 Footage-Matched Exploration HUD
 * Matched to live 2010 UE3 footage (step_356_shot_1 & step_356_shot_2):
 * - Top-center silver trapezoidal crossed-swords notch (opens Inventory / Character Hub)
 * - Compact top-right `$Gold` & `LVL` pill (+ unspent Skill Points alert badge)
 * - Bottom-right glossy 3D royal-blue spherical `!` button (`TAP TO TOGGLE INFO` — highlights loot & Titan stats)
 * - Projected 3D->2D Blue Path/Fork circles, Free Chests / Gold Bags / Potions / Obelisk, & Engage Reticle
 */

import { CASTLE_NODES } from "../data/castle_graph.js";

export const EXPLORATION_ROUTE_THEMES = Object.freeze({
  BOSS: Object.freeze({ category: "BOSS", icon: "⚔️", kicker: "BOSS", cls: "is-route-boss" }),
  OBELISK: Object.freeze({ category: "OBELISK", icon: "⛩️", kicker: "OBELISK", cls: "is-route-obelisk" }),
  ELEVATOR: Object.freeze({ category: "ELEVATOR", icon: "🛗", kicker: "ELEVATOR", cls: "is-route-elevator" }),
  PATH: Object.freeze({ category: "PATH", icon: "◈", kicker: "ROUTE", cls: "is-route-path" }),
});

const BOSS_DESTINATION_NODES = new Set(["NODE_00", "NODE_11", "NODE_15", "NODE_16", "NODE_17", "NODE_18"]);

export function resolveExplorationRouteMeta(pathItem = {}) {
  const targetId = String(pathItem.targetNodeId || pathItem.id || "").toUpperCase();
  const explicitCat = String(pathItem.category || pathItem.iconCategory || "").toUpperCase();
  let catKey = "PATH";
  if (explicitCat && EXPLORATION_ROUTE_THEMES[explicitCat]) {
    catKey = explicitCat;
  } else if (BOSS_DESTINATION_NODES.has(targetId)) {
    catKey = "BOSS";
  } else if (targetId === "NODE_14A") {
    catKey = "OBELISK";
  } else if (targetId === "NODE_09") {
    catKey = "ELEVATOR";
  }
  const theme = EXPLORATION_ROUTE_THEMES[catKey];
  const nodeDef = CASTLE_NODES?.[targetId] || null;
  const destinationTitle = pathItem.destinationTitle || pathItem.roomTitle || nodeDef?.name || "";
  const lockHint = pathItem.lockHint || "";
  return {
    ...theme,
    targetId,
    destinationTitle,
    lockHint,
  };
}

export class ExplorationHUD {
  constructor({ onAction = () => {}, audio = null } = {}) {
    this.onAction = onAction;
    this.audio = audio;
    this.el = null;
    this.inspectOpen = false;
    this._panState = null;

    this.state = {
      nodeId: "NODE_01",
      nodeName: "The River & Cobblestone Bridge",
      gold: 0,
      level: 1,
      unspentStatPoints: 0,
      potions: 1,
      skeletonKeys: 0,
      ownsInfinityBlade: false,
      pathTargets: [],
      lootTargets: [],
      titanPreview: null,
    };
  }

  mount(parent) {
    this.el = parent.ownerDocument.createElement("section");
    this.el.className = "ib-screen ib-exploration-screen is-hidden";
    this.el.dataset.screen = "EXPLORATION";
    parent.appendChild(this.el);
    this._render();
    return this;
  }

  show() {
    if (!this.el) return;
    this.el.classList.remove("is-hidden");
    this._render();
  }

  hide() {
    this.inspectOpen = false;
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

    // 1. Free-Look Camera Pan Layer
    const panLayer = doc.createElement("div");
    panLayer.className = "ib-interactive";
    panLayer.style.cssText = "position:absolute;inset:0;z-index:1;";
    this._bindCameraPan(panLayer);
    this.el.appendChild(panLayer);

    // 2. Top-Center Silver Trapezoidal Crossed-Swords Notch (step_356_shot_1/2!)
    const topCenter = doc.createElement("div");
    topCenter.className = "ib-exp-top-center";
    const notchBtn = doc.createElement("button");
    notchBtn.className = "ib-top-sword-notch";
    notchBtn.title = "Open Inventory & Character";
    notchBtn.innerHTML = `<svg viewBox="0 0 28 24" width="22" height="19" fill="none" stroke="#f2f8ff" stroke-width="2.2" stroke-linecap="round"><line x1="6" y1="19" x2="22" y2="4"/><line x1="7" y1="14" x2="11" y2="18"/><line x1="22" y1="19" x2="6" y2="4"/><line x1="21" y1="14" x2="17" y2="18"/></svg>`;
    notchBtn.addEventListener("click", () => {
      this.audio?.unlockAudio?.();
      this.audio?.playSFX?.("ui_tap");
      this.onAction("OPEN_CHARACTER_HUB", {});
    });
    topCenter.appendChild(notchBtn);
    this.el.appendChild(topCenter);

    // 3. Compact Top-Right `$Gold • LVL` Hub Pill
    const hubBtn = doc.createElement("button");
    hubBtn.className = "ib-exp-helmet-hub";
    hubBtn.style.zIndex = "5";
    const spHtml = this.state.unspentStatPoints > 0
      ? `<span class="ib-exp-sp-badge">+${this.state.unspentStatPoints} SP</span>`
      : "";
    hubBtn.innerHTML = `
      <span style="font-family:var(--ib-font-display);font-weight:900;font-size:0.86rem;color:#fff;">
        <span style="color:#eac15a;">$</span>${Number(this.state.gold).toLocaleString()} <span style="color:var(--ib-text-silver);font-size:0.74rem;">• LVL ${this.state.level}</span>
      </span>
      ${spHtml}
    `;
    hubBtn.addEventListener("click", () => {
      this.audio?.unlockAudio?.();
      this.audio?.playSFX?.("ui_tap");
      this.onAction("OPEN_CHARACTER_HUB", {});
    });
    this.el.appendChild(hubBtn);

    // Cycle 31 iPhone Landscape Hotspot De-Overlapper:
    // Prevents projected 3D loot badges (`WOODEN CHEST`, `GOLD (+70G)`, `HEALTH VIAL`) from stacking on top of
    // each other or colliding with the center Titan Engage Reticle on compact 932x430 / 667x375 iPhone screens!
    const placedHotspotBoxes = [];
    const resolveNonOverlappingPct = (rawX, rawY, halfW, halfH) => {
      let x = clampSafeX(rawX);
      let y = clampSafeY(rawY);
      for (let pass = 0; pass < 6; pass += 1) {
        let moved = false;
        for (const b of placedHotspotBoxes) {
          const minDx = halfW + b.halfW;
          const minDy = halfH + b.halfH;
          const dx = x - b.x;
          const dy = y - b.y;
          if (Math.abs(dx) < minDx && Math.abs(dy) < minDy) {
            const overlapX = minDx - Math.abs(dx);
            const overlapY = minDy - Math.abs(dy);
            if (overlapY <= overlapX * 0.72) {
              const dirY = dy >= 0 ? 1 : -1;
              y = Math.max(20, Math.min(83, y + dirY * (overlapY + 1.5)));
            } else {
              const dirX = dx === 0 ? (placedHotspotBoxes.length % 2 === 0 ? -1 : 1) : (dx > 0 ? 1 : -1);
              x = Math.max(16, Math.min(84, x + dirX * (overlapX + 2.0)));
              if (Math.abs(x - b.x) < minDx) {
                y = Math.max(20, Math.min(83, y + (y >= 52 ? -1 : 1) * (overlapY + 2.0)));
              }
            }
            moved = true;
          }
        }
        if (!moved) break;
      }
      placedHotspotBoxes.push({ x, y, halfW, halfH });
      return { x: +x.toFixed(2), y: +y.toFixed(2) };
    };

    const preplacedEngage = this.state.titanPreview
      ? (() => {
          const tp = this.state.titanPreview;
          const tx = clampSafeX(tp.screenX ?? 0.52);
          const ty = clampSafeY(tp.screenY ?? 0.48);
          placedHotspotBoxes.push({ x: tx, y: ty, halfW: 16.5, halfH: 15.5 });
          return { tx, ty };
        })()
      : null;

    // 4. Diegetic IB1 Diamond Route Medallions (`⚔️ BOSS`, `⛩️ OBELISK`, `🛗 ELEVATOR`, `◈ ROUTE`)
    // Keeps `.ib-world-node`, `.ib-blue-path-ring`, `[data-nav-target]`, and `[data-hotspot-kind="path"]`
    // 100% compatible with `HumanPlaytestBot`, clamped strictly inside the safe `15%..85%` viewport zone!
    for (const path of this.state.pathTargets || []) {
      const routeMeta = resolveExplorationRouteMeta(path);
      const targetId = path.targetNodeId || path.id || "";
      const { x: px, y: py } = resolveNonOverlappingPct(path.screenX ?? 0.5, path.screenY ?? 0.52, 13.5, 11.0);

      const node = doc.createElement("div");
      node.className = `ib-world-node ${routeMeta.cls}`;
      node.setAttribute("data-nav-target", targetId);
      node.setAttribute("data-route-category", routeMeta.category);
      node.setAttribute("data-hotspot-kind", "path");
      node.style.left = `${px}%`;
      node.style.top = `${py}%`;
      node.style.zIndex = "4";

      const displayLabel = path.label || routeMeta.destinationTitle || "ADVANCE";
      const lockHintHtml = routeMeta.lockHint
        ? `<div class="ib-route-lock-hint">${escapeHtml(routeMeta.lockHint)}</div>`
        : "";

      node.innerHTML = `
        <div class="ib-blue-path-ring ib-diamond-medallion ${routeMeta.cls}">
          <span class="ib-diamond-medallion-inner" aria-hidden="true">${routeMeta.icon}</span>
        </div>
        <div class="ib-path-plate ib-route-plate ${routeMeta.cls}">
          <div class="ib-route-kicker">${routeMeta.icon} ${escapeHtml(routeMeta.kicker)}</div>
          <div class="ib-route-title">${escapeHtml(displayLabel)}</div>
          ${lockHintHtml}
        </div>
      `;
      node.addEventListener("click", () => {
        this.audio?.unlockAudio?.();
        this.audio?.playSFX?.("ui_tap", { pan: ((path.screenX ?? 0.5) - 0.5) * 1.4 });
        this.onAction("SELECT_PATH_NODE", { targetNodeId: targetId, category: routeMeta.category });
      });
      this.el.appendChild(node);
    }

    // 5. World Pickups: Gold Bags, Potion Vials, Wooden/Ornate Chests (`🗝️` Key Badge) & NODE_14A Obelisk
    for (const loot of this.state.lootTargets || []) {
      const { x: lx, y: ly } = resolveNonOverlappingPct(loot.screenX ?? 0.3, loot.screenY ?? 0.72, 15.0, 8.0);
      const itemEl = doc.createElement("div");
      itemEl.className = "ib-world-node";
      itemEl.setAttribute("data-hotspot-kind", String(loot.kind || "loot"));
      itemEl.setAttribute("data-loot-id", String(loot.id || ""));
      itemEl.style.left = `${lx}%`;
      itemEl.style.top = `${ly}%`;
      itemEl.style.zIndex = "4";

      const isOrnateChest =
        loot.kind === "chest" &&
        Boolean(
          loot.chestType === "ornate" ||
            loot.chestType === "guarded_ornate" ||
            loot.requiresKey ||
            /ORNATE|RELIQUARY|LOCKED/i.test(String(loot.label || ""))
        );
      const isKeyLocked = Boolean(
        loot.locked ||
          (loot.requiresKey && Number(this.state.skeletonKeys ?? 0) <= 0)
      );

      const badge = doc.createElement("div");
      badge.className = "ib-loot-target";
      if (loot.kind === "chest") {
        if (isOrnateChest) {
          badge.classList.add("is-ornate-chest");
          if (isKeyLocked) badge.classList.add("is-locked-chest");
          badge.textContent = isKeyLocked
            ? `🗝️ ${loot.label || "LOCKED ORNATE CHEST"}`
            : `🗝️ ${loot.label || "ORNATE CHEST"}`;
        } else {
          badge.textContent = `✦ ${loot.label || "OPEN CHEST"}`;
        }
      } else if (loot.kind === "key") {
        badge.classList.add("is-ornate-chest");
        badge.textContent = `🗝️ ${loot.label || "SKELETON KEY"}`;
      } else if (loot.kind === "potion") {
        badge.style.borderColor = "#ff7a8a";
        badge.style.color = "#ffb8c2";
        badge.textContent = `✦ ${loot.label || "HEALTH VIAL"}`;
      } else if (loot.kind === "obelisk") {
        badge.style.borderColor = "var(--ib-shield-cyan)";
        badge.style.color = "var(--ib-shield-soft)";
        badge.textContent = this.state.ownsInfinityBlade
          ? "⛩️ INSERT THE INFINITY BLADE"
          : "⛩️ ANCIENT OBELISK SLOT";
      } else {
        badge.textContent = `✦ ${loot.label || "GOLD BAG"}`;
      }

      itemEl.appendChild(badge);
      itemEl.addEventListener("click", () => {
        this.audio?.unlockAudio?.();
        const pan = ((loot.screenX ?? 0.5) - 0.5) * 1.5;
        if (loot.kind === "chest" && isKeyLocked) {
          this.audio?.playSFX?.("magic_fizzle", { pan });
          this.onAction("LOCKED_CHEST_PROMPT", {
            lootId: loot.id,
            message: loot.lockMessage || "REQUIRES SKELETON KEY",
          });
          this.onAction("COLLECT_WORLD_LOOT", { lootId: loot.id, kind: loot.kind });
          return;
        }
        const sfxMap = { gold: "loot_gold", chest: "loot_chest", key: "ui_mastered", potion: "loot_potion", obelisk: "ui_equip" };
        this.audio?.playSFX?.(sfxMap[loot.kind] || "loot_gold", { pan });
        this.onAction("COLLECT_WORLD_LOOT", { lootId: loot.id, kind: loot.kind });
      });
      this.el.appendChild(itemEl);
    }

    // 6. Waiting Titan Engage Reticle + Bottom-Right Glossy Blue Spherical `!` Info Button (step_356_shot_2!)
    if (this.state.titanPreview) {
      const tp = this.state.titanPreview;
      const tx = preplacedEngage ? preplacedEngage.tx : clampSafeX(tp.screenX ?? 0.52);
      const ty = preplacedEngage ? preplacedEngage.ty : clampSafeY(tp.screenY ?? 0.48);

      const engageNode = doc.createElement("div");
      engageNode.className = "ib-world-node";
      engageNode.setAttribute("data-hotspot-kind", "engage");
      engageNode.style.left = `${tx}%`;
      engageNode.style.top = `${ty}%`;
      engageNode.style.zIndex = "5";
      engageNode.innerHTML = `
        <div class="ib-engage-reticle" title="Engage Titan">
          <svg viewBox="0 0 40 40" width="38" height="38" fill="none" stroke-linecap="round">
            <circle cx="20" cy="20" r="16" stroke="rgba(255,214,132,0.55)" stroke-width="1.2" stroke-dasharray="5 4" />
            <line x1="10" y1="30" x2="30" y2="10" stroke="#fff6ec" stroke-width="2.8" />
            <line x1="11" y1="23" x2="17" y2="29" stroke="#ffd27d" stroke-width="2.4" />
            <line x1="30" y1="30" x2="10" y2="10" stroke="#fff6ec" stroke-width="2.8" />
            <line x1="29" y1="23" x2="23" y2="29" stroke="#ffd27d" stroke-width="2.4" />
          </svg>
        </div>
        <div class="ib-engage-plate">
          ${escapeHtml(tp.name)} • LVL ${tp.level}
        </div>
      `;
      engageNode.addEventListener("click", () => {
        this.audio?.unlockAudio?.();
        this.audio?.playSFX?.("ui_equip");
        this.onAction("ENGAGE_TITAN", { titanId: tp.id });
      });
      this.el.appendChild(engageNode);
    }

    // Glossy 3D Royal-Blue `!` Info Toggle Button anchored cleanly in bottom-right corner
    const inspBtn = doc.createElement("button");
    inspBtn.className = "ib-inspect-btn";
    inspBtn.style.zIndex = "6";
    inspBtn.title = "Tap to Toggle Info";
    inspBtn.textContent = "!";
    inspBtn.addEventListener("click", () => {
      this.audio?.unlockAudio?.();
      this.audio?.playSFX?.("ui_tap");
      this.inspectOpen = !this.inspectOpen;
      this._render();
    });
    this.el.appendChild(inspBtn);

    if (this.inspectOpen) {
      const tp = this.state.titanPreview;
      const modal = doc.createElement("div");
      modal.className = "ib-panel ib-panel-gold ib-inspect-modal";
      modal.style.zIndex = "7";
      if (tp) {
        const resStr = (tp.resistances || []).length ? tp.resistances.join(", ").toUpperCase() : "NONE";
        const immStr = (tp.immunities || []).length ? tp.immunities.join(", ").toUpperCase() : "NONE";
        modal.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:baseline;border-bottom:1px solid rgba(238,196,98,0.4);padding-bottom:6px;margin-bottom:8px;">
            <strong style="font-family:var(--ib-font-display);color:var(--ib-gold-bright);font-size:0.98rem;">${escapeHtml(tp.name)}</strong>
            <span style="color:var(--ib-shield-soft);font-weight:800;font-size:0.84rem;">LVL ${tp.level}</span>
          </div>
          <div style="display:grid;gap:5px;font-size:0.8rem;">
            <div style="display:flex;justify-content:space-between;"><span>HEALTH:</span><strong style="color:#ff6e6e;">${Number(tp.hp || 0).toLocaleString()} HP</strong></div>
            <div style="display:flex;justify-content:space-between;"><span>ELEMENTAL ATK:</span><strong style="color:var(--ib-shield-soft);">${escapeHtml((tp.attackElement || "PHYSICAL").toUpperCase())}</strong></div>
            <div style="display:flex;justify-content:space-between;"><span>RESIST (0.5x):</span><strong style="color:#ffb36b;">${escapeHtml(resStr)}</strong></div>
            <div style="display:flex;justify-content:space-between;"><span>IMMUNE (0.0x):</span><strong style="color:#ff5c5c;">${escapeHtml(immStr)}</strong></div>
          </div>
        `;
      } else {
        modal.innerHTML = `
          <div style="font-family:var(--ib-font-display);color:var(--ib-gold-bright);font-size:0.9rem;margin-bottom:4px;">
            ${escapeHtml(this.state.nodeName || this.state.nodeId)}
          </div>
          <div style="font-size:0.78rem;color:var(--ib-text-silver);">
            Drag across screen to look around for hidden Gold Bags, Health Vials, and Treasure Chests.
          </div>
        `;
      }
      this.el.appendChild(modal);
    }
  }

  _bindCameraPan(layer) {
    layer.addEventListener("pointerdown", (e) => {
      this._panState = { x: e.clientX, y: e.clientY };
    });
    layer.addEventListener("pointermove", (e) => {
      if (!this._panState) return;
      const dx = e.clientX - this._panState.x;
      const dy = e.clientY - this._panState.y;
      this._panState.x = e.clientX;
      this._panState.y = e.clientY;
      this.onAction("PAN_EXPLORATION_CAMERA", { deltaYawDeg: -dx * 0.12, deltaPitchDeg: -dy * 0.08 });
    });
    const clear = () => { this._panState = null; };
    layer.addEventListener("pointerup", clear);
    layer.addEventListener("pointercancel", clear);
  }

  destroy() {
    this.el?.remove();
    this.el = null;
  }
}

function clampSafeX(norm) {
  return Math.max(16, Math.min(82, Number(norm) * 100));
}

function clampSafeY(norm) {
  return Math.max(18, Math.min(80, Number(norm) * 100));
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
