/**
 * Infinity Blade (2010, v1.0-v1.4) — Screen 04: V2 1:1 Footage-Matched Combat HUD
 * Matched to live 2010 UE3 footage (step_177_shot_1, step_234_shot_1, step_246_shot_2, step_361_shot_4):
 * - Thin sleek Royal-Blue Player HP & Crimson Enemy HP bars w/ orange-gold damage-drain trail
 * - Top-center silver trapezoidal crossed-swords notch (pauses active duel)
 * - Sapphire-blue circular glass Super & Magic orbs (guaranteed reliable click + pointerdown dispatch!)
 * - Bottom metallic-blue Shield HP crest + double-outline `<` / `>` corner chevrons
 * - Bold cyan Eurostile callouts (`HUGE HIT`, `PARRY BREAK!`, `BLOCK BREAK!`)
 * - Bottom-row glowing neon-blue Ring Spell Rune Guides (`U HEAL 2`, `O FIRE 2`, `X POISON 2`) during 0.12x Slow-Mo Magic!
 */

import { ALL_ITEMS, ITEMS_BY_ID } from "../data/items_db.js";

export const COLORBLIND_MODES = Object.freeze(["NONE", "DEUTERANOPIA", "PROTANOPIA", "TRITANOPIA"]);
export const SUBTITLE_SIZES = Object.freeze(["STANDARD", "LARGE"]);
export const REDUCED_MOTION_SCALES = Object.freeze([1.0, 0.5, 0.0]);

/**
 * Cycle 23: WCAG AA Okabe-Ito High-Contrast Colorblind Palettes across all 4 modes.
 * Remaps Player HP vs Enemy HP, Store `+ATK / -SHD` stat-delta pills (`▲` / `▼`),
 * Stab reticle, and 6-element callout/damage tints (`Cyan #56B4E9` vs `Vermilion #D55E00` / `Amber #E69F00`).
 */
export const COLORBLIND_PALETTES = Object.freeze({
  NONE: Object.freeze({
    id: "NONE",
    label: "Off (Default)",
    playerHp: "#185EFF",
    playerHpHi: "#63A4FF",
    playerHpLo: "#0C3596",
    enemyHp: "#CC2016",
    enemyHpHi: "#FF5844",
    enemyHpLo: "#7D110A",
    posDelta: "#9EFFC2",
    posBorder: "#62EC94",
    posSymbol: "",
    negDelta: "#FF9CA6",
    negBorder: "#FF6C6C",
    negSymbol: "",
    stabRing: "#74DCFF",
    stabCore: "#FFE484",
    elements: Object.freeze({
      FIRE: "#ff7a33",
      ICE: "#6ee8ff",
      SHOCK: "#b394ff",
      POISON: "#5eff8a",
      LIGHT: "#fff099",
      DARK: "#d870ff",
    }),
  }),
  DEUTERANOPIA: Object.freeze({
    id: "DEUTERANOPIA",
    label: "Deuteranopia (Cyan / Vermilion)",
    playerHp: "#56B4E9",
    playerHpHi: "#9EE0FF",
    playerHpLo: "#0072B2",
    enemyHp: "#D55E00",
    enemyHpHi: "#FF9848",
    enemyHpLo: "#7F3600",
    posDelta: "#56B4E9",
    posBorder: "#56B4E9",
    posSymbol: "▲",
    negDelta: "#D55E00",
    negBorder: "#E69F00",
    negSymbol: "▼",
    stabRing: "#F0E442",
    stabCore: "#56B4E9",
    elements: Object.freeze({
      FIRE: "#D55E00",
      ICE: "#56B4E9",
      SHOCK: "#CC79A7",
      POISON: "#E69F00",
      LIGHT: "#F0E442",
      DARK: "#8CA6FF",
    }),
  }),
  PROTANOPIA: Object.freeze({
    id: "PROTANOPIA",
    label: "Protanopia (Cyan / Amber)",
    playerHp: "#56B4E9",
    playerHpHi: "#A8E6FF",
    playerHpLo: "#0072B2",
    enemyHp: "#E69F00",
    enemyHpHi: "#FFD466",
    enemyHpLo: "#8C5E00",
    posDelta: "#56B4E9",
    posBorder: "#56B4E9",
    posSymbol: "▲",
    negDelta: "#E69F00",
    negBorder: "#E69F00",
    negSymbol: "▼",
    stabRing: "#F0E442",
    stabCore: "#FFFFFF",
    elements: Object.freeze({
      FIRE: "#E69F00",
      ICE: "#56B4E9",
      SHOCK: "#CC79A7",
      POISON: "#F0E442",
      LIGHT: "#FFFFFF",
      DARK: "#9FA8DA",
    }),
  }),
  TRITANOPIA: Object.freeze({
    id: "TRITANOPIA",
    label: "Tritanopia (Cyan / Vermilion / Magenta)",
    playerHp: "#56B4E9",
    playerHpHi: "#B2EBF2",
    playerHpLo: "#009E73",
    enemyHp: "#D55E00",
    enemyHpHi: "#FF8A65",
    enemyHpLo: "#7F2F00",
    posDelta: "#56B4E9",
    posBorder: "#56B4E9",
    posSymbol: "▲",
    negDelta: "#D55E00",
    negBorder: "#D55E00",
    negSymbol: "▼",
    stabRing: "#CC79A7",
    stabCore: "#FFFFFF",
    elements: Object.freeze({
      FIRE: "#D55E00",
      ICE: "#56B4E9",
      SHOCK: "#CC79A7",
      POISON: "#009E73",
      LIGHT: "#FFE8F0",
      DARK: "#CE93D8",
    }),
  }),
});

export function normalizeColorblindMode(mode) {
  const raw = String(mode || "NONE").trim().toUpperCase();
  return COLORBLIND_MODES.includes(raw) ? raw : "NONE";
}

export function normalizeSubtitleSize(size) {
  const raw = String(size || "STANDARD").trim().toUpperCase();
  return SUBTITLE_SIZES.includes(raw) ? raw : "STANDARD";
}

export function normalizeReducedMotionScale(scale, fallback = 1.0) {
  if (scale === undefined || scale === null || scale === "") return fallback;
  if (typeof scale === "string") {
    const up = scale.trim().toUpperCase();
    if (up === "OFF" || up === "NONE") return 0.0;
    if (up === "HALF" || up === "REDUCED") return 0.5;
    if (up === "FULL" || up === "ON") return 1.0;
  }
  const n = Number(scale);
  if (!Number.isFinite(n)) return fallback;
  if (n <= 0.25) return 0.0;
  if (n <= 0.75) return 0.5;
  return 1.0;
}

export function resolveColorblindPalette(mode = "NONE") {
  const norm = normalizeColorblindMode(mode);
  return COLORBLIND_PALETTES[norm] || COLORBLIND_PALETTES.NONE;
}

export const SPELL_GLYPH_LABELS = Object.freeze({
  fire: Object.freeze({
    symbol: "O",
    name: "FIRE",
    spellTitle: "FIREBALL",
    traceHint: "Circle (O)",
    svgPath: "M 34 10 A 24 24 0 1 0 38 10.4",
    watermarkPath: "M 100 28 A 72 72 0 1 1 94 28.3",
    startPt: Object.freeze([100, 28]),
    arrowPath: "M 156 54 L 168 72 L 148 68",
  }),
  ice: Object.freeze({
    symbol: "┐",
    name: "ICE",
    spellTitle: "ICE LANCE",
    traceHint: "Corner (┐)",
    svgPath: "M 18 14 L 46 14 L 46 58",
    watermarkPath: "M 48 40 L 144 40 L 144 172",
    startPt: Object.freeze([48, 40]),
    arrowPath: "M 134 152 L 144 172 L 154 152",
  }),
  shock: Object.freeze({
    symbol: "⚡",
    name: "SHOCK",
    spellTitle: "SHOCK BOLT",
    traceHint: "Bolt (⚡)",
    svgPath: "M 44 10 L 18 32 L 46 36 L 20 58",
    watermarkPath: "M 136 26 L 60 100 L 140 100 L 66 174",
    startPt: Object.freeze([136, 26]),
    arrowPath: "M 68 152 L 66 174 L 88 170",
  }),
  poison: Object.freeze({
    symbol: "X",
    name: "POISON",
    spellTitle: "POISON CLOUD",
    traceHint: "Cross (X)",
    svgPath: "M 16 14 L 52 54 M 52 14 L 16 54",
    watermarkPath: "M 44 34 L 156 166 M 156 34 L 44 166",
    startPt: Object.freeze([44, 34]),
    arrowPath: "M 138 158 L 156 166 L 152 146 M 62 158 L 44 166 L 48 146",
  }),
  light: Object.freeze({
    symbol: "∧",
    name: "LIGHT",
    spellTitle: "SOLAR LIGHT",
    traceHint: "Peak (∧)",
    svgPath: "M 14 56 L 34 12 L 54 56",
    watermarkPath: "M 38 166 L 100 32 L 162 166",
    startPt: Object.freeze([38, 166]),
    arrowPath: "M 148 152 L 162 166 L 164 145",
  }),
  dark: Object.freeze({
    symbol: "∨",
    name: "DARK",
    spellTitle: "DARK VOID",
    traceHint: "Valley (∨)",
    svgPath: "M 14 14 L 34 56 L 54 14",
    watermarkPath: "M 38 34 L 100 168 L 162 34",
    startPt: Object.freeze([38, 34]),
    arrowPath: "M 148 48 L 162 34 L 164 55",
  }),
  heal: Object.freeze({
    symbol: "⊔",
    name: "HEAL",
    spellTitle: "HEAL",
    traceHint: "Cup (⊔)",
    svgPath: "M 16 14 L 16 54 L 52 54 L 52 14",
    watermarkPath: "M 46 38 L 46 162 L 154 162 L 154 38",
    startPt: Object.freeze([46, 38]),
    arrowPath: "M 144 58 L 154 38 L 164 58",
  }),
  shield: Object.freeze({
    symbol: "||",
    name: "SHIELD",
    spellTitle: "SHIELD WARD",
    traceHint: "Bars (||)",
    svgPath: "M 22 14 L 22 56 M 46 14 L 46 56",
    watermarkPath: "M 64 34 L 64 166 M 136 34 L 136 166",
    startPt: Object.freeze([64, 34]),
    arrowPath: "M 54 148 L 64 166 L 74 148 M 126 148 L 136 166 L 146 148",
  }),
});

/**
 * Canonical 6-Element Combat Floating Hit Badge Palette (Cycle 13).
 */
export const ELEMENTAL_HIT_BADGE_SPECS = Object.freeze({
  FIRE: Object.freeze({ key: "FIRE", color: "#ff7a33", icon: "🔥", label: "FIRE" }),
  ICE: Object.freeze({ key: "ICE", color: "#6ee8ff", icon: "❄️", label: "ICE" }),
  SHOCK: Object.freeze({ key: "SHOCK", color: "#b394ff", icon: "⚡", label: "SHOCK" }),
  POISON: Object.freeze({ key: "POISON", color: "#5eff8a", icon: "☠️", label: "POISON" }),
  LIGHT: Object.freeze({ key: "LIGHT", color: "#fff099", icon: "☀️", label: "LIGHT" }),
  DARK: Object.freeze({ key: "DARK", color: "#d870ff", icon: "🌑", label: "DARK" }),
});

const ELEMENT_KEY_ALIASES = Object.freeze({
  FIRE: "FIRE",
  FLAME: "FIRE",
  ICE: "ICE",
  FROST: "ICE",
  WATER: "ICE",
  CRYO: "ICE",
  SHOCK: "SHOCK",
  LIGHTNING: "SHOCK",
  ELECTRIC: "SHOCK",
  POISON: "POISON",
  VENOM: "POISON",
  ACID: "POISON",
  LIGHT: "LIGHT",
  HOLY: "LIGHT",
  SOLAR: "LIGHT",
  SPECTRUM: "LIGHT",
  INFINITY: "LIGHT",
  DARK: "DARK",
  SHADOW: "DARK",
  VOID: "DARK",
  DRAIN: "DARK",
});

export function resolveElementalHitBadgeSpec(rawElement) {
  if (!rawElement) return null;
  const upper = String(rawElement).trim().toUpperCase();
  const canonical = ELEMENT_KEY_ALIASES[upper] || (ELEMENTAL_HIT_BADGE_SPECS[upper] ? upper : null);
  return canonical ? ELEMENTAL_HIT_BADGE_SPECS[canonical] : null;
}

/**
 * Cycle 20: Canonical IB1 Bloodline-1 Contextual Tutorial Coaching Prompts.
 * Auto-retires per skill after `>= 2` demonstrations OR once `bloodline !== 1`.
 */
export const TUTORIAL_COACHING_PROMPTS = Object.freeze({
  PARRY: "SWIPE OPPOSITE TO PARRY",
  DODGE: "TAP LEFT / RIGHT TO DODGE",
  BLOCK: "HOLD SHIELD TO BLOCK",
  STAB: "TAP RING TO STAB",
  MAGIC: "TRACE RUNE FOR MAGIC",
});

export const COACHING_RETIRE_DEMO_COUNT = 2;

export const INPUT_MODES = Object.freeze({
  TOUCH: "TOUCH",
  KEYBOARD: "KEYBOARD",
  GAMEPAD: "GAMEPAD",
});

export const HUD_INPUT_BADGES = Object.freeze({
  TOUCH: Object.freeze({
    dodgeLeft: "TAP",
    dodgeRight: "TAP",
    shield: "HOLD",
    super: "TAP",
    magic: "TAP",
  }),
  KEYBOARD: Object.freeze({
    dodgeLeft: "A",
    dodgeRight: "D",
    shield: "SHIFT",
    super: "SPACE",
    magic: "E",
  }),
  GAMEPAD: Object.freeze({
    dodgeLeft: "◀ / X",
    dodgeRight: "▶ / B",
    shield: "LB / L2",
    super: "RB / △",
    magic: "RT / ○",
  }),
});

export const TUTORIAL_COACHING_PROMPTS_BY_MODE = Object.freeze({
  TOUCH: Object.freeze({
    ...TUTORIAL_COACHING_PROMPTS,
    SUPER: "TAP SUPER ORB",
  }),
  KEYBOARD: Object.freeze({
    PARRY: "DRAG / IJKL OPPOSITE TO PARRY",
    DODGE: "PRESS A / D TO DODGE",
    BLOCK: "HOLD SHIFT / RIGHT-CLICK TO BLOCK",
    STAB: "PRESS SPACE / CLICK RING TO STAB",
    MAGIC: "PRESS E & DRAG RUNE FOR MAGIC",
    SUPER: "PRESS Q / SPACE FOR SUPER",
  }),
  GAMEPAD: Object.freeze({
    PARRY: "RS FLICK OPPOSITE TO PARRY",
    DODGE: "PRESS ◀ / ▶ OR A TO DODGE",
    BLOCK: "HOLD LB / L2 TO BLOCK",
    STAB: "PRESS A / ✕ TO STAB",
    MAGIC: "HOLD RT & TRACE RUNE FOR MAGIC",
    SUPER: "PRESS RB / △ FOR SUPER",
  }),
});

export class CombatHUD {
  constructor({ onAction = () => {}, audio = null } = {}) {
    this.onAction = onAction;
    this.audio = audio;
    this.el = null;
    this.pauseModalOpen = false;
    this._runeStrokes = [];
    this._currentStroke = null;
    this._multiStrokeTimer = null;
    this._lastMagicFireMs = 0;
    this._lastSuperFireMs = 0;
    this._ghostPlayerPct = 100;
    this._ghostTitanPct = 100;
    this._activeMainCallout = null;
    this._activeSubAlert = null;

    this.state = {
      playerHP: 600,
      playerMaxHP: 600,
      titanName: "HORNED GUARDIAN",
      titanLevel: 1,
      titanHP: 500,
      titanMaxHP: 500,
      titanAttackElement: null,
      titanResistances: [],
      titanImmunities: [],
      shieldHP: 19,
      maxShieldHP: 19,
      isBlocking: false,
      shieldBroken: false,
      superPct: 0,
      hasMagicRing: false,
      magicPct: 100,
      equippedRingId: null,
      equippedRingSpells: [], // ['fire', ...] or [{ spellId: 'heal', tier: 2 }, ...]
      dodgeScale: 1.0,
      musicVolume: 0.75,
      sfxVolume: 0.90,
      stabReticle: null,
      clashMeter: null,
      clashBalance: null,
      runeCanvasActive: false,
      runeRemainingPct: 1.0,
      bloodline: 1,
      inputMode: "TOUCH",
      coachingHintsEnabled: true,
      activeCoachingSkill: null,
      coachingDemonstrations: { PARRY: 0, DODGE: 0, BLOCK: 0, STAB: 0, MAGIC: 0, SUPER: 0 },
      colorblindMode: "NONE",
      reducedMotionScale: 1.0,
      subtitleSize: "STANDARD",
    };
  }

  mount(parent) {
    this.el = parent.ownerDocument.createElement("section");
    this.el.className = "ib-screen ib-combat-screen is-hidden";
    this.el.dataset.screen = "COMBAT";
    this.el.setAttribute("data-responsive-hud", "5-viewports");
    parent.appendChild(this.el);
    this._buildDOM();
    this.update({});
    return this;
  }

  show() {
    if (!this.el) return;
    this.pauseModalOpen = false;
    this._ghostPlayerPct = 100;
    this._ghostTitanPct = 100;
    this._activeMainCallout = null;
    this._activeSubAlert = null;
    this.el.classList.remove("is-hidden");
    this._syncDOM();
  }

  hide() {
    this.pauseModalOpen = false;
    this._releaseAllHolds?.();
    if (this._multiStrokeTimer) clearTimeout(this._multiStrokeTimer);
    if (this._activeMainCallout) {
      this._activeMainCallout.remove();
      this._activeMainCallout = null;
    }
    if (this._activeSubAlert) {
      this._activeSubAlert.remove();
      this._activeSubAlert = null;
    }
    if (this.el) this.el.classList.add("is-hidden");
  }

  update(patch = {}) {
    if (patch.clashMeter === null && patch.clashBalance === undefined) {
      this.state.clashBalance = null;
    } else if (patch.clashBalance === null && patch.clashMeter === undefined) {
      this.state.clashMeter = null;
    }
    Object.assign(this.state, patch);
    if (patch.dodgeScale !== undefined && this.el) {
      this.el.ownerDocument.documentElement.style?.setProperty?.("--dodge-scale", String(this.state.dodgeScale));
    }
    if (this.el && !this.el.classList.contains("is-hidden")) {
      this._syncDOM();
    }
  }

  showCallout(text, tone = "cyan", opts = {}) {
    if (!this.el || !this.nodes?.fxLayer) return;
    const doc = this.el.ownerDocument;
    const upper = String(text ?? "").toUpperCase();
    const isSubAlert =
      Boolean(opts?.subAlert) ||
      tone === "sub" ||
      tone === "riposte" ||
      tone === "dodge-counter" ||
      tone === "dodge_counter" ||
      tone === "resisted" ||
      /SUPER READY|MAGIC READY|SHIELD BROK|SHIELD BREAK|IMMUNE|RESISTED|FIZZLE|RIPOSTE|DODGE COUNTER|DODGE BREAK|AGILE FLANK/i.test(
        upper
      );

    if (isSubAlert) {
      if (this._activeSubAlert) {
        this._activeSubAlert.remove();
        this._activeSubAlert = null;
      }
      const sub = doc.createElement("div");
      sub.className = "ib-combat-sub-alert";
      if (tone === "riposte" || /RIPOSTE/.test(upper)) {
        sub.classList.add("is-riposte");
      } else if (
        tone === "dodge-counter" ||
        tone === "dodge_counter" ||
        /DODGE COUNTER|DODGE BREAK|AGILE FLANK/.test(upper)
      ) {
        sub.classList.add("is-dodge-counter");
      } else if (tone === "resisted" || /RESISTED/.test(upper)) {
        sub.classList.add("is-resisted");
      } else if (tone === "crimson" || /SHIELD BROK|SHIELD BREAK|IMMUNE/.test(upper)) {
        sub.classList.add("is-crimson");
      } else if (tone === "gold" || /MAGIC READY/.test(upper)) {
        sub.classList.add("is-gold");
      } else if (tone === "silver" || /FIZZLE/.test(upper)) {
        sub.classList.add("is-silver");
      }
      sub.textContent = text;
      this._activeSubAlert = sub;
      this.nodes.fxLayer.appendChild(sub);
      setTimeout(() => {
        sub.remove();
        if (this._activeSubAlert === sub) this._activeSubAlert = null;
      }, 940);
      return;
    }

    if (this._activeMainCallout) {
      this._activeMainCallout.remove();
      this._activeMainCallout = null;
    }
    const cbMode = normalizeColorblindMode(this.state.colorblindMode);
    const cbPal = resolveColorblindPalette(cbMode);
    const banner = doc.createElement("div");
    banner.className = "ib-callout-banner ib-combat-callout";
    if (tone === "ultra" || upper.includes("ULTRA")) {
      banner.classList.add("is-ultra");
    } else if (tone === "mega" || upper.includes("MEGA")) {
      banner.classList.add("is-mega");
    } else {
      const palette =
        cbMode === "NONE"
          ? {
              silver: "#e8f2ff",
              blue: "#6cd8ff",
              cyan: "#74dcff",
              gold: "#ffe28c",
              crimson: "#ff4848",
            }
          : {
              silver: "#e8f2ff",
              blue: cbPal.playerHp,
              cyan: cbPal.playerHp,
              gold: cbPal.stabRing,
              crimson: cbPal.enemyHp,
            };
      const resolvedCol = palette[tone] || palette.cyan;
      banner.style.color = resolvedCol;
      banner.setAttribute("data-callout-color", resolvedCol);
    }
    banner.textContent = text;
    this._activeMainCallout = banner;
    this.nodes.fxLayer.appendChild(banner);
    setTimeout(() => {
      banner.remove();
      if (this._activeMainCallout === banner) this._activeMainCallout = null;
    }, 860);
  }

  showDamageNumber(amount, opts = {}) {
    if (!this.el || !this.nodes?.fxLayer) return;
    const doc = this.el.ownerDocument;
    const isObjPayload = amount !== null && typeof amount === "object";
    const nx = opts.nx ?? 0.54;
    const ny = opts.ny ?? 0.44;
    const rawElem =
      opts.elementType ??
      opts.element ??
      (isObjPayload ? (amount.elementType ?? amount.weaponElement ?? null) : null);
    const normElem = rawElem ? String(rawElem).trim().toLowerCase() : null;

    const numEl = doc.createElement("div");
    numEl.className = "ib-damage-float";
    numEl.style.left = `${Math.round(nx * 100)}%`;
    numEl.style.top = `${Math.round(ny * 100)}%`;

    const rawNumeric = isObjPayload
      ? Number(amount.totalHitDmg ?? amount.amount ?? amount.physHitDmg ?? 0)
      : Number(amount);
    const totalNum = Math.abs(Math.round(Number.isFinite(rawNumeric) ? rawNumeric : 0));

    const cbMode = normalizeColorblindMode(this.state.colorblindMode);
    const cbPal = resolveColorblindPalette(cbMode);
    if (normElem === "heal") {
      const healColor = cbMode === "NONE" ? "#4ed16e" : cbPal.playerHp;
      numEl.style.color = healColor;
      numEl.setAttribute("data-elem-color", healColor);
      numEl.textContent = `+${totalNum}`;
      this.nodes.fxLayer.appendChild(numEl);
      setTimeout(() => numEl.remove(), 680);
      return;
    }

    const elemSpec = resolveElementalHitBadgeSpec(rawElem);
    const activeElemColor = elemSpec
      ? (cbMode === "NONE" ? elemSpec.color : (cbPal.elements[elemSpec.key] || elemSpec.color))
      : null;
    const rawElemDmg =
      opts.elementalDamage ??
      opts.elemHitDmg ??
      (isObjPayload ? (amount.elementalDamage ?? amount.elemHitDmg ?? 0) : 0);
    const elemDmg = Math.max(0, Math.round(Number(rawElemDmg) || 0));
    const isResisted = Boolean(
      opts.elementResisted ??
        opts.resisted ??
        opts.wasImmune ??
        (isObjPayload ? (amount.elementResisted ?? amount.wasImmune ?? false) : false)
    );
    const explicitPhys =
      opts.physicalDamage ??
      opts.physHitDmg ??
      (isObjPayload ? (amount.physicalDamage ?? amount.physHitDmg ?? null) : null);
    const physNum =
      explicitPhys !== null && explicitPhys !== undefined
        ? Math.abs(Math.round(Number(explicitPhys) || 0))
        : elemDmg > 0 && totalNum > elemDmg
          ? totalNum - elemDmg
          : totalNum;

    if (elemSpec && (elemDmg > 0 || isResisted)) {
      numEl.classList.add("has-elem-pill");
      const primarySpan = doc.createElement("span");
      primarySpan.className = "ib-dmg-primary";
      primarySpan.textContent = `-${physNum}`;
      numEl.appendChild(primarySpan);

      const pillSpan = doc.createElement("span");
      if (isResisted) {
        pillSpan.className = "ib-elem-hit-pill is-resisted";
        pillSpan.setAttribute("data-elem-type", elemSpec.key);
        pillSpan.setAttribute("data-elem-resisted", "true");
        pillSpan.textContent = "RESISTED";
      } else {
        const resolvedColor = activeElemColor || elemSpec.color;
        pillSpan.className = `ib-elem-hit-pill is-elem-${elemSpec.key.toLowerCase()}`;
        pillSpan.setAttribute("data-elem-type", elemSpec.key);
        pillSpan.setAttribute("data-elem-color", resolvedColor);
        pillSpan.style.color = resolvedColor;
        pillSpan.style.setProperty?.("--elem-color", resolvedColor);
        pillSpan.textContent = `+${elemDmg} ${elemSpec.icon}`;
      }
      numEl.appendChild(pillSpan);
    } else {
      numEl.style.color = activeElemColor || "#ffffff";
      numEl.textContent = `-${totalNum}`;
    }

    // Cap concurrent `.ib-damage-float` nodes at <= 6 so 10,000-frame synchronous loops stay O(1) bounded!
    const activeFloats = this.nodes.fxLayer.querySelectorAll(".ib-damage-float");
    if (activeFloats.length >= 6) {
      for (let i = 0; i <= activeFloats.length - 6; i += 1) {
        activeFloats[i]?.remove?.();
      }
    }

    this.nodes.fxLayer.appendChild(numEl);
    const rmTimer = setTimeout(() => numEl.remove(), 740);
    rmTimer?.unref?.();
  }

  flashShieldImpact() {
    if (!this.nodes?.shieldBtn) return;
    this.nodes.shieldBtn.classList.add("is-impact");
    setTimeout(() => this.nodes?.shieldBtn?.classList.remove("is-impact"), 160);
  }

  _buildDOM() {
    this.el.innerHTML = `
      <div class="ib-combat-top-bridge">
        <div class="ib-hp-wing-left">
          <div class="ib-hp-num-left" data-player-num>600</div>
          <div class="ib-hp-track" data-player-track>
            <div class="ib-hp-ghost" data-player-ghost style="left:0;width:100%;"></div>
            <div class="ib-hp-fill-player" data-player-fill style="width:100%;"></div>
          </div>
        </div>

        <button class="ib-top-sword-notch ib-pause-medallion" data-pause-btn aria-label="Pause">
          <svg viewBox="0 0 28 24" width="22" height="19" fill="none" stroke="#f2f8ff" stroke-width="2.2" stroke-linecap="round">
            <line x1="6" y1="19" x2="22" y2="4" /><line x1="7" y1="14" x2="11" y2="18" />
            <line x1="22" y1="19" x2="6" y2="4" /><line x1="21" y1="14" x2="17" y2="18" />
          </svg>
        </button>

        <div class="ib-hp-wing-right" data-titan-wing>
          <div class="ib-hp-num-right" data-titan-num>500</div>
          <div class="ib-hp-track" data-titan-track>
            <div class="ib-hp-ghost" data-titan-ghost style="right:0;width:100%;"></div>
            <div class="ib-hp-fill-titan" data-titan-fill style="width:100%;"></div>
          </div>
        </div>
      </div>

      <div class="ib-titan-meta-strip" data-titan-meta></div>

      <button type="button" class="ib-radial-btn ib-radial-super" data-super-btn title="Super Attack (Q)">
        <span class="ib-hud-keycap-badge" data-hud-badge="super">TAP</span>
        <svg viewBox="0 0 36 36" width="28" height="28" fill="none" stroke="#e4f6ff" stroke-width="2.8" stroke-linecap="round" style="position:relative;z-index:2;">
          <line x1="9" y1="26" x2="17" y2="10" />
          <line x1="15" y1="26" x2="23" y2="10" />
          <line x1="21" y1="26" x2="29" y2="10" />
        </svg>
      </button>

      <button type="button" class="ib-radial-btn ib-radial-magic" data-magic-btn title="Cast Magic (E)">
        <span class="ib-hud-keycap-badge" data-hud-badge="magic">TAP</span>
        <svg class="ib-magic-cooldown-ring" data-magic-cooldown-ring viewBox="0 0 56 56" fill="none" aria-hidden="true">
          <circle class="ib-magic-cd-track" cx="28" cy="28" r="24" stroke-width="3" />
          <circle class="ib-magic-cd-arc" data-magic-cd-arc cx="28" cy="28" r="24" stroke-width="3.2" stroke-dasharray="150.8" stroke-dashoffset="0" />
        </svg>
        <svg class="ib-magic-glyph-icon" viewBox="0 0 36 36" width="24" height="24" fill="none" stroke="#e4f6ff" stroke-width="2.4" stroke-linecap="round" style="position:relative;z-index:2;margin-bottom:4px;">
          <circle cx="18" cy="18" r="5.5" />
          <line x1="18" y1="5" x2="18" y2="10" /><line x1="18" y1="26" x2="18" y2="31" />
          <line x1="5" y1="18" x2="10" y2="18" /><line x1="26" y1="18" x2="31" y2="18" />
          <line x1="9" y1="9" x2="12.5" y2="12.5" /><line x1="23.5" y1="23.5" x2="27" y2="27" />
          <line x1="27" y1="9" x2="23.5" y2="12.5" /><line x1="12.5" y1="23.5" x2="9" y2="27" />
        </svg>
        <span class="ib-magic-cooldown-sec" data-magic-cooldown-sec>READY</span>
      </button>

      <div class="ib-dodge-btn ib-dodge-left" data-dodge-left title="Dodge Left (A)">
        <span class="ib-hud-keycap-badge" data-hud-badge="dodgeLeft">TAP</span>
        <svg viewBox="0 0 48 64" width="42" height="54" fill="none" stroke="currentColor" stroke-width="3.2">
          <polyline points="30,8 12,32 30,56" />
          <polyline points="40,12 24,32 40,52" opacity="0.7" />
        </svg>
      </div>

      <div class="ib-shield-btn" data-shield-btn title="Hold Shield Block (Space)">
        <span class="ib-hud-keycap-badge" data-hud-badge="shield">HOLD</span>
        <svg class="ib-shield-fracture-glint" viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <path d="M18 10 L28 24 L21 34 L33 49 L29 58" stroke="#ff9a3c" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M47 13 L36 27 L44 37 L33 49" stroke="#ff5252" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M28 24 L36 27" stroke="#ffe29a" stroke-width="1.5" stroke-linecap="round" />
        </svg>
        <span class="ib-shield-num" data-shield-num>19</span>
      </div>

      <div class="ib-dodge-btn ib-dodge-right" data-dodge-right title="Dodge Right (D)">
        <span class="ib-hud-keycap-badge" data-hud-badge="dodgeRight">TAP</span>
        <svg viewBox="0 0 48 64" width="42" height="54" fill="none" stroke="currentColor" stroke-width="3.2">
          <polyline points="18,8 36,32 18,56" />
          <polyline points="8,12 24,32 8,52" opacity="0.7" />
        </svg>
      </div>

      <div data-contextual-layer style="position:absolute;inset:0;pointer-events:none;z-index:22;"></div>
      <div data-fx-layer style="position:absolute;inset:0;pointer-events:none;z-index:23;"></div>
      <div data-rune-host></div>
      <div data-pause-host></div>
    `;

    const q = (sel) => this.el.querySelector(sel);
    this.nodes = {
      playerGhost: q("[data-player-ghost]"),
      playerFill: q("[data-player-fill]"),
      playerNum: q("[data-player-num]"),
      titanWing: q("[data-titan-wing]"),
      titanTrack: q("[data-titan-track]"),
      titanGhost: q("[data-titan-ghost]"),
      titanFill: q("[data-titan-fill]"),
      titanNum: q("[data-titan-num]"),
      titanMeta: q("[data-titan-meta]"),
      pauseBtn: q("[data-pause-btn]"),
      superBtn: q("[data-super-btn]"),
      magicBtn: q("[data-magic-btn]"),
      magicCdArc: q("[data-magic-cd-arc]"),
      magicCdSec: q("[data-magic-cooldown-sec]"),
      dodgeLeft: q("[data-dodge-left]"),
      dodgeRight: q("[data-dodge-right]"),
      shieldBtn: q("[data-shield-btn]"),
      shieldNum: q("[data-shield-num]"),
      badgeSuper: q('[data-hud-badge="super"]'),
      badgeMagic: q('[data-hud-badge="magic"]'),
      badgeDodgeLeft: q('[data-hud-badge="dodgeLeft"]'),
      badgeDodgeRight: q('[data-hud-badge="dodgeRight"]'),
      badgeShield: q('[data-hud-badge="shield"]'),
      contextualLayer: q("[data-contextual-layer]"),
      fxLayer: q("[data-fx-layer]"),
      runeHost: q("[data-rune-host]"),
      pauseHost: q("[data-pause-host]"),
    };

    this._holdCleanups = [];
    const holdResetters = [];
    this._releaseAllHolds = () => {
      for (const reset of holdResetters) reset();
    };
    const bindHoldControl = (btn, { downAction, upAction, sfx = null, pan = 0, activeClass = "is-active" }) => {
      let isHeld = false;
      let activePointerId = null;
      let activeTouchId = null;
      const win = this.el.ownerDocument?.defaultView || (typeof window !== "undefined" ? window : null);
      holdResetters.push(() => {
        isHeld = false;
        activePointerId = null;
        activeTouchId = null;
        btn.classList.remove(activeClass);
      });

      const onPress = (e) => {
        e?.preventDefault?.();
        e?.stopPropagation?.();
        if (this.state.runeCanvasActive) return;
        if (e?.pointerId !== undefined && e?.pointerId !== null) {
          activePointerId = e.pointerId;
          try {
            btn.setPointerCapture?.(e.pointerId);
          } catch (_) {}
        }
        if (e?.changedTouches && e.changedTouches.length > 0) {
          const tid = e.changedTouches[0]?.identifier;
          if (tid !== undefined && tid !== null) {
            activeTouchId = tid;
          }
        }
        if (isHeld) return;
        isHeld = true;
        btn.classList.add(activeClass);
        if (sfx) this.audio?.playSFX?.(sfx, { pan });
        this.onAction(downAction, {});
      };

      const releaseHold = (e, { requireHeld = true } = {}) => {
        if (requireHeld && !isHeld) return;
        // Multi-touch PointerEvent isolation: ignore lifts from a different finger's pointerId
        if (
          isHeld &&
          activePointerId !== null &&
          e?.pointerId !== undefined &&
          e?.pointerId !== null &&
          e.pointerId !== activePointerId
        ) {
          return;
        }
        // Multi-touch iOS TouchEvent isolation: TouchEvents on `window` have `e.pointerId === undefined`.
        // If another finger lifted (`changedTouches`) while our held finger is still active in `e.touches`,
        // keep Shield Block / Dodge held!
        if (isHeld && (e?.touches !== undefined || e?.changedTouches !== undefined)) {
          const remainingTouches = Array.from(e?.touches || []);
          const liftedTouches = Array.from(e?.changedTouches || []);
          if (activeTouchId !== null) {
            const ourTouchStillDown = remainingTouches.some((t) => t?.identifier === activeTouchId);
            const ourTouchLifted = liftedTouches.some((t) => t?.identifier === activeTouchId);
            if (ourTouchStillDown && !ourTouchLifted) {
              return;
            }
          } else if (remainingTouches.length > 0) {
            const btnStillTouched = remainingTouches.some(
              (t) => t?.target === btn || (typeof btn.contains === "function" && btn.contains(t?.target))
            );
            if (btnStillTouched) {
              return;
            }
          }
        }
        e?.preventDefault?.();
        if (!requireHeld) e?.stopPropagation?.();
        const pid = activePointerId;
        isHeld = false;
        activePointerId = null;
        activeTouchId = null;
        btn.classList.remove(activeClass);
        if (pid !== null) {
          try {
            btn.releasePointerCapture?.(pid);
          } catch (_) {}
        }
        this.onAction(upAction, {});
      };

      const onDirectRelease = (e) => releaseHold(e, { requireHeld: true });
      const onWindowRelease = (e) => releaseHold(e, { requireHeld: true });

      btn.addEventListener("pointerdown", onPress);
      btn.addEventListener("mousedown", onPress);
      btn.addEventListener("touchstart", onPress, { passive: false });

      btn.addEventListener("pointerup", onDirectRelease);
      btn.addEventListener("pointercancel", onDirectRelease);
      btn.addEventListener("lostpointercapture", onDirectRelease);
      btn.addEventListener("mouseup", onDirectRelease);
      btn.addEventListener("touchend", onDirectRelease);
      btn.addEventListener("touchcancel", onDirectRelease);
      btn.addEventListener("contextmenu", (e) => e?.preventDefault?.());

      if (win?.addEventListener) {
        win.addEventListener("pointerup", onWindowRelease);
        win.addEventListener("pointercancel", onWindowRelease);
        win.addEventListener("mouseup", onWindowRelease);
        win.addEventListener("touchend", onWindowRelease);
        win.addEventListener("blur", onWindowRelease);
        this._holdCleanups.push(() => {
          win.removeEventListener?.("pointerup", onWindowRelease);
          win.removeEventListener?.("pointercancel", onWindowRelease);
          win.removeEventListener?.("mouseup", onWindowRelease);
          win.removeEventListener?.("touchend", onWindowRelease);
          win.removeEventListener?.("blur", onWindowRelease);
        });
      }
    };

    bindHoldControl(this.nodes.dodgeLeft, {
      downAction: "DODGE_LEFT_DOWN",
      upAction: "DODGE_LEFT_UP",
      sfx: "dodge_evade",
      pan: -0.65,
      activeClass: "is-active",
    });

    bindHoldControl(this.nodes.dodgeRight, {
      downAction: "DODGE_RIGHT_DOWN",
      upAction: "DODGE_RIGHT_UP",
      sfx: "dodge_evade",
      pan: 0.65,
      activeClass: "is-active",
    });

    bindHoldControl(this.nodes.shieldBtn, {
      downAction: "BLOCK_DOWN",
      upAction: "BLOCK_UP",
      activeClass: "is-blocking",
    });

    const triggerSuper = (e) => {
      e.stopPropagation();
      const now = Date.now();
      if (now - this._lastSuperFireMs < 180) return;
      if (this.state.superPct >= 99.5) {
        this._lastSuperFireMs = now;
        this.audio?.playSFX?.("super_burst");
        this.onAction("TRIGGER_SUPER", {});
      }
    };
    this.nodes.superBtn.addEventListener("pointerdown", triggerSuper);
    this.nodes.superBtn.addEventListener("click", triggerSuper);

    // Fix V1 Magic `✶` Button Bug: handle both pointerdown & click with dedup guard!
    const triggerMagic = (e) => {
      e.stopPropagation();
      const now = Date.now();
      if (now - this._lastMagicFireMs < 180) return;
      if (this.state.hasMagicRing && this.state.magicPct >= 99.5) {
        this._lastMagicFireMs = now;
        this.audio?.playSFX?.("magic_canvas_hum");
        this.onAction("OPEN_MAGIC_CANVAS", {});
      }
    };
    this.nodes.magicBtn.addEventListener("pointerdown", triggerMagic);
    this.nodes.magicBtn.addEventListener("click", triggerMagic);

    this.nodes.pauseBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.audio?.playSFX?.("ui_tap");
      this.pauseModalOpen = !this.pauseModalOpen;
      this.onAction(this.pauseModalOpen ? "PAUSE_COMBAT" : "RESUME_COMBAT", {});
      this._syncDOM();
    });
  }

  _syncDOM() {
    if (!this.nodes) return;
    const s = this.state;
    const cbMode = normalizeColorblindMode(s.colorblindMode);
    const cbPal = resolveColorblindPalette(cbMode);
    const motionScale = normalizeReducedMotionScale(s.reducedMotionScale, 1.0);
    this.el?.setAttribute?.("data-colorblind-mode", cbMode);
    this.el?.setAttribute?.("data-reduced-motion-scale", motionScale.toFixed(1));

    const pPct = Math.max(0, Math.min(100, (s.playerHP / Math.max(1, s.playerMaxHP)) * 100));
    const tPct = Math.max(0, Math.min(100, (s.titanHP / Math.max(1, s.titanMaxHP)) * 100));

    // Preserve orange damage-drain trail for 130ms when HP drops, then CSS transitions smoothly!
    this.nodes.playerFill.style.width = `${pPct.toFixed(1)}%`;
    this.nodes.playerFill.setAttribute("data-hp-color", cbPal.playerHp);
    this.nodes.playerFill.style.background =
      cbMode === "NONE"
        ? ""
        : `linear-gradient(180deg, ${cbPal.playerHpHi} 0%, ${cbPal.playerHp} 52%, ${cbPal.playerHpLo} 100%)`;
    this.nodes.playerNum.textContent = `${Math.max(0, Math.ceil(s.playerHP))}`;
    if (pPct >= this._ghostPlayerPct) {
      this._ghostPlayerPct = pPct;
      this.nodes.playerGhost.style.width = `${pPct.toFixed(1)}%`;
    } else {
      this._ghostPlayerPct = pPct;
      if (this._pGhostTimer) clearTimeout(this._pGhostTimer);
      this._pGhostTimer = setTimeout(() => {
        if (this.nodes?.playerGhost) this.nodes.playerGhost.style.width = `${this._ghostPlayerPct.toFixed(1)}%`;
      }, 130);
    }

    this.nodes.titanFill.style.width = `${tPct.toFixed(1)}%`;
    this.nodes.titanFill.setAttribute("data-hp-color", cbPal.enemyHp);
    this.nodes.titanFill.style.background =
      cbMode === "NONE"
        ? ""
        : `linear-gradient(180deg, ${cbPal.enemyHpHi} 0%, ${cbPal.enemyHp} 52%, ${cbPal.enemyHpLo} 100%)`;
    this.nodes.titanNum.textContent = `${Math.max(0, Math.ceil(s.titanHP))}`;
    const titanRatio = s.titanMaxHP > 0 ? s.titanHP / s.titanMaxHP : 1.0;
    const isBossEnraged = Boolean(s.bossEnraged || (s.titanHP > 0 && titanRatio < 0.35));
    this.nodes.titanTrack?.classList.toggle("is-boss-enraged", isBossEnraged);
    this.nodes.titanFill?.classList.toggle("is-boss-enraged", isBossEnraged);
    this.nodes.titanWing?.classList.toggle("is-boss-enraged", isBossEnraged);
    if (tPct >= this._ghostTitanPct) {
      this._ghostTitanPct = tPct;
      this.nodes.titanGhost.style.width = `${tPct.toFixed(1)}%`;
    } else {
      this._ghostTitanPct = tPct;
      if (this._tGhostTimer) clearTimeout(this._tGhostTimer);
      this._tGhostTimer = setTimeout(() => {
        if (this.nodes?.titanGhost) this.nodes.titanGhost.style.width = `${this._ghostTitanPct.toFixed(1)}%`;
      }, 130);
    }

    const chips = [`<span class="ib-elem-chip" style="border-color:var(--ib-bevel-gold);color:var(--ib-gold-bright);">${escapeHtml(s.titanName)} LVL ${s.titanLevel}</span>`];
    if (s.titanAttackElement) {
      chips.push(`<span class="ib-elem-chip" style="border-color:#ff8438;color:#ffb482;">ATK: ${escapeHtml(s.titanAttackElement)}</span>`);
    }
    for (const r of s.titanResistances || []) {
      chips.push(`<span class="ib-elem-chip" style="border-color:#5ad8ff;color:#9ee8ff;">RES: ${escapeHtml(r)}</span>`);
    }
    for (const im of s.titanImmunities || []) {
      chips.push(`<span class="ib-elem-chip" style="border-color:#ff5c5c;color:#ff9e9e;">IMMUNE: ${escapeHtml(im)}</span>`);
    }
    this.nodes.titanMeta.innerHTML = chips.join("");

    // Sapphire-Blue Circular Glass Super & Magic Orbs
    const supPct = Math.max(0, Math.min(100, s.superPct));
    this.nodes.superBtn.classList.toggle("is-ready", supPct >= 99.5);
    this.nodes.superBtn.style.background = `linear-gradient(0deg, #1b6eff ${supPct}%, #081224 ${supPct}%)`;

    this.nodes.magicBtn.style.display = s.hasMagicRing ? "grid" : "none";
    const magPct = Math.max(0, Math.min(100, Number(s.magicPct ?? 100)));
    const isMagReady = Boolean(s.hasMagicRing && magPct >= 99.5);
    this.nodes.magicBtn.classList.toggle("is-ready", isMagReady);
    this.nodes.magicBtn.classList.toggle("is-cooling", Boolean(s.hasMagicRing && !isMagReady));
    const sweepDeg = Math.round((magPct / 100) * 360);
    this.nodes.magicBtn.style.background = isMagReady
      ? "radial-gradient(circle at 35% 28%, #68c8ff 0%, #1c6eff 58%, #0a2d78 100%)"
      : `conic-gradient(from 0deg, #2478ff 0deg ${sweepDeg}deg, #081224 ${sweepDeg}deg 360deg)`;
    if (this.nodes.magicCdArc) {
      const dashOffset = isMagReady ? "0" : ((1 - magPct / 100) * 150.8).toFixed(1);
      this.nodes.magicCdArc.setAttribute("stroke-dashoffset", dashOffset);
    }
    if (this.nodes.magicCdSec) {
      const ringItem = s.equippedRingId
        ? (ITEMS_BY_ID?.get?.(s.equippedRingId) || ITEMS_BY_ID?.[s.equippedRingId] || null)
        : null;
      const totalCdSec = Number(s.magicCooldownTotalSec || ringItem?.cooldownSec || ringItem?.cooldown || 12.0);
      const remSec =
        s.magicCooldownRemainingSec !== undefined && s.magicCooldownRemainingSec !== null
          ? Math.max(0, Number(s.magicCooldownRemainingSec))
          : Math.max(0, (1 - magPct / 100) * totalCdSec);
      this.nodes.magicCdSec.textContent = isMagReady
        ? "READY"
        : remSec >= 10
          ? `${Math.ceil(remSec)}s`
          : `${Math.max(0.1, remSec).toFixed(1)}s`;
    }

    const shieldVal = Math.max(0, Number(s.shieldHP) || 0);
    const maxShieldVal = Math.max(1, Number(s.maxShieldHP) || 1);
    const shieldRatio = shieldVal / maxShieldVal;
    const isShieldBroken = Boolean(s.shieldBroken || shieldVal <= 0);
    const isCriticalFracture = !isShieldBroken && shieldRatio < 0.25;
    this.nodes.shieldNum.textContent = `${Math.max(0, Math.ceil(shieldVal))}`;
    this.nodes.shieldBtn.classList.toggle("is-blocking", Boolean(s.isBlocking));
    this.nodes.shieldBtn.classList.toggle("is-broken", isShieldBroken);
    this.nodes.shieldBtn.classList.toggle("is-critical-fracture", isCriticalFracture);

    // V3.1 Magic Cast Clearance: hide bottom Shield & Dodge controls during rune drawing (step_246_shot_2!)
    const isCasting = Boolean(s.runeCanvasActive);
    this.el.classList.toggle("is-magic-casting", isCasting);
    for (const ctrl of [this.nodes.shieldBtn, this.nodes.dodgeLeft, this.nodes.dodgeRight]) {
      ctrl.style.opacity = isCasting ? "0" : "";
      ctrl.style.pointerEvents = isCasting ? "none" : "";
    }

    this._syncInputModeBadges();
    this._renderContextualWidgets();
    this._renderCoachingPrompt();
    this._renderRuneCanvas();
    this._renderPauseModal();
  }

  setInputMode(mode = "TOUCH") {
    const raw = String(mode || "TOUCH").trim().toUpperCase();
    const norm = raw === "GAMEPAD" ? "GAMEPAD" : raw === "KEYBOARD" ? "KEYBOARD" : "TOUCH";
    this.state.inputMode = norm;
    if (this.el) {
      this.el.setAttribute("data-input-mode", norm);
      this._syncInputModeBadges();
      if (!this.el.classList.contains("is-hidden")) {
        this._renderCoachingPrompt();
      }
    }
    return norm;
  }

  getInputMode() {
    return this.state.inputMode || "TOUCH";
  }

  _syncInputModeBadges() {
    if (!this.nodes) return;
    const mode = HUD_INPUT_BADGES[this.state.inputMode] ? this.state.inputMode : "TOUCH";
    const map = HUD_INPUT_BADGES[mode];
    this.el?.setAttribute?.("data-input-mode", mode);
    if (this.nodes.badgeDodgeLeft) this.nodes.badgeDodgeLeft.textContent = map.dodgeLeft;
    if (this.nodes.badgeDodgeRight) this.nodes.badgeDodgeRight.textContent = map.dodgeRight;
    if (this.nodes.badgeShield) this.nodes.badgeShield.textContent = map.shield;
    if (this.nodes.badgeSuper) this.nodes.badgeSuper.textContent = map.super;
    if (this.nodes.badgeMagic) this.nodes.badgeMagic.textContent = map.magic;
  }

  isCoachingSkillEligible(skillKey) {
    if (!this.state.coachingHintsEnabled) return false;
    if (Number(this.state.bloodline ?? 1) !== 1) return false;
    const norm = String(skillKey || "").trim().toUpperCase();
    if (!TUTORIAL_COACHING_PROMPTS_BY_MODE.TOUCH[norm]) return false;
    const demos = Number(this.state.coachingDemonstrations?.[norm] || 0);
    return demos < COACHING_RETIRE_DEMO_COUNT;
  }

  recordCoachingDemonstration(skillKey, delta = 1) {
    const norm = String(skillKey || "").trim().toUpperCase();
    if (!TUTORIAL_COACHING_PROMPTS_BY_MODE.TOUCH[norm]) return 0;
    if (!this.state.coachingDemonstrations) {
      this.state.coachingDemonstrations = { PARRY: 0, DODGE: 0, BLOCK: 0, STAB: 0, MAGIC: 0, SUPER: 0 };
    }
    const nextCount = Math.max(0, Number(this.state.coachingDemonstrations[norm] || 0) + Math.max(0, Number(delta) || 0));
    this.state.coachingDemonstrations[norm] = nextCount;
    if (this.el && !this.el.classList.contains("is-hidden")) {
      this._renderCoachingPrompt();
    }
    return nextCount;
  }

  showCoachingPrompt(skillKey = null) {
    const norm = skillKey ? String(skillKey).trim().toUpperCase() : null;
    this.state.activeCoachingSkill = norm && TUTORIAL_COACHING_PROMPTS_BY_MODE.TOUCH[norm] ? norm : null;
    if (this.el && !this.el.classList.contains("is-hidden")) {
      this._renderCoachingPrompt();
    }
    return this.isCoachingSkillEligible(this.state.activeCoachingSkill);
  }

  _resolveCurrentCoachingSkill() {
    if (!this.state.coachingHintsEnabled || Number(this.state.bloodline ?? 1) !== 1) {
      return null;
    }
    if (this.state.activeCoachingSkill && this.isCoachingSkillEligible(this.state.activeCoachingSkill)) {
      return this.state.activeCoachingSkill;
    }
    if (this.state.runeCanvasActive && this.isCoachingSkillEligible("MAGIC")) {
      return "MAGIC";
    }
    if (this.state.stabReticle && this.isCoachingSkillEligible("STAB")) {
      return "STAB";
    }
    return null;
  }

  _renderCoachingPrompt() {
    if (!this.nodes?.fxLayer) return;
    const existing = this.nodes.fxLayer.querySelector("[data-coaching-prompt]");
    if (existing) existing.remove();

    const skillKey = this._resolveCurrentCoachingSkill();
    if (!skillKey) return;

    const mode = TUTORIAL_COACHING_PROMPTS_BY_MODE[this.state.inputMode] ? this.state.inputMode : "TOUCH";
    const promptText =
      TUTORIAL_COACHING_PROMPTS_BY_MODE[mode]?.[skillKey] ||
      TUTORIAL_COACHING_PROMPTS[skillKey] ||
      "";

    const doc = this.el.ownerDocument;
    const pill = doc.createElement("div");
    pill.className = "ib-coaching-prompt-pill";
    pill.setAttribute("data-coaching-prompt", skillKey);
    pill.setAttribute("data-coaching-mode", mode);
    pill.textContent = promptText;
    this.nodes.fxLayer.appendChild(pill);
  }

  _renderContextualWidgets() {
    const doc = this.el.ownerDocument;
    this.nodes.contextualLayer.innerHTML = "";

    if (this.state.stabReticle) {
      const sr = this.state.stabReticle;
      const cbPal = resolveColorblindPalette(this.state.colorblindMode);
      const stab = doc.createElement("div");
      stab.className = "ib-stab-reticle";
      stab.setAttribute("data-stab-ring-color", cbPal.stabRing);
      stab.style.setProperty?.("--ib-stab-ring-color", cbPal.stabRing);
      stab.style.left = `${Math.round((sr.screenX ?? 0.54) * 100)}%`;
      stab.style.top = `${Math.round((sr.screenY ?? 0.48) * 100)}%`;
      const scale = 0.55 + 0.55 * Math.max(0, Math.min(1, sr.remainingPct ?? 1));
      stab.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(2)})`;
      stab.innerHTML = `<div class="ib-stab-bullseye"></div>`;
      stab.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        this.audio?.playSFX?.("stab_pierce");
        this.onAction("TAP_STAB_RETICLE", { id: sr.id });
      });
      this.nodes.contextualLayer.appendChild(stab);
    }

    const hasClash =
      (this.state.clashBalance !== null && this.state.clashBalance !== undefined) ||
      (this.state.clashMeter !== null && this.state.clashMeter !== undefined);
    if (hasClash) {
      const rawBalance =
        this.state.clashBalance !== null && this.state.clashBalance !== undefined
          ? Number(this.state.clashBalance)
          : (this.state.clashMeter !== null && this.state.clashMeter !== undefined
              ? Number(this.state.clashMeter)
              : 0.5);
      const balance = Number.isFinite(rawBalance) ? Math.max(0, Math.min(1, rawBalance)) : 0.5;
      const sirisPct = (balance * 100).toFixed(1);
      const titanPct = ((1 - balance) * 100).toFixed(1);

      const clash = doc.createElement("div");
      clash.className = "ib-clash-widget";
      clash.innerHTML = `
        <div class="ib-clash-medallion">
          <div class="ib-clash-pulse-ring"></div>
          <div class="ib-clash-core">
            <svg viewBox="0 0 28 22" width="24" height="19" fill="none" stroke="#ffe596" stroke-width="2.2" stroke-linecap="round">
              <line x1="5" y1="18" x2="23" y2="3" /><line x1="23" y1="18" x2="5" y2="3" />
            </svg>
            <div class="ib-clash-tap-label">TAP!</div>
          </div>
        </div>
        <div class="ib-clash-tug-plate">
          <div class="ib-clash-tug-header">
            <span class="ib-clash-side-siris">SIRIS</span>
            <span class="ib-clash-side-pct">CLASH ${Math.round(balance * 100)}%</span>
            <span class="ib-clash-side-titan">TITAN</span>
          </div>
          <div class="ib-clash-tug-track">
            <div class="ib-clash-siris-fill" style="width:${sirisPct}%;"></div>
            <div class="ib-clash-titan-fill" style="width:${titanPct}%;"></div>
            <div class="ib-clash-fulcrum" style="left:${sirisPct}%;"></div>
          </div>
        </div>
      `;
      let pointerDownFired = false;
      const fireClashTap = (e) => {
        e?.stopPropagation?.();
        this.audio?.playSFX?.("clash_lock_tick", { pitchScale: 0.9 + balance * 0.35 });
        this.onAction("TAP_SWORD_CLASH", { clashBalance: balance });
      };
      clash.addEventListener("pointerdown", (e) => {
        pointerDownFired = true;
        queueMicrotask(() => {
          pointerDownFired = false;
        });
        fireClashTap(e);
      });
      clash.addEventListener("click", (e) => {
        if (pointerDownFired) return;
        fireClashTap(e);
      });
      this.nodes.contextualLayer.appendChild(clash);
    }
  }

  _renderRuneCanvas() {
    const doc = this.el.ownerDocument;
    if (!this.state.runeCanvasActive) {
      this.nodes.runeHost.innerHTML = "";
      this._runeStrokes = [];
      this._runeTimerFillEl = null;
      return;
    }
    if (this.nodes.runeHost.firstChild) {
      if (this._runeTimerFillEl) {
        const remPct = Math.max(0, Math.min(100, (this.state.runeRemainingPct ?? 1.0) * 100));
        this._runeTimerFillEl.style.width = `${remPct.toFixed(1)}%`;
      }
      return;
    }

    const overlay = doc.createElement("div");
    overlay.className = "ib-rune-overlay";

    // Top-Center Slow-Mo Magic Cast-Time Countdown Bar
    const timerWrap = doc.createElement("div");
    timerWrap.className = "ib-rune-timer-wrap";
    const initPct = Math.max(0, Math.min(100, (this.state.runeRemainingPct ?? 1.0) * 100));
    timerWrap.innerHTML = `
      <div class="ib-rune-timer-label">DRAW MAGIC RUNE</div>
      <div class="ib-rune-timer-track">
        <div class="ib-rune-timer-fill" data-rune-timer-fill style="width:${initPct.toFixed(1)}%;"></div>
      </div>
    `;
    this._runeTimerFillEl = timerWrap.querySelector("[data-rune-timer-fill]");

    // Cycle 14: Subtle Golden-Cyan Watermarked Rune Tracing Guide (`opacity: 0.28`) behind `.ib-rune-draw-canvas`
    const resolvedSpells = this._resolveEquippedRingSpells();
    const primarySp = resolvedSpells[0] || { spellId: "fire", tier: 1 };
    const primaryKey = String(primarySp.spellId || primarySp.spell || primarySp.id || "fire").toLowerCase();
    const primaryGlyph = SPELL_GLYPH_LABELS[primaryKey] || SPELL_GLYPH_LABELS.fire;
    const [sx, sy] = primaryGlyph.startPt || [100, 28];

    const watermark = doc.createElement("div");
    watermark.className = "ib-rune-watermark-guide";
    watermark.setAttribute("data-rune-watermark", primaryKey);
    watermark.style.opacity = "0.28";

    const altSpellsText =
      resolvedSpells.length > 1
        ? resolvedSpells
            .slice(1)
            .map((sp) => {
              const k = String(sp.spellId || sp.spell || sp.id || "fire").toLowerCase();
              const gl = SPELL_GLYPH_LABELS[k];
              return gl ? `${gl.name} (${gl.symbol})` : k.toUpperCase();
            })
            .join(" • ")
        : "";

    watermark.innerHTML = `
      <svg class="ib-rune-watermark-svg" data-rune-watermark-svg viewBox="0 0 200 200" fill="none" aria-hidden="true">
        <path d="${primaryGlyph.watermarkPath}" stroke="#eec462" stroke-width="14" stroke-linecap="round" stroke-linejoin="round" opacity="0.45" />
        <path d="${primaryGlyph.watermarkPath}" stroke="#9eeeff" stroke-width="5.5" stroke-dasharray="10 8" stroke-linecap="round" stroke-linejoin="round" />
        <circle cx="${sx}" cy="${sy}" r="7.5" fill="#ffe484" stroke="#6be4ff" stroke-width="2.5" />
        <path d="${primaryGlyph.arrowPath}" stroke="#ffe484" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      <div class="ib-rune-watermark-label" data-rune-watermark-label>TRACE RUNE: ${escapeHtml(primaryGlyph.spellTitle)}</div>
      <div class="ib-rune-watermark-sub">${escapeHtml(primaryGlyph.traceHint)}${
        altSpellsText ? ` • ALT: ${escapeHtml(altSpellsText)}` : ""
      }</div>
    `;

    const canvas = doc.createElement("canvas");
    canvas.className = "ib-rune-draw-canvas";
    canvas.width = 960;
    canvas.height = 640;

    // Bottom-row glowing neon-blue Ring Spell Rune Guides (`U HEAL 2`, `O FIRE 2`, `X POISON 2` — step_246_shot_2!)
    const guides = doc.createElement("div");
    guides.className = "ib-rune-guides-bottom";
    guides.innerHTML = resolvedSpells
      .map((sp) => {
        const key = String(sp.spellId || sp.spell || sp.id || "fire").toLowerCase();
        const tier = sp.tier ?? sp.level ?? "";
        const g = SPELL_GLYPH_LABELS[key] || { symbol: "?", name: key.toUpperCase(), svgPath: "M 18 34 L 50 34" };
        const label = tier ? `${g.name} ${tier}` : g.name;
        return `
          <div class="ib-rune-guide-item">
            <svg class="ib-rune-guide-svg" viewBox="0 0 68 68" fill="none">
              <path d="${g.svgPath}" stroke="#44b4ff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" opacity="0.65"/>
              <path d="${g.svgPath}" stroke="#e8f8ff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            <div class="ib-rune-guide-caption">${escapeHtml(label)}</div>
          </div>
        `;
      })
      .join("");

    overlay.append(timerWrap, watermark, canvas, guides);
    this.nodes.runeHost.appendChild(overlay);
    this._bindRuneCanvasInput(canvas);
  }

  _bindRuneCanvasInput(canvas) {
    this._runeStrokes = [];
    const ctx2d = typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;

    const toNormPt = (e) => {
      const rect = canvas.getBoundingClientRect?.() || { left: 0, top: 0, width: 960, height: 640 };
      const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 960;
      const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 640;
      return { x, y };
    };

    const redraw = () => {
      if (!ctx2d) return;
      ctx2d.clearRect(0, 0, canvas.width, canvas.height);
      ctx2d.lineCap = "round";
      ctx2d.lineJoin = "round";
      for (const stroke of this._runeStrokes) {
        if (stroke.length < 2) continue;
        ctx2d.strokeStyle = "rgba(56, 178, 255, 0.68)";
        ctx2d.lineWidth = 22;
        ctx2d.beginPath();
        ctx2d.moveTo(stroke[0].x, stroke[0].y);
        for (let i = 1; i < stroke.length; i++) ctx2d.lineTo(stroke[i].x, stroke[i].y);
        ctx2d.stroke();

        ctx2d.strokeStyle = "#f4fcff";
        ctx2d.lineWidth = 7;
        ctx2d.stroke();
      }
    };

    canvas.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      if (this._multiStrokeTimer) clearTimeout(this._multiStrokeTimer);
      this._currentStroke = [toNormPt(e)];
      this._runeStrokes.push(this._currentStroke);
      redraw();
    });

    canvas.addEventListener("pointermove", (e) => {
      if (!this._currentStroke) return;
      this._currentStroke.push(toNormPt(e));
      redraw();
    });

    const finishStroke = () => {
      if (!this._currentStroke) return;
      this._currentStroke = null;
      this._multiStrokeTimer = setTimeout(() => {
        const strokesCopy = this._runeStrokes.slice();
        this._runeStrokes = [];
        this.onAction("SUBMIT_MAGIC_RUNE_STROKES", { strokes: strokesCopy });
      }, 320);
    };

    canvas.addEventListener("pointerup", finishStroke);
    canvas.addEventListener("pointercancel", finishStroke);
  }

  _renderPauseModal() {
    const doc = this.el.ownerDocument;
    this.nodes.pauseHost.innerHTML = "";
    if (!this.pauseModalOpen) return;

    const cbMode = normalizeColorblindMode(this.state.colorblindMode);
    const motionStr = normalizeReducedMotionScale(this.state.reducedMotionScale, 1.0).toFixed(1);
    const subSize = normalizeSubtitleSize(this.state.subtitleSize);

    const modal = doc.createElement("div");
    modal.className = "ib-modal-backdrop";
    modal.style.zIndex = "40";
    modal.innerHTML = `
      <div class="ib-panel ib-panel-gold ib-modal-card" style="max-width:650px;">
        <div style="display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
          <div style="font-family:var(--ib-font-display);font-weight:900;font-size:1.1rem;color:var(--ib-gold-bright);letter-spacing:0.08em;">
            COMBAT PAUSED
          </div>
          <div style="font-size:0.7rem;color:var(--ib-text-silver);">
            Equipment swapping &amp; Potions are locked during active duels.
          </div>
        </div>
        <div class="ib-settings-grid">
          <label class="ib-settings-row">
            <span>MUSIC VOLUME</span>
            <input type="range" min="0" max="1" step="0.05" value="${this.state.musicVolume}" data-opt-music />
          </label>
          <label class="ib-settings-row">
            <span>FX VOLUME</span>
            <input type="range" min="0" max="1" step="0.05" value="${this.state.sfxVolume}" data-opt-sfx />
          </label>
          <label class="ib-settings-row">
            <span>DODGE SIZE (${this.state.dodgeScale.toFixed(2)}x)</span>
            <input type="range" min="0.75" max="1.50" step="0.05" value="${this.state.dodgeScale}" data-opt-dodge style="width:140px;" />
          </label>
          <label class="ib-settings-row">
            <span>COACHING HINTS (BL1)</span>
            <input type="checkbox" ${this.state.coachingHintsEnabled ? "checked" : ""} data-opt-coaching />
          </label>
          <label class="ib-settings-row">
            <span>COLORBLIND HUD</span>
            <select data-opt-colorblind class="ib-opt-select">
              <option value="NONE" ${cbMode === "NONE" ? "selected" : ""}>Off (Default)</option>
              <option value="DEUTERANOPIA" ${cbMode === "DEUTERANOPIA" ? "selected" : ""}>Deuteranopia</option>
              <option value="PROTANOPIA" ${cbMode === "PROTANOPIA" ? "selected" : ""}>Protanopia</option>
              <option value="TRITANOPIA" ${cbMode === "TRITANOPIA" ? "selected" : ""}>Tritanopia</option>
            </select>
          </label>
          <label class="ib-settings-row">
            <span>CAMERA MOTION</span>
            <select data-opt-reduced-motion class="ib-opt-select">
              <option value="1.0" ${motionStr === "1.0" ? "selected" : ""}>100% (Full)</option>
              <option value="0.5" ${motionStr === "0.5" ? "selected" : ""}>50% (Reduced)</option>
              <option value="0.0" ${motionStr === "0.0" ? "selected" : ""}>0% (Off)</option>
            </select>
          </label>
          <label class="ib-settings-row" style="grid-column: 1 / -1;">
            <span>SUBTITLE SIZE</span>
            <select data-opt-subtitle-size class="ib-opt-select">
              <option value="STANDARD" ${subSize === "STANDARD" ? "selected" : ""}>Standard (100%)</option>
              <option value="LARGE" ${subSize === "LARGE" ? "selected" : ""}>Large (125%)</option>
            </select>
          </label>
        </div>
        <div class="ib-controls-ref-card" data-controls-ref>
          <div class="ib-controls-ref-header">
            <span>TOUCH &amp; MAC CONTROLS REFERENCE</span>
            <span style="color:var(--ib-shield-soft);font-size:0.62rem;">ESC TO RESUME</span>
          </div>
          <div class="ib-controls-ref-cols">
            <div class="ib-controls-col is-touch">
              <div class="ib-controls-col-title">iPhone Touch</div>
              <div class="ib-control-pair"><span class="ib-kbd">8-Way Swipe</span><span class="ib-control-action">Slash &amp; Parry</span></div>
              <div class="ib-control-pair"><span class="ib-kbd">Hold &lt; / &gt;</span><span class="ib-control-action">Dodge Left / Right</span></div>
              <div class="ib-control-pair"><span class="ib-kbd">Hold Shield</span><span class="ib-control-action">Center Shield Block</span></div>
              <div class="ib-control-pair"><span class="ib-kbd">Tap /// • ✶</span><span class="ib-control-action">Super • Draw Rune</span></div>
              <div class="ib-control-pair"><span class="ib-kbd">Tap Ring • Drag</span><span class="ib-control-action">Stab/Clash • Pan/Turn</span></div>
            </div>
            <div class="ib-controls-col is-mac">
              <div class="ib-controls-col-title">Mac Keyboard &amp; Trackpad</div>
              <div class="ib-control-pair"><span class="ib-kbd">Left-Drag</span><span class="ib-control-action">8-Way Slash/Parry</span></div>
              <div class="ib-control-pair"><span class="ib-kbd-group"><span class="ib-kbd">A</span><span class="ib-kbd">D</span></span><span class="ib-control-action">Dodge Left / Right</span></div>
              <div class="ib-control-pair"><span class="ib-kbd-group"><span class="ib-kbd">Shift</span><span class="ib-kbd">Right-Click</span></span><span class="ib-control-action">Hold Block</span></div>
              <div class="ib-control-pair"><span class="ib-kbd-group"><span class="ib-kbd">Space</span><span class="ib-kbd">E</span></span><span class="ib-control-action">Super/Stab/Clash • Magic</span></div>
              <div class="ib-control-pair"><span class="ib-kbd">Two-Finger Scroll</span><span class="ib-control-action">Pan / Turntable</span></div>
            </div>
          </div>
        </div>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
          <button class="ib-btn ib-btn-gold" style="padding:7px 16px;font-size:0.78rem;" data-resume>RESUME DUEL</button>
          <button class="ib-btn" style="padding:7px 16px;font-size:0.78rem;" data-title>EXIT TO TITLE</button>
        </div>
      </div>
    `;

    modal.querySelector("[data-opt-music]")?.addEventListener("input", (e) => {
      const v = Number(e.target.value);
      this.state.musicVolume = v;
      this.audio?.setMusicVolume?.(v);
      this.onAction("SET_MUSIC_VOLUME", { value: v });
    });
    modal.querySelector("[data-opt-sfx]")?.addEventListener("input", (e) => {
      const v = Number(e.target.value);
      this.state.sfxVolume = v;
      this.audio?.setSFXVolume?.(v);
      this.onAction("SET_SFX_VOLUME", { value: v });
    });
    modal.querySelector("[data-opt-dodge]")?.addEventListener("input", (e) => {
      const v = Number(e.target.value);
      this.update({ dodgeScale: v });
      this.onAction("SET_DODGE_BUTTON_SCALE", { value: v });
    });
    modal.querySelector("[data-opt-coaching]")?.addEventListener("change", (e) => {
      const enabled = e?.target?.checked !== undefined ? Boolean(e.target.checked) : !this.state.coachingHintsEnabled;
      this.update({ coachingHintsEnabled: enabled });
      this.onAction("SET_COACHING_HINTS", { enabled });
    });
    modal.querySelector("[data-opt-colorblind]")?.addEventListener("change", (e) => {
      const colorblindMode = normalizeColorblindMode(e?.target?.value);
      this.audio?.playSFX?.("ui_tap");
      this.update({ colorblindMode });
      this.onAction("SET_ACCESSIBILITY_OPTIONS", { colorblindMode });
    });
    modal.querySelector("[data-opt-reduced-motion]")?.addEventListener("change", (e) => {
      const reducedMotionScale = normalizeReducedMotionScale(e?.target?.value, 1.0);
      this.audio?.playSFX?.("ui_tap");
      this.update({ reducedMotionScale });
      this.onAction("SET_ACCESSIBILITY_OPTIONS", { reducedMotionScale });
    });
    modal.querySelector("[data-opt-subtitle-size]")?.addEventListener("change", (e) => {
      const subtitleSize = normalizeSubtitleSize(e?.target?.value);
      this.audio?.playSFX?.("ui_tap");
      this.update({ subtitleSize });
      this.onAction("SET_ACCESSIBILITY_OPTIONS", { subtitleSize });
    });
    modal.querySelector("[data-resume]")?.addEventListener("click", () => {
      this.pauseModalOpen = false;
      this.audio?.playSFX?.("ui_tap");
      this.onAction("RESUME_COMBAT", {});
      this._syncDOM();
    });
    modal.querySelector("[data-title]")?.addEventListener("click", () => {
      this.pauseModalOpen = false;
      this.audio?.playSFX?.("ui_tap");
      this.onAction("RETURN_TO_TITLE", {});
    });

    this.nodes.pauseHost.appendChild(modal);
  }

  _resolveEquippedRingSpells() {
    const s = this.state;
    const eqRing = s.equippedRingId
      ? (ITEMS_BY_ID?.get?.(s.equippedRingId) || ITEMS_BY_ID?.[s.equippedRingId] || null)
      : null;
    if (eqRing?.spells?.length) {
      return eqRing.spells;
    }
    const raw = s.equippedRingSpells?.length ? s.equippedRingSpells : ["fire"];
    if (typeof raw[0] === "object" && raw[0] !== null) return raw;
    const ids = raw.map((x) => String(x).toLowerCase());
    const sig = ids.slice().sort().join(",");
    const matchedRing = (ALL_ITEMS || []).find((it) => {
      if ((it.category || it.type || it.slot) !== "ring" || !it.spells?.length) return false;
      const rSig = it.spells.map((sp) => String(sp.spellId || sp.spell || sp.id).toLowerCase()).sort().join(",");
      return rSig === sig;
    });
    if (matchedRing) return matchedRing.spells;
    return ids.map((spellId) => ({ spellId, tier: 1 }));
  }

  destroy() {
    if (this._multiStrokeTimer) clearTimeout(this._multiStrokeTimer);
    if (this._pGhostTimer) clearTimeout(this._pGhostTimer);
    if (this._tGhostTimer) clearTimeout(this._tGhostTimer);
    if (this._holdCleanups) {
      for (const fn of this._holdCleanups) fn();
      this._holdCleanups = [];
    }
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
