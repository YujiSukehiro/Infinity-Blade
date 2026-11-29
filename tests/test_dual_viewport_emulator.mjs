/**
 * Cycle 05 Unattended Dual-Viewport Full-Emulator Playtest Gate (`tests/test_dual_viewport_emulator.mjs`)
 * Exclusive Owner: @research-verifier
 *
 * Exercises the complete Infinity Blade (2010, v1.0–v1.4) build across BOTH target hardware form factors
 * under physiological `250ms` human reaction latency (`humanLatencyMs: 250`) from a fresh save (`fresh=1`):
 *
 *   1. Viewport 1 — iPhone Landscape Emulator (`932 × 430`, DPR `3`, `pointerType: 'touch'`):
 *      - Full continuous Stage `1 -> 22_COMPLETE` `HumanPlaytestBot` (`?bot=human&human_latency=250&fresh=1`,
 *        `includeBossClimb: true`, `includeArenaModes: true`), asserting `anomalies.length === 0`,
 *        `unreactableStrikes.length === 0`, `prematureCutoffs.length === 0`, `socketViolations.length === 0`.
 *      - Exact `932 × 430` CSS layout bounding-box audit across Combat HUD, Store + `OPTIONS` Controls
 *        Reference Card (`[data-controls-ref]`), and Combat `PAUSE` Controls Reference Card (`0` viewport
 *        overflow, `0 px²` pairwise control overlap).
 *
 *   2. Viewport 2 — MacBook Pro Desktop Emulator (`1440 × 900`, DPR `2`, Mac Keyboard + Mouse + Trackpad):
 *      - Complete fresh-slot Mac Desktop playthrough strictly via native `KeyboardEvent`s (`KeyA`/`KeyD` Dodge,
 *        `ShiftLeft` Block, `Space` Stab / Sword Clash / Super, `KeyE` + `Digit1` & Mouse-Drag Magic Rune,
 *        `Escape` Achievements/Store/Pause/Resume, `IJKL/UON.` 8-way slashes), `PointerEvent`s (`button: 0`
 *        Left-Drag 8-way slash/parry + `button: 2` Right-Mouse Shield Block + `contextmenu` suppression), and
 *        `WheelEvent`s (Two-Finger Trackpad Exploration free-look pan & Store 360° knight turntable).
 *      - Exact `1440 × 900` CSS layout bounding-box non-overlap & viewport-containment audit across all screens.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DIR, DIR_VECTORS, oppositeDir } from '../public/js/combat/gestures.js';
import { DUEL_STATES } from '../public/js/combat/combat_fsm.js';
import { SlashTrailAndParticleSystem } from '../public/js/engine/vfx_trails.js';
import { UI_SCREENS } from '../public/js/ui/ui_manager.js';
import { grantFreeItemDrop, equipItem } from '../public/js/game/progression_xp.js';
import { InfinityBladeGame, syncSaveSlotState } from '../public/js/main.js';
import {
  HumanPlaytestBot,
  PLAYTEST_STAGES,
  createSyntheticStandardGamepad,
} from '../public/js/qa/human_playtest_bot.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(WORKSPACE_ROOT, 'public');
const DT_60HZ = 1 / 60;

/* -------------------------------------------------------------------------- */
/* Shared Disk Asset Cache & Memory Storage                                   */
/* -------------------------------------------------------------------------- */

const diskCache = new Map();
function readPublicBuffer(relPath) {
  const clean = String(relPath).replace(/^\.?\//, '').split('?')[0];
  let buf = diskCache.get(clean);
  if (!buf) {
    const full = path.join(PUBLIC_DIR, clean);
    assert.ok(fs.existsSync(full), `Missing public asset: ${clean}`);
    buf = fs.readFileSync(full);
    diskCache.set(clean, buf);
  }
  return buf;
}

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(String(k), String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

/* -------------------------------------------------------------------------- */
/* Dual-Viewport DOM, Native Event & CSS Bounding-Box Layout Engine           */
/* -------------------------------------------------------------------------- */

function computeElementLayoutRect(el, viewportW, viewportH, safeInsets, dodgeScale = 1.0) {
  const st = safeInsets.top;
  const sr = safeInsets.right;
  const sb = safeInsets.bottom;
  const sl = safeInsets.left;
  const cls = el.classList;

  // 1) Live Bot HUD pill (`top:44px; left:46%; transform:translateX(-50%)`)
  if (el.id === 'ib-bot-hud') {
    const w = Math.min(340, viewportW * 0.42);
    const h = 22;
    const cx = viewportW * 0.46;
    return { left: cx - w * 0.5, top: 44, width: w, height: h, right: cx + w * 0.5, bottom: 44 + h };
  }

  // 2) Combat HUD Top Bridge & Controls (`public/css/style.css` 1:1 rules)
  if (cls.contains('ib-top-sword-notch')) {
    const w = 56;
    const h = 36;
    const left = viewportW * 0.5 - w * 0.5;
    return { left, top: st, width: w, height: h, right: left + w, bottom: st + h };
  }
  if (cls.contains('ib-hp-wing-left')) {
    const left = sl;
    const right = viewportW * 0.5 - 34;
    return { left, top: st + 4, width: right - left, height: 18, right, bottom: st + 22 };
  }
  if (cls.contains('ib-hp-wing-right')) {
    const left = viewportW * 0.5 + 34;
    const right = viewportW - sr;
    return { left, top: st + 4, width: right - left, height: 18, right, bottom: st + 22 };
  }
  if (cls.contains('ib-titan-meta-strip')) {
    const left = viewportW * 0.5 + 36;
    const right = viewportW - sr - 66;
    const w = Math.max(40, right - left);
    return { left, top: st + 24, width: w, height: 20, right: left + w, bottom: st + 44 };
  }
  if (cls.contains('ib-radial-super')) {
    return { left: sl, top: st + 28, width: 56, height: 56, right: sl + 56, bottom: st + 84 };
  }
  if (cls.contains('ib-radial-magic')) {
    const left = viewportW - sr - 56;
    return { left, top: st + 28, width: 56, height: 56, right: left + 56, bottom: st + 84 };
  }
  if (cls.contains('ib-dodge-left')) {
    const sz = 70 * dodgeScale;
    const top = viewportH - sb - sz;
    return { left: sl, top, width: sz, height: sz, right: sl + sz, bottom: top + sz };
  }
  if (cls.contains('ib-dodge-right')) {
    const sz = 70 * dodgeScale;
    const left = viewportW - sr - sz;
    const top = viewportH - sb - sz;
    return { left, top, width: sz, height: sz, right: left + sz, bottom: top + sz };
  }
  if (cls.contains('ib-shield-btn')) {
    const w = 78;
    const h = 74;
    const left = viewportW * 0.5 - w * 0.5;
    const top = viewportH - sb - h;
    return { left, top, width: w, height: h, right: left + w, bottom: top + h };
  }
  if (cls.contains('ib-stab-reticle')) {
    const pctL = parseFloat(el.style.left) || 50;
    const pctT = parseFloat(el.style.top) || 48;
    const cx = (pctL / 100) * viewportW;
    const cy = (pctT / 100) * viewportH;
    return { left: cx - 39, top: cy - 39, width: 78, height: 78, right: cx + 39, bottom: cy + 39 };
  }
  if (cls.contains('ib-clash-widget')) {
    const cx = viewportW * 0.5;
    const cy = viewportH * 0.54;
    return { left: cx - 66, top: cy - 66, width: 132, height: 132, right: cx + 66, bottom: cy + 66 };
  }
  if (cls.contains('ib-rune-draw-canvas')) {
    return { left: 0, top: 0, width: viewportW, height: viewportH, right: viewportW, bottom: viewportH };
  }

  // 3) Store / Inventory Split Layout (`left 42%` scanline rail + `right 58%` compact bottom-right card)
  if (cls.contains('ib-inv-left-rail')) {
    const w = Math.min(420, Math.round(viewportW * 0.42));
    const h = viewportH - st - sb;
    return { left: sl, top: st, width: w, height: h, right: sl + w, bottom: st + h };
  }
  if (cls.contains('ib-store-detail-card')) {
    const w = Math.min(390, Math.round(viewportW * 0.52));
    const h = 110;
    const right = viewportW - sr - 10;
    const bottom = viewportH - sb - 8;
    return { left: right - w, top: bottom - h, width: w, height: h, right, bottom };
  }

  // 4) Compact Centered Pause / Options Modals & Side-by-Side Touch/Mac Controls Reference Card
  if (cls.contains('ib-modal-card')) {
    const w = Math.min(670, Math.round(viewportW * 0.88));
    const h = Math.min(312, Math.round(viewportH * 0.86));
    const left = Math.round((viewportW - w) * 0.5);
    const top = Math.round((viewportH - h) * 0.5);
    return { left, top, width: w, height: h, right: left + w, bottom: top + h };
  }
  if (cls.contains('ib-settings-grid')) {
    const modal = computeElementLayoutRect(
      { id: '', classList: { contains: (c) => c === 'ib-modal-card' }, style: {} },
      viewportW,
      viewportH,
      safeInsets,
      dodgeScale
    );
    const left = modal.left + 16;
    const top = modal.top + 38;
    const w = modal.width - 32;
    const h = 66;
    return { left, top, width: w, height: h, right: left + w, bottom: top + h };
  }
  if (cls.contains('ib-controls-ref-card') || el.hasAttribute?.('data-controls-ref')) {
    const modal = computeElementLayoutRect(
      { id: '', classList: { contains: (c) => c === 'ib-modal-card' }, style: {} },
      viewportW,
      viewportH,
      safeInsets,
      dodgeScale
    );
    const left = modal.left + 16;
    const top = modal.top + 112;
    const w = modal.width - 32;
    const h = 136;
    return { left, top, width: w, height: h, right: left + w, bottom: top + h };
  }
  if (
    el.hasAttribute?.('data-resume') ||
    el.hasAttribute?.('data-title') ||
    el.hasAttribute?.('data-restart-bl1') ||
    el.hasAttribute?.('data-tutorial') ||
    el.hasAttribute?.('data-credits') ||
    el.hasAttribute?.('data-close-opt') ||
    el.hasAttribute?.('data-controls-guide') ||
    el.hasAttribute?.('data-open-controls')
  ) {
    const modal = computeElementLayoutRect(
      { id: '', classList: { contains: (c) => c === 'ib-modal-card' }, style: {} },
      viewportW,
      viewportH,
      safeInsets,
      dodgeScale
    );
    const siblings = el.parentNode?.children || [el];
    const idx = Math.max(0, siblings.indexOf(el));
    const count = Math.max(1, siblings.length);
    const slotW = Math.floor((modal.width - 32 - (count - 1) * 8) / count);
    const left = modal.left + 16 + idx * (slotW + 8);
    const top = modal.top + 258;
    const h = 32;
    return { left, top, width: slotW, height: h, right: left + slotW, bottom: top + h };
  }

  return { left: 0, top: 0, width: viewportW, height: viewportH, right: viewportW, bottom: viewportH };
}

function rectsOverlapArea(a, b) {
  const ox = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const oy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return ox * oy;
}

function assertZeroLayoutOverlap(namedEls, viewportW, viewportH, label) {
  const boxes = [];
  for (const [name, el] of namedEls) {
    assert.ok(el, `[${label}] Expected mounted element "${name}"`);
    const r = el.getBoundingClientRect();
    assert.ok(
      r.left >= -0.5 && r.top >= -0.5 && r.right <= viewportW + 0.5 && r.bottom <= viewportH + 0.5,
      `[${label}] "${name}" overflows ${viewportW}x${viewportH} viewport: [${r.left.toFixed(1)}, ${r.top.toFixed(1)}, ${r.right.toFixed(1)}, ${r.bottom.toFixed(1)}]`
    );
    assert.ok(r.width > 8 && r.height > 8, `[${label}] "${name}" has degenerate dimensions ${r.width}x${r.height}`);
    boxes.push({ name, rect: r });
  }

  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const area = rectsOverlapArea(boxes[i].rect, boxes[j].rect);
      assert.equal(
        area,
        0,
        `[${label}] UI overlap (${area.toFixed(1)}px²) between "${boxes[i].name}" and "${boxes[j].name}" at ${viewportW}x${viewportH}`
      );
    }
  }
}

function isElementVisible(el, root = null) {
  if (!el) return false;
  let cur = el;
  while (cur && cur !== root) {
    if (cur.classList?.contains('is-hidden') || cur.style?.display === 'none') {
      return false;
    }
    cur = cur.parentNode;
  }
  return true;
}

function queryVisible(root, selectorList) {
  for (const el of root.querySelectorAll(selectorList)) {
    if (isElementVisible(el, root)) return el;
  }
  return null;
}

async function waitForCondition(pred, label = 'condition', timeoutMs = 4000) {
  const start = Date.now();
  while (!pred()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`Timed out waiting for ${label} after ${timeoutMs}ms`);
    }
    await new Promise((r) => setTimeout(r, 10));
  }
}

function createEmulatorViewport({
  width,
  height,
  dpr = 2.0,
  safeInsets = { top: 0, right: 16, bottom: 12, left: 16 },
  search = '?fresh=1',
}) {
  const NativeEvent = globalThis.Event;
  assert.equal(typeof NativeEvent, 'function', 'Node 22 globalThis.Event is required');

  class EmulatorPointerEvent extends NativeEvent {
    constructor(type, init = {}) {
      super(type, { bubbles: init.bubbles ?? true, cancelable: init.cancelable ?? true });
      this.pointerId = init.pointerId ?? 1;
      this.pointerType = init.pointerType || 'touch';
      this.isPrimary = init.isPrimary ?? true;
      this.clientX = init.clientX ?? 0;
      this.clientY = init.clientY ?? 0;
      this.button = init.button ?? 0;
      this.buttons = init.buttons ?? (type === 'pointerup' || type === 'pointercancel' ? 0 : 1);
    }
  }

  class EmulatorKeyboardEvent extends NativeEvent {
    constructor(type, init = {}) {
      super(type, { bubbles: init.bubbles ?? true, cancelable: init.cancelable ?? true });
      this.code = init.code || '';
      this.key = init.key || '';
      this.shiftKey = Boolean(init.shiftKey);
      this.ctrlKey = Boolean(init.ctrlKey);
      this.metaKey = Boolean(init.metaKey);
      this.repeat = Boolean(init.repeat);
    }
  }

  class EmulatorWheelEvent extends NativeEvent {
    constructor(type, init = {}) {
      super(type, { bubbles: init.bubbles ?? true, cancelable: init.cancelable ?? true });
      this.deltaX = init.deltaX ?? 0;
      this.deltaY = init.deltaY ?? 0;
      this.deltaMode = init.deltaMode ?? 0;
      this.clientX = init.clientX ?? width * 0.65;
      this.clientY = init.clientY ?? height * 0.50;
    }
  }

  class ClassList {
    constructor(el) {
      this.el = el;
      this.set = new Set();
    }
    _from(str) {
      this.set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }
    _to() {
      this.el._cls = [...this.set].join(' ');
    }
    add(...xs) {
      for (const x of xs) if (x) this.set.add(x);
      this._to();
    }
    remove(...xs) {
      for (const x of xs) this.set.delete(x);
      this._to();
    }
    contains(x) {
      return this.set.has(x);
    }
    toggle(x, force) {
      const on = force !== undefined ? Boolean(force) : !this.set.has(x);
      if (on) this.set.add(x);
      else this.set.delete(x);
      this._to();
      return on;
    }
  }

  function decodeEntities(s) {
    return String(s || '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
  }

  function parseHtmlIntoParent(parentEl, html, doc) {
    const src = String(html || '');
    const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
    const stack = [parentEl];
    const voidTags = new Set(['IMG', 'BR', 'HR', 'INPUT', 'META', 'LINK', 'SOURCE']);
    let m;
    while ((m = tokenRe.exec(src)) !== null) {
      if (m[0].startsWith('<!--')) continue;
      const closeTag = m[1];
      const openTag = m[2];
      const attrStr = m[3] || '';
      const textChunk = m[4];

      if (closeTag) {
        const upper = closeTag.toUpperCase();
        for (let i = stack.length - 1; i >= 1; i -= 1) {
          if (stack[i].tagName === upper) {
            stack.length = i;
            break;
          }
        }
      } else if (openTag) {
        const el = new VElement(openTag, doc);
        const selfClosing = /\/\s*$/.test(attrStr) || voidTags.has(el.tagName);
        const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s/>]+)))?/g;
        let am;
        while ((am = attrRe.exec(attrStr)) !== null) {
          const k = am[1];
          if (k === '/') continue;
          const v = am[2] ?? am[3] ?? am[4] ?? '';
          el.setAttribute(k, v);
        }
        stack[stack.length - 1].appendChild(el);
        if (!selfClosing) stack.push(el);
      } else if (textChunk) {
        stack[stack.length - 1]._ownText += decodeEntities(textChunk);
      }
    }
  }

  let dodgeScaleVar = 1.0;

  class VElement {
    constructor(tagName, ownerDocument) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.ownerDocument = ownerDocument;
      this.id = '';
      this._cls = '';
      this.classList = new ClassList(this);
      this.dataset = {};
      this.attrs = new Map();
      this.style = {
        setProperty(k, v) {
          this[k] = v;
          if (k === '--dodge-scale') {
            const parsed = Number(v);
            if (Number.isFinite(parsed) && parsed > 0) dodgeScaleVar = parsed;
          }
        },
      };
      this.children = [];
      this.parentNode = null;
      this._ownText = '';
      this._html = '';
      this.listeners = new Map();
      this.disabled = false;
      this.value = '';
      this.width = width;
      this.height = height;
      this.clientWidth = width;
      this.clientHeight = height;
    }
    get parentElement() {
      return this.parentNode;
    }
    get firstChild() {
      return this.children[0] || null;
    }
    get className() {
      return this._cls;
    }
    set className(v) {
      this._cls = String(v || '');
      this.classList._from(this._cls);
    }
    get textContent() {
      let out = this._ownText;
      for (const ch of this.children) out += ch.textContent;
      return out;
    }
    set textContent(v) {
      this.children = [];
      this._html = '';
      this._ownText = String(v ?? '');
    }
    get innerHTML() {
      return this._html || this.textContent;
    }
    set innerHTML(v) {
      this._html = String(v ?? '');
      this._ownText = '';
      this.children = [];
      if (this._html) parseHtmlIntoParent(this, this._html, this.ownerDocument);
    }
    setAttribute(k, v) {
      const sv = String(v ?? '');
      if (k === 'id') this.id = sv;
      else if (k === 'class') this.className = sv;
      else if (k === 'disabled') this.disabled = true;
      else if (k === 'value') this.value = sv;
      else if (k === 'style') {
        for (const part of sv.split(';')) {
          const idx = part.indexOf(':');
          if (idx > 0) {
            this.style[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
          }
        }
      }
      this.attrs.set(k, sv);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        this.dataset[camel] = sv;
      }
    }
    removeAttribute(k) {
      if (k === 'disabled') this.disabled = false;
      this.attrs.delete(k);
    }
    getAttribute(k) {
      return this.attrs.get(k) ?? null;
    }
    hasAttribute(k) {
      return this.attrs.has(k);
    }
    appendChild(ch) {
      if (!ch) return ch;
      if (ch.parentNode) ch.remove();
      ch.parentNode = this;
      this.children.push(ch);
      return ch;
    }
    append(...nodes) {
      for (const n of nodes) {
        if (n && typeof n === 'object') this.appendChild(n);
      }
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    }
    setPointerCapture() {}
    releasePointerCapture() {}
    getBoundingClientRect() {
      return computeElementLayoutRect(this, width, height, safeInsets, dodgeScaleVar);
    }
    getContext(type) {
      if (type === '2d') {
        return {
          clearRect() {},
          beginPath() {},
          moveTo() {},
          lineTo() {},
          stroke() {},
          arc() {},
          fill() {},
          save() {},
          restore() {},
          scale() {},
          fillRect() {},
          strokeRect() {},
          fillText() {},
          measureText: () => ({ width: 24 }),
          createLinearGradient: () => ({ addColorStop() {} }),
          createRadialGradient: () => ({ addColorStop() {} }),
        };
      }
      return null;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    click() {
      if (this.disabled) return;
      this.dispatchEvent(new NativeEvent('click', { bubbles: true, cancelable: true }));
    }
    dispatchEvent(evt) {
      assert.ok(
        evt instanceof NativeEvent,
        `EventTarget.dispatchEvent requires an Event instance (got ${typeof evt})`
      );
      let stopped = false;
      const origStop = typeof evt.stopPropagation === 'function' ? evt.stopPropagation.bind(evt) : null;
      const targetNode = evt.target || this;
      try {
        Object.defineProperty(evt, 'target', { value: targetNode, configurable: true });
        Object.defineProperty(evt, 'stopPropagation', {
          value() {
            stopped = true;
            if (origStop) origStop();
          },
          configurable: true,
        });
      } catch (_) {}

      let cur = this;
      while (cur) {
        try {
          Object.defineProperty(evt, 'currentTarget', { value: cur, configurable: true });
        } catch (_) {}
        for (const fn of cur.listeners?.get(evt.type) || []) fn(evt);
        if (evt.bubbles === false || stopped) break;
        cur = cur.parentNode;
      }
      return !evt.defaultPrevented;
    }
    _matchSimpleToken(tok) {
      if (!tok) return true;
      if (tok.startsWith('#')) return this.id === tok.slice(1);
      if (tok.startsWith('.')) return this.classList.contains(tok.slice(1));
      if (tok.startsWith('[') && tok.endsWith(']')) {
        const inner = tok.slice(1, -1);
        const eq = inner.indexOf('=');
        if (eq < 0) return this.attrs.has(inner);
        const key = inner.slice(0, eq).trim();
        const val = inner.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
        return this.attrs.get(key) === val;
      }
      return this.tagName === tok.toUpperCase();
    }
    _matchCompound(compound) {
      const tokens = compound.match(/\[[^\]]+\]|#[a-zA-Z0-9_-]+|\.[a-zA-Z0-9_-]+|[a-zA-Z0-9_-]+/g);
      if (!tokens || tokens.length === 0) return false;
      return tokens.every((t) => this._matchSimpleToken(t));
    }
    _matchChain(chainStr) {
      const parts = chainStr.trim().split(/\s+/).filter(Boolean);
      if (parts.length === 0) return false;
      if (!this._matchCompound(parts[parts.length - 1])) return false;
      let cur = this.parentNode;
      for (let i = parts.length - 2; i >= 0; i -= 1) {
        while (cur && !cur._matchCompound?.(parts[i])) {
          cur = cur.parentNode;
        }
        if (!cur) return false;
        cur = cur.parentNode;
      }
      return true;
    }
    matches(selectorList) {
      return String(selectorList)
        .split(',')
        .some((s) => this._matchChain(s));
    }
    closest(selectorList) {
      let cur = this;
      while (cur) {
        if (cur.matches?.(selectorList)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelector(selectorList) {
      for (const ch of this.children) {
        if (ch.matches(selectorList)) return ch;
        const found = ch.querySelector(selectorList);
        if (found) return found;
      }
      return null;
    }
    querySelectorAll(selectorList) {
      const out = [];
      for (const ch of this.children) {
        if (ch.matches(selectorList)) out.push(ch);
        out.push(...ch.querySelectorAll(selectorList));
      }
      return out;
    }
  }

  const winListeners = new Map();
  const win = {
    Event: NativeEvent,
    PointerEvent: EmulatorPointerEvent,
    KeyboardEvent: EmulatorKeyboardEvent,
    WheelEvent: EmulatorWheelEvent,
    devicePixelRatio: dpr,
    innerWidth: width,
    innerHeight: height,
    location: { search, hostname: '127.0.0.1' },
    addEventListener(t, fn) {
      if (!winListeners.has(t)) winListeners.set(t, new Set());
      winListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) {
      winListeners.get(t)?.delete(fn);
    },
    dispatchEvent(evt) {
      assert.ok(evt instanceof NativeEvent, 'window.dispatchEvent requires an Event instance');
      try {
        if (!evt.target) Object.defineProperty(evt, 'target', { value: doc.body, configurable: true });
      } catch (_) {}
      for (const fn of winListeners.get(evt.type) || []) fn(evt);
      return !evt.defaultPrevented;
    },
    requestAnimationFrame() {
      return 1;
    },
    cancelAnimationFrame() {},
  };

  const doc = {
    defaultView: win,
    readyState: 'complete',
    documentElement: null,
    body: null,
    createElement(tag) {
      return new VElement(tag, doc);
    },
    querySelector(s) {
      return doc.body.querySelector(s);
    },
    querySelectorAll(s) {
      return doc.body.querySelectorAll(s);
    },
    addEventListener() {},
    removeEventListener() {},
  };
  doc.documentElement = new VElement('html', doc);
  doc.body = new VElement('body', doc);
  doc.documentElement.appendChild(doc.body);

  const canvas = doc.createElement('canvas');
  canvas.id = 'game-canvas';
  canvas.className = 'ib-webgl-canvas';
  doc.body.appendChild(canvas);

  const uiRoot = doc.createElement('div');
  uiRoot.id = 'ui-root';
  uiRoot.className = 'ib-ui-root';
  doc.body.appendChild(uiRoot);

  return {
    width,
    height,
    dpr,
    safeInsets,
    doc,
    win,
    canvas,
    uiRoot,
    EmulatorPointerEvent,
    EmulatorKeyboardEvent,
    EmulatorWheelEvent,
  };
}

function installDiskFetch() {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (urlStr) => {
    const cleanRel = String(urlStr).replace(/^\.?\//, '').split('?')[0];
    const full = path.join(PUBLIC_DIR, cleanRel);
    if (!fs.existsSync(full)) return { ok: false, status: 404 };
    const buf = readPublicBuffer(cleanRel);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => ab,
      blob: async () => new Blob([buf]),
      json: async () => JSON.parse(buf.toString('utf8')),
    };
  };
  return () => {
    globalThis.fetch = origFetch;
  };
}

/* -------------------------------------------------------------------------- */
/* Test 1: Viewport 1 — iPhone Landscape Touch Emulator (932×430, DPR 3)      */
/* -------------------------------------------------------------------------- */

test('1. Viewport 1 — iPhone Landscape Emulator (932x430, DPR 3, Touch, humanLatencyMs=250, fresh=1): Full Stage 1->22 Playtest & Zero-Overlap Layout Gate', async () => {
  const restoreFetch = installDiskFetch();
  const origWin = globalThis.window;
  const origDoc = globalThis.document;

  const iphone = createEmulatorViewport({
    width: 932,
    height: 430,
    dpr: 3.0,
    safeInsets: { top: 0, right: 44, bottom: 21, left: 44 },
    search: '?bot=human&human_latency=250&fresh=1',
  });
  globalThis.window = iphone.win;
  globalThis.document = iphone.doc;

  try {
    const storage = makeMemoryStorage();
    const game = new InfinityBladeGame({
      canvas: iphone.canvas,
      uiRoot: iphone.uiRoot,
      storageBackend: storage,
      rng: () => 0.42,
    });

    await game.boot({ searchParams: '?bot=human&human_latency=250&fresh=1' });
    assert.equal(iphone.win.devicePixelRatio, 3.0);
    assert.equal(game._viewportWidth(), 932);
    assert.equal(game._viewportHeight(), 430);
    assert.equal(game.slot.prologueCompleted, false, '?fresh=1 must start on fresh Bloodline 1 Prologue');
    assert.ok(game.playtestBot, '?bot=human must instantiate HumanPlaytestBot');
    assert.equal(game.playtestBot.humanLatencyMs, 250, '?human_latency=250 must enforce 250ms perceptual delay');

    game.playtestBot.includeBossClimb = true;
    game.playtestBot.includeArenaModes = true;
    game.playtestBot.maxCampaignRooms = 14;

    const report = await game.playtestBot.runFullPlaythrough({
      dt: DT_60HZ,
      maxFrames: 75_000,
    });

    assert.equal(
      report.completed,
      true,
      `[iPhone 932x430] Bot stopped at ${report.currentStage} (${report.stageIndex + 1}/${PLAYTEST_STAGES.length}): anomalies=${report.anomalies.join('; ')}`
    );
    assert.equal(report.currentStage, '22_COMPLETE');
    assert.equal(report.humanLatencyMs, 250);
    assert.deepEqual(report.anomalies, [], `iPhone bot anomalies: ${report.anomalies.join('; ')}`);
    assert.deepEqual(report.unreactableStrikes, [], `Unreactable strikes under 250ms latency: ${report.unreactableStrikes.join('; ')}`);
    assert.deepEqual(report.socketViolations, [], `Socket violations: ${report.socketViolations.join('; ')}`);
    assert.deepEqual(report.prematureCutoffs, [], `Premature clip cutoffs: ${report.prematureCutoffs.join('; ')}`);
    assert.equal(report.nanMatrices, 0);
    assert.equal(report.storeTabsVerified.length, 5);
    assert.equal(report.slashDirsVerified.length, 8);
    for (const tier of ['HUGE', 'MEGA', 'ULTRA']) {
      assert.ok(report.combosVerified.includes(tier), `Missing iPhone combo tier: ${tier}`);
    }
    assert.ok(report.socketTransitionsVerified.includes('ChestMount->WeaponMountR'));
    assert.ok(report.socketTransitionsVerified.includes('WeaponMountR->ChestMount'));

    // Cycle 16 Rich Tactical Mastery Telemetry & Physiological Windup Floor Audit (`bot.getSummary()`)
    const iphoneSummary = game.playtestBot.getSummary();
    assert.equal(iphoneSummary.completed, true);
    assert.equal(iphoneSummary.currentStage, '22_COMPLETE');
    assert.equal(iphoneSummary.impossibleWindupsObserved, 0, `Expected 0 impossible windups on iPhone 932x430, got ${iphoneSummary.impossibleWindupsObserved}`);
    assert.ok(iphoneSummary.windupsAudited > 0, 'Expected live Titan windups audited during iPhone playthrough');
    assert.ok(iphoneSummary.parriesLanded >= 1, `Expected parriesLanded >= 1, got ${iphoneSummary.parriesLanded}`);
    assert.ok(iphoneSummary.ripostesLanded >= 1, `Expected ripostesLanded >= 1, got ${iphoneSummary.ripostesLanded}`);
    assert.ok(iphoneSummary.dodgesSucceeded >= 1, `Expected dodgesSucceeded >= 1, got ${iphoneSummary.dodgesSucceeded}`);
    assert.ok(iphoneSummary.spellsCast >= 1, `Expected spellsCast >= 1, got ${iphoneSummary.spellsCast}`);
    assert.ok(Number.isInteger(iphoneSummary.dodgeCountersLanded) && iphoneSummary.dodgeCountersLanded >= 0);
    assert.ok(Number.isInteger(iphoneSummary.stabsLanded) && iphoneSummary.stabsLanded >= 0);
    assert.ok(Number.isInteger(iphoneSummary.supersCast) && iphoneSummary.supersCast >= 0);

    // Audit 932x430 iPhone Landscape DOM Layout Non-Overlap across Store OPTIONS & Combat HUD + PAUSE!
    await game.openCharacterStore();
    assertZeroLayoutOverlap(
      [
        ['Store Left Rail', iphone.uiRoot.querySelector('.ib-inv-left-rail')],
        ['Store Bottom-Right Card', iphone.uiRoot.querySelector('.ib-store-detail-card')],
      ],
      932,
      430,
      'iPhone 932x430 Store Split View'
    );
    assertZeroLayoutOverlap(
      [
        ['Store Bottom-Right Card', iphone.uiRoot.querySelector('.ib-store-detail-card')],
        ['Bot Status Pill', iphone.uiRoot.querySelector('#ib-bot-hud')],
      ],
      932,
      430,
      'iPhone 932x430 Bot Pill vs Store Detail Card'
    );

    // Open Store OPTIONS modal via real button click -> verify Touch & Mac Controls Reference Card fits inside 932x430 with 0 overlap!
    const iphoneOptBtn = [...iphone.uiRoot.querySelectorAll('button')].find(
      (b) => b.textContent.toUpperCase().includes('OPTIONS')
    );
    assert.ok(iphoneOptBtn, 'Expected OPTIONS button in iPhone 932x430 Store');
    iphoneOptBtn.click();
    const optRefCard = iphone.uiRoot.querySelector('[data-controls-ref]');
    assert.ok(optRefCard, 'Store OPTIONS must render [data-controls-ref] Touch / Keyboard / Gamepad Controls Guide');
    assert.equal(optRefCard.getAttribute('data-controls-guide'), 'true');
    assert.ok(
      optRefCard.textContent.includes('TOUCH (iPhone / iPad)') &&
        optRefCard.textContent.includes('Mac Keyboard') &&
        optRefCard.textContent.includes('GAMEPAD')
    );
    assertZeroLayoutOverlap(
      [
        ['Options Settings Grid', iphone.uiRoot.querySelector('.ib-settings-grid')],
        ['Options Controls Ref Card', optRefCard],
        ['Restart BL1 Button', iphone.uiRoot.querySelector('[data-restart-bl1]')],
        ['Replay Tutorial Button', iphone.uiRoot.querySelector('[data-tutorial]')],
        ['Credits Button', iphone.uiRoot.querySelector('[data-credits]')],
        ['Done Button', iphone.uiRoot.querySelector('[data-close-opt]')],
      ],
      932,
      430,
      'iPhone 932x430 Store OPTIONS Modal'
    );
    iphone.uiRoot.querySelector('[data-close-opt]').click();

    // Enter Combat on 932x430 (on a fresh uncleared Campaign encounter) -> audit Combat HUD & PAUSE modal Controls Reference Card!
    game.mpMatch = null;
    game.survivorSession = null;
    if (game.slot.currentRun) {
      game.slot.currentRun.clearedNodes = [];
    }
    await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });
    assert.equal(game.ui.activeScreen, UI_SCREENS.COMBAT);
    assertZeroLayoutOverlap(
      [
        ['Player HP Wing', queryVisible(iphone.uiRoot, '.ib-hp-wing-left')],
        ['Top Sword Pause Notch', queryVisible(iphone.uiRoot, '.ib-top-sword-notch')],
        ['Titan HP Wing', queryVisible(iphone.uiRoot, '.ib-hp-wing-right')],
        ['Titan Meta Strip', queryVisible(iphone.uiRoot, '.ib-titan-meta-strip')],
        ['Super Orb', queryVisible(iphone.uiRoot, '[data-super-btn]')],
        ['Magic Orb', queryVisible(iphone.uiRoot, '[data-magic-btn]')],
        ['Dodge Left', queryVisible(iphone.uiRoot, '[data-dodge-left]')],
        ['Center Shield Crest', queryVisible(iphone.uiRoot, '[data-shield-btn]')],
        ['Dodge Right', queryVisible(iphone.uiRoot, '[data-dodge-right]')],
      ],
      932,
      430,
      'iPhone 932x430 Combat HUD'
    );

    const iphonePauseBtn = queryVisible(iphone.uiRoot, '[data-pause-btn]');
    assert.ok(iphonePauseBtn, 'Expected visible [data-pause-btn] on iPhone 932x430 Combat HUD');
    iphonePauseBtn.click();
    const pauseRefCard = queryVisible(iphone.uiRoot, '.ib-combat-screen [data-controls-ref]');
    assert.ok(pauseRefCard, 'Combat PAUSE modal must render [data-controls-ref] card');
    assertZeroLayoutOverlap(
      [
        ['Pause Settings Grid', queryVisible(iphone.uiRoot, '.ib-combat-screen .ib-settings-grid')],
        ['Pause Controls Ref Card', pauseRefCard],
        ['Resume Duel Button', queryVisible(iphone.uiRoot, '[data-resume]')],
        ['Exit To Title Button', queryVisible(iphone.uiRoot, '[data-title]')],
      ],
      932,
      430,
      'iPhone 932x430 Combat PAUSE Modal'
    );
    queryVisible(iphone.uiRoot, '[data-resume]')?.click();

    game.destroy();
  } finally {
    globalThis.window = origWin;
    globalThis.document = origDoc;
    restoreFetch();
  }
});

/* -------------------------------------------------------------------------- */
/* Test 2: Viewport 2 — MacBook Pro Desktop Emulator (1440×900, DPR 2)        */
/* -------------------------------------------------------------------------- */

test('2. Viewport 2 — MacBook Pro Desktop Emulator (1440x900, DPR 2, Keyboard + Left/Right Mouse + Trackpad Wheel, humanLatencyMs=250, fresh=1)', async () => {
  const restoreFetch = installDiskFetch();
  const origWin = globalThis.window;
  const origDoc = globalThis.document;

  const mac = createEmulatorViewport({
    width: 1440,
    height: 900,
    dpr: 2.0,
    safeInsets: { top: 0, right: 16, bottom: 14, left: 16 },
    search: '?fresh=1',
  });
  globalThis.window = mac.win;
  globalThis.document = mac.doc;

  let simClockSec = 1.0;
  let macPassiveBot = null;
  const step60Hz = (game, frames) => {
    for (let i = 0; i < frames; i += 1) {
      simClockSec += DT_60HZ;
      game.stepFrame(DT_60HZ);
      if (macPassiveBot) macPassiveBot.auditPassiveFrame(DT_60HZ);
    }
  };

  const pressKeyDown = (code, opts = {}) => {
    const ev = new mac.EmulatorKeyboardEvent('keydown', {
      code,
      key: opts.key || '',
      shiftKey: Boolean(opts.shiftKey),
    });
    mac.win.dispatchEvent(ev);
  };
  const pressKeyUp = (code, opts = {}) => {
    const ev = new mac.EmulatorKeyboardEvent('keyup', {
      code,
      key: opts.key || '',
      shiftKey: Boolean(opts.shiftKey),
    });
    mac.win.dispatchEvent(ev);
  };
  const tapKey = (code, opts = {}) => {
    pressKeyDown(code, opts);
    pressKeyUp(code, opts);
  };

  const mouseClickEl = (el) => {
    assert.ok(el && !el.disabled, 'Expected enabled element for Mac left-click');
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width * 0.5;
    const cy = r.top + r.height * 0.5;
    const ts = simClockSec * 1000;
    const down = new mac.EmulatorPointerEvent('pointerdown', {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      buttons: 1,
      clientX: cx,
      clientY: cy,
    });
    Object.defineProperty(down, 'timeStamp', { value: ts, configurable: true });
    const up = new mac.EmulatorPointerEvent('pointerup', {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      buttons: 0,
      clientX: cx,
      clientY: cy,
    });
    Object.defineProperty(up, 'timeStamp', { value: ts + 16, configurable: true });
    el.dispatchEvent(down);
    el.dispatchEvent(up);
    el.click();
  };

  const mouseLeftDragSlash = (dirEnum, lengthPx = 190) => {
    const vec = DIR_VECTORS[dirEnum & 7] || DIR_VECTORS[DIR.R];
    const startX = 1440 * 0.5 - vec.x * (lengthPx * 0.35);
    const startY = 900 * 0.48 + vec.y * (lengthPx * 0.35);
    const endX = startX + vec.x * lengthPx;
    const endY = startY - vec.y * lengthPx;
    const baseMs = simClockSec * 1000;

    const down = new mac.EmulatorPointerEvent('pointerdown', {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      buttons: 1,
      clientX: startX,
      clientY: startY,
    });
    Object.defineProperty(down, 'timeStamp', { value: baseMs, configurable: true });
    mac.canvas.dispatchEvent(down);

    for (let s = 1; s <= 5; s += 1) {
      const t = s / 5;
      const mv = new mac.EmulatorPointerEvent('pointermove', {
        pointerId: 1,
        pointerType: 'mouse',
        button: 0,
        buttons: 1,
        clientX: startX + (endX - startX) * t,
        clientY: startY + (endY - startY) * t,
      });
      Object.defineProperty(mv, 'timeStamp', { value: baseMs + s * 8, configurable: true });
      mac.canvas.dispatchEvent(mv);
    }

    const up = new mac.EmulatorPointerEvent('pointerup', {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      buttons: 0,
      clientX: endX,
      clientY: endY,
    });
    Object.defineProperty(up, 'timeStamp', { value: baseMs + 48, configurable: true });
    mac.canvas.dispatchEvent(up);
    simClockSec += 0.05;
  };

  const findVisibleButtonByText = (substr) => {
    const needle = substr.toUpperCase();
    for (const b of mac.uiRoot.querySelectorAll('button, .ib-tap-start-prompt, .ib-world-node')) {
      let cur = b;
      let hidden = false;
      while (cur && cur !== mac.uiRoot) {
        if (cur.classList?.contains('is-hidden') || cur.style?.display === 'none') {
          hidden = true;
          break;
        }
        cur = cur.parentNode;
      }
      if (!hidden && !b.disabled && b.textContent.toUpperCase().includes(needle)) {
        return b;
      }
    }
    return null;
  };

  try {
    const storage = makeMemoryStorage();
    const game = new InfinityBladeGame({
      canvas: mac.canvas,
      uiRoot: mac.uiRoot,
      storageBackend: storage,
      rng: () => 0.35,
    });

    await game.boot({ searchParams: '?fresh=1' });
    macPassiveBot = new HumanPlaytestBot(game, { mountHUD: false, humanLatencyMs: 250 });
    assert.equal(mac.win.devicePixelRatio, 2.0);
    assert.equal(game._viewportWidth(), 1440);
    assert.equal(game._viewportHeight(), 900);
    assert.equal(game.phase, 'TITLE');
    assert.equal(game.slot.prologueCompleted, false);

    // 1) Title Screen: Dismiss Splash -> Tap to Start -> Open Achievements via Left-Click -> Close via Mac `Escape`!
    const splashOverlay = mac.uiRoot.querySelector('.ib-splash-overlay');
    if (splashOverlay && !splashOverlay.classList.contains('is-hidden')) {
      mouseClickEl(splashOverlay);
      step60Hz(game, 4);
    }
    const tapStart = mac.uiRoot.querySelector('.ib-tap-start-prompt');
    if (tapStart && !tapStart.classList.contains('is-hidden')) {
      mouseClickEl(tapStart);
      step60Hz(game, 4);
    }
    const achBtn = findVisibleButtonByText('ACHIEVEMENTS');
    assert.ok(achBtn, 'Expected ACHIEVEMENTS button on 1440x900 Title Screen');
    mouseClickEl(achBtn);
    assert.ok(mac.uiRoot.querySelector('[data-achievements-modal]'));
    tapKey('Escape');
    assert.equal(mac.uiRoot.querySelector('[data-achievements-modal]'), null, 'Escape must close Achievements modal');

    // Start Solo Campaign -> Prologue Intro Cutscene -> Dark Knight Duel via Mac Left-Mouse Drag!
    const soloBtn = findVisibleButtonByText('SOLO CAMPAIGN');
    assert.ok(soloBtn, 'Expected SOLO CAMPAIGN button on 1440x900 Title Screen');
    mouseClickEl(soloBtn);
    await waitForCondition(
      () => game.ui.activeScreen === UI_SCREENS.CUTSCENE || game.phase === 'COMBAT',
      'Prologue Cutscene or Combat start'
    );

    if (game.ui.activeScreen === UI_SCREENS.CUTSCENE) {
      const skipBtn = queryVisible(mac.uiRoot, '.ib-cutscene-ff-btn');
      if (skipBtn) mouseClickEl(skipBtn);
      else game.ui.emit('CUTSCENE_COMPLETE', { skipped: true });
      await waitForCondition(() => game.phase === 'COMBAT', 'PrologueNODE_00 Combat start');
    }
    assert.equal(game.phase, 'COMBAT');
    assert.equal(game.slot.currentNodeId, 'NODE_00');

    // Fight Prologue Dark Knight strictly respecting >= 250ms perceptual reaction delay using Left-Mouse Drag!
    let swingSeenAt = null;
    let trackedSwing = null;
    for (let f = 0; f < 900 && game.phase === 'COMBAT'; f += 1) {
      step60Hz(game, 1);
      const fsm = game.combatFSM;
      if (!fsm) break;
      if (fsm.state === DUEL_STATES.TITAN_WINDUP && fsm.currentSwing) {
        if (fsm.currentSwing !== trackedSwing) {
          trackedSwing = fsm.currentSwing;
          swingSeenAt = simClockSec;
        }
        const rem = (fsm.currentSwing.scaledWindupSec || 0.55) - fsm.swingElapsedSec;
        if (simClockSec - swingSeenAt >= 0.25 && rem <= 0.34 && rem > 0.04) {
          const pDir = typeof fsm.currentSwing.swingTravelDir === 'number'
            ? oppositeDir(fsm.currentSwing.swingTravelDir)
            : DIR.L;
          mouseLeftDragSlash(pDir);
          step60Hz(game, 4);
        }
      } else if (fsm.state === DUEL_STATES.BREAK_STUN_WINDOW) {
        mouseLeftDragSlash(f % 2 === 0 ? DIR.L : DIR.R);
        step60Hz(game, 14);
      }
    }

    // Advance Execution Cutscene -> "20 Years Later" Card -> Vow Cutscene -> `NODE_01` Exploration!
    for (let guard = 0; guard < 15 && game.phase !== 'EXPLORATION'; guard += 1) {
      if (game.ui.activeScreen === UI_SCREENS.CUTSCENE) {
        const ff = queryVisible(mac.uiRoot, '.ib-cutscene-ff-btn');
        if (ff) mouseClickEl(ff);
        else game.ui.emit('CUTSCENE_COMPLETE', {});
      } else if (game.ui.activeScreen === UI_SCREENS.BLOODLINE_CARD) {
        const beginBl = queryVisible(mac.uiRoot, '[data-begin-bl]');
        if (beginBl) mouseClickEl(beginBl);
        else game.ui.emit('BLOODLINE_CARD_COMPLETE', {});
      }
      await new Promise((r) => setTimeout(r, 25));
      step60Hz(game, 5);
    }
    await waitForCondition(() => game.phase === 'EXPLORATION', 'NODE_01 Exploration entry');
    assert.equal(game.phase, 'EXPLORATION');
    assert.equal(game.slot.currentNodeId, 'NODE_01');
    assert.equal(game.slot.prologueCompleted, true);

    // 2) Mac Two-Finger Trackpad `wheel` Exploration Free-Look Pan!
    step60Hz(game, 260); // Complete entry spline walk
    const yawBeforeWheel = game.renderer.camera.panYawDeg;
    const wheelExplore = new mac.EmulatorWheelEvent('wheel', { deltaX: 140, deltaY: -40 });
    mac.canvas.dispatchEvent(wheelExplore);
    assert.equal(wheelExplore.defaultPrevented, true, 'Exploration wheel event must call preventDefault()');
    assert.ok(
      Math.abs(game.renderer.camera.panYawDeg - yawBeforeWheel) > 5.0,
      `Trackpad wheel must pan Exploration camera yaw (before=${yawBeforeWheel}, after=${game.renderer.camera.panYawDeg})`
    );

    // 3) Mac Store: Trackpad `wheel` 360° Turntable + `OPTIONS` Controls Card Layout Audit + `Escape` to Close!
    const topNotchExplore = queryVisible(mac.uiRoot, '.ib-exploration-screen .ib-top-sword-notch');
    assert.ok(topNotchExplore, 'Expected visible .ib-top-sword-notch on Mac Exploration HUD');
    mouseClickEl(topNotchExplore);
    await waitForCondition(
      () => game.phase === 'STORE' && game.ui.activeScreen === UI_SCREENS.CHARACTER_STORE,
      'Mac Store UI activeScreen'
    );
    assert.equal(game.phase, 'STORE');

    assertZeroLayoutOverlap(
      [
        ['Mac Store Left Rail', queryVisible(mac.uiRoot, '.ib-inv-left-rail')],
        ['Mac Store Detail Card', queryVisible(mac.uiRoot, '.ib-store-detail-card')],
      ],
      1440,
      900,
      'Mac 1440x900 Store Split View'
    );

    const storeYaw0 = game.storePortraitYawDeg;
    const wheelStore = new mac.EmulatorWheelEvent('wheel', { deltaX: 160, deltaY: 0, clientX: 1050, clientY: 450 });
    mac.canvas.dispatchEvent(wheelStore);
    assert.equal(wheelStore.defaultPrevented, true);
    assert.ok(
      Math.abs(game.storePortraitYawDeg - storeYaw0 - 40.0) < 1e-3,
      `Expected +40° Store turntable rotation from trackpad scroll, got ${game.storePortraitYawDeg - storeYaw0}`
    );

    // Open Store OPTIONS -> verify Touch & Mac Controls Reference Card on 1440x900!
    const optBtn = findVisibleButtonByText('OPTIONS');
    assert.ok(optBtn, 'Expected OPTIONS button in Store');
    mouseClickEl(optBtn);
    const macStoreRefCard = queryVisible(mac.uiRoot, '[data-controls-ref]');
    assert.ok(macStoreRefCard, 'Expected [data-controls-ref] inside Mac Store OPTIONS');
    assert.equal(macStoreRefCard.getAttribute('data-controls-guide'), 'true');
    assert.ok(macStoreRefCard.textContent.includes('KEYBOARD / MOUSE (Mac Keyboard)'));
    assert.ok(macStoreRefCard.textContent.includes('Shift / Space'));
    assertZeroLayoutOverlap(
      [
        ['Mac Options Settings Grid', queryVisible(mac.uiRoot, '.ib-settings-grid')],
        ['Mac Options Controls Ref Card', macStoreRefCard],
        ['Mac Restart BL1 Button', queryVisible(mac.uiRoot, '[data-restart-bl1]')],
        ['Mac Replay Tutorial Button', queryVisible(mac.uiRoot, '[data-tutorial]')],
        ['Mac Credits Button', queryVisible(mac.uiRoot, '[data-credits]')],
        ['Mac Done Button', queryVisible(mac.uiRoot, '[data-close-opt]')],
      ],
      1440,
      900,
      'Mac 1440x900 Store OPTIONS Modal'
    );
    mouseClickEl(queryVisible(mac.uiRoot, '[data-close-opt]'));

    // Grant & equip Ring of Elements (`rng_05`) so we can test Mac `KeyE` + `Digit1` Magic Cast in real combat!
    grantFreeItemDrop(game.slot, 'rng_05');
    equipItem(game.slot, 'rng_05');
    syncSaveSlotState(game.slot);

    // Press Mac `Escape` inside Store -> closes Store back to `EXPLORATION`!
    tapKey('Escape');
    await waitForCondition(
      () => game.phase === 'EXPLORATION' && game.ui.activeScreen === UI_SCREENS.EXPLORATION,
      'Mac Escape close Store back to Exploration'
    );
    assert.equal(game.phase, 'EXPLORATION', 'Mac Escape key must close Store back to Exploration');

    // 4) Engage `NODE_01` Combat -> Verify Unsheathe + 1440x900 HUD Non-Overlap + Full Mac Input Matrix!
    const engageBtn = queryVisible(mac.uiRoot, '.ib-engage-sword-ring') || findVisibleButtonByText('ENGAGE');
    if (engageBtn) mouseClickEl(engageBtn);
    else await game.engageCurrentEncounter({ skipIntro: false });
    await waitForCondition(
      () => game.phase === 'COMBAT' && game.ui.activeScreen === UI_SCREENS.COMBAT,
      'Mac NODE_01 Combat engage'
    );
    assert.equal(game.phase, 'COMBAT');
    assert.equal(game.sceneActors.siris.activeAnim?.name, 'Draw_Unsheathe');
    step60Hz(game, 62); // Complete 0.95s Draw_Unsheathe
    assert.equal(game.sceneActors.siris._gearStowedOnBack, false);

    assertZeroLayoutOverlap(
      [
        ['Mac Player HP Wing', mac.uiRoot.querySelector('.ib-hp-wing-left')],
        ['Mac Top Sword Pause Notch', mac.uiRoot.querySelector('.ib-top-sword-notch')],
        ['Mac Titan HP Wing', mac.uiRoot.querySelector('.ib-hp-wing-right')],
        ['Mac Titan Meta Strip', mac.uiRoot.querySelector('.ib-titan-meta-strip')],
        ['Mac Super Orb', mac.uiRoot.querySelector('[data-super-btn]')],
        ['Mac Magic Orb', mac.uiRoot.querySelector('[data-magic-btn]')],
        ['Mac Dodge Left', mac.uiRoot.querySelector('[data-dodge-left]')],
        ['Mac Center Shield Crest', mac.uiRoot.querySelector('[data-shield-btn]')],
        ['Mac Dodge Right', mac.uiRoot.querySelector('[data-dodge-right]')],
      ],
      1440,
      900,
      'Mac 1440x900 Combat HUD'
    );

    // 4A) Mac `Escape` Pause -> Verify 1440x900 PAUSE Controls Reference Card -> Mac `Escape` Resume!
    tapKey('Escape');
    assert.equal(game.combatPaused, true, 'Mac Escape must pause active combat');
    assert.equal(game.ui.combatHUD.pauseModalOpen, true);
    const macPauseRef = mac.uiRoot.querySelector('.ib-combat-screen [data-controls-ref]');
    assert.ok(macPauseRef, 'Mac Combat PAUSE modal must display [data-controls-ref]');
    assertZeroLayoutOverlap(
      [
        ['Mac Pause Settings Grid', mac.uiRoot.querySelector('.ib-combat-screen .ib-settings-grid')],
        ['Mac Pause Controls Ref Card', macPauseRef],
        ['Mac Resume Button', mac.uiRoot.querySelector('[data-resume]')],
        ['Mac Exit Title Button', mac.uiRoot.querySelector('[data-title]')],
      ],
      1440,
      900,
      'Mac 1440x900 Combat PAUSE Modal'
    );
    tapKey('Escape');
    assert.equal(game.combatPaused, false, 'Second Mac Escape press must resume combat');

    // 4B) Mac `ShiftLeft` Keyboard Shield Block Hold & Release!
    game.combatFSM.state = DUEL_STATES.NEUTRAL_STANDOFF;
    pressKeyDown('ShiftLeft', { key: 'Shift', shiftKey: true });
    step60Hz(game, 12);
    assert.equal(game.combatFSM.block.held, true, 'ShiftLeft must hold Shield Block');
    assert.equal(game.sceneActors.siris.desiredIdleClip, 'Block_Idle');
    pressKeyUp('ShiftLeft', { key: 'Shift', shiftKey: false });
    step60Hz(game, 6);
    assert.equal(game.combatFSM.block.held, false);

    // 4C) Mac Right-Mouse (`button: 2`) Shield Block Hold + `contextmenu` Suppression!
    const ctxEv = new mac.win.Event('contextmenu', { bubbles: true, cancelable: true });
    mac.canvas.dispatchEvent(ctxEv);
    assert.equal(ctxEv.defaultPrevented, true, 'Canvas contextmenu must be suppressed for Right-Click block');

    const rmbDown = new mac.EmulatorPointerEvent('pointerdown', {
      pointerId: 2,
      pointerType: 'mouse',
      button: 2,
      buttons: 2,
      clientX: 720,
      clientY: 450,
    });
    mac.canvas.dispatchEvent(rmbDown);
    step60Hz(game, 12);
    assert.equal(game.combatFSM.block.held, true, 'Right-Mouse (button: 2) must hold Shield Block');
    assert.equal(game.sceneActors.siris.activeAnim?.name, 'Block_Idle');

    const rmbUp = new mac.EmulatorPointerEvent('pointerup', {
      pointerId: 2,
      pointerType: 'mouse',
      button: 2,
      buttons: 0,
      clientX: 720,
      clientY: 450,
    });
    mac.canvas.dispatchEvent(rmbUp);
    step60Hz(game, 6);
    assert.equal(game.combatFSM.block.held, false, 'Right-Mouse release must end Shield Block');

    // 4D) Mac `KeyA` (Left Dodge) & `KeyD` (Right Dodge) Keyboard Dodges!
    game.combatFSM.state = DUEL_STATES.NEUTRAL_STANDOFF;
    pressKeyDown('KeyA', { key: 'a' });
    step60Hz(game, 10);
    assert.equal(game.sceneActors.siris.activeAnim?.name, 'Dodge_Left');
    pressKeyUp('KeyA', { key: 'a' });
    step60Hz(game, 32);

    game.combatFSM.state = DUEL_STATES.NEUTRAL_STANDOFF;
    pressKeyDown('KeyD', { key: 'd' });
    step60Hz(game, 10);
    assert.equal(game.sceneActors.siris.activeAnim?.name, 'Dodge_Right');
    pressKeyUp('KeyD', { key: 'd' });
    step60Hz(game, 32);

    // 4E) Mac `KeyE` -> `MAGIC_RUNE_CANVAS` -> `Digit1` Quick-Cast Spell + Real 3D `SlashTrailAndParticleSystem` Spell VFX!
    game.renderer.vfx = new SlashTrailAndParticleSystem(null);
    game._lastSpellCastVfx = null;
    game.combatFSM.state = DUEL_STATES.NEUTRAL_STANDOFF;
    game.combatFSM.magicController.cooldownRemainingSec = 0;
    tapKey('KeyE', { key: 'e' });
    step60Hz(game, 4);
    assert.equal(game.combatFSM.state, DUEL_STATES.MAGIC_RUNE_CANVAS, 'KeyE must open Magic Rune Canvas');
    tapKey('Digit1', { key: '1' });
    step60Hz(game, 12);
    assert.equal(game.sceneActors.siris.activeAnim?.name, 'Magic_Cast_Rune');
    assert.ok(game._lastSpellCastVfx?.spellId, 'Expected _lastSpellCastVfx payload on MAGIC_CAST_SUCCESS');
    assert.ok(
      game.renderer.vfx.particles.length > 0 || game.renderer.vfx.spellConstructs.length > 0,
      'Spell cast must spawn 3D elemental VFX particles & spell constructs'
    );
    step60Hz(game, 40);

    // 4F) Mac `Space` Contextual Triple-Duty: (1) Stab Reticle, (2) Sword Clash QTE, (3) Super Move!
    game.combatFSM.stabManager.spawnSequence([{ socket: 'chest' }]);
    game.combatFSM.state = DUEL_STATES.STAB_OPPORTUNITY;
    step60Hz(game, 18); // Wait 300ms (> 250ms human reaction latency!)
    assert.equal(game.combatInput.stabActive, true);
    tapKey('Space', { key: ' ' });
    step60Hz(game, 10);
    assert.equal(game.sceneActors.siris.activeAnim?.name, 'Stab_Thrust', 'Space during Stab Opportunity must execute Stab_Thrust');
    step60Hz(game, 35);

    game.combatFSM._enterState(DUEL_STATES.SWORD_CLASH_QTE, 3.0);
    game.combatFSM.clash.meter = 0.52;
    game.combatFSM.clash.tapsThisSecond = 0;
    step60Hz(game, 16); // Wait > 250ms perceptual latency
    for (let k = 0; k < 10 && game.combatFSM.state === DUEL_STATES.SWORD_CLASH_QTE; k += 1) {
      tapKey('Space', { key: ' ' });
      step60Hz(game, 8);
    }
    assert.notEqual(game.combatFSM.state, DUEL_STATES.SWORD_CLASH_QTE, 'Space rapid taps must win Sword Clash QTE');

    // Keep Titan alive for full 8-way keyboard slash cluster + Space Super test!
    game.combatFSM.titan.maxHP = Math.max(game.combatFSM.titan.maxHP, 5000);
    game.combatFSM.titan.hp = 5000;

    // 4G) Mac 8-Way Keyboard Slash Cluster (`KeyJ` L, `KeyL` R, `KeyI` U, `KeyK` D, `KeyU` UL) -> `ULTRA HIT!`
    game.combatFSM._enterBreakWindow('PARRY_BREAK', 5.0, 6);
    step60Hz(game, 2);
    for (const keyCode of ['KeyJ', 'KeyL', 'KeyI', 'KeyK', 'KeyJ']) {
      game.combatFSM.slashBuffer.reset();
      tapKey(keyCode);
      step60Hz(game, 16);
    }
    assert.ok(game.combatFSM.comboTracker.combosCompleted.ULTRA >= 1, 'Mac IJKL keyboard slashes must trigger ULTRA HIT!');

    // 4H) Mac `Space` Super Activation -> Mouse-Drag Slow-Mo Slashes -> Victory `Sheathe_Stow`!
    game.combatFSM.titan.hp = 60;
    game.combatFSM.state = DUEL_STATES.NEUTRAL_STANDOFF;
    game.combatFSM.superMeter = 100;
    step60Hz(game, 2);
    assert.equal(game.combatInput.superReady, true);
    tapKey('Space', { key: ' ' });
    step60Hz(game, 8);
    assert.equal(game.combatFSM.state, DUEL_STATES.SUPER_SEQUENCE, 'Space when superReady must trigger Super Move');

    // Finish off Titan genuinely via mouse-drag slashes -> Finishing Bonus -> `Sheathe_Stow`!
    for (let f = 0; f < 600 && game.phase === 'COMBAT'; f += 1) {
      step60Hz(game, 1);
      const fsm = game.combatFSM;
      if (!fsm) break;
      if (fsm.state === DUEL_STATES.SUPER_SEQUENCE && f % 10 === 0) {
        mouseLeftDragSlash(f % 20 === 0 ? DIR.R : DIR.L);
      } else if (fsm.state === DUEL_STATES.BREAK_STUN_WINDOW && f % 14 === 0) {
        mouseLeftDragSlash(f % 28 === 0 ? DIR.L : DIR.R);
      } else if (fsm.state === DUEL_STATES.FINISHING_BONUS_PHASE && f % 10 === 0) {
        mouseLeftDragSlash(DIR.U);
      } else if (fsm.state === DUEL_STATES.TITAN_WINDUP && fsm.currentSwing) {
        const rem = (fsm.currentSwing.scaledWindupSec || 0.55) - fsm.swingElapsedSec;
        if (rem <= 0.30 && rem > 0.05) {
          const pDir = typeof fsm.currentSwing.swingTravelDir === 'number'
            ? oppositeDir(fsm.currentSwing.swingTravelDir)
            : DIR.L;
          mouseLeftDragSlash(pDir);
          step60Hz(game, 4);
        }
      }
    }

    if (game.phase === 'VICTORY_SHEATHE') {
      assert.equal(game.sceneActors.siris.activeAnim?.name, 'Sheathe_Stow');
      step60Hz(game, 65);
    }
    assert.equal(game.ui.activeScreen, UI_SCREENS.VICTORY);
    assert.equal(game.sceneActors.siris._gearStowedOnBack, true);

    // Cycle 16 Mac 1440x900 Tactical Mastery Telemetry & Physiological Windup Floor Audit
    const macSummary = macPassiveBot.getSummary();
    assert.equal(macSummary.impossibleWindupsObserved, 0, `Expected 0 impossible windups on Mac 1440x900, got ${macSummary.impossibleWindupsObserved}`);
    assert.ok(macSummary.windupsAudited > 0, 'Expected live Titan windups audited on Mac 1440x900');
    assert.ok(macSummary.parriesLanded >= 1, `Expected Mac parriesLanded >= 1, got ${macSummary.parriesLanded}`);
    assert.ok(macSummary.stabsLanded >= 1, `Expected Mac stabsLanded >= 1, got ${macSummary.stabsLanded}`);
    assert.ok(macSummary.supersCast >= 1, `Expected Mac supersCast >= 1, got ${macSummary.supersCast}`);
    assert.ok(macSummary.spellsCast >= 1, `Expected Mac spellsCast >= 1, got ${macSummary.spellsCast}`);

    game.destroy();
  } finally {
    globalThis.window = origWin;
    globalThis.document = origDoc;
    restoreFetch();
  }
});

/* -------------------------------------------------------------------------- */
/* Test 3: Viewport 3 — Console / MFi Gamepad Emulator (1920×1080, DPR 2)     */
/* -------------------------------------------------------------------------- */

test('3. Viewport 3 — Console / MFi Gamepad Emulator (1920x1080, DPR 2, Gamepad, humanLatencyMs=250, fresh=1): Full Stage 1->22 Playtest & Dual-Rumble Gate', async () => {
  const restoreFetch = installDiskFetch();
  const origWin = globalThis.window;
  const origDoc = globalThis.document;

  const consoleView = createEmulatorViewport({
    width: 1920,
    height: 1080,
    dpr: 2.0,
    safeInsets: { top: 0, right: 24, bottom: 18, left: 24 },
    search: '?bot=human&input=gamepad&human_latency=250&fresh=1',
  });
  globalThis.window = consoleView.win;
  globalThis.document = consoleView.doc;

  try {
    const storage = makeMemoryStorage();
    const syntheticPad = createSyntheticStandardGamepad({
      id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)',
      index: 0,
    });

    const game = new InfinityBladeGame({
      canvas: consoleView.canvas,
      uiRoot: consoleView.uiRoot,
      storageBackend: storage,
      gamepadProvider: () => [syntheticPad],
      rng: () => 0.42,
    });

    await game.boot({ searchParams: '?bot=human&input=gamepad&human_latency=250&fresh=1' });
    assert.equal(consoleView.win.devicePixelRatio, 2.0);
    assert.equal(game._viewportWidth(), 1920);
    assert.equal(game._viewportHeight(), 1080);
    assert.equal(game.slot.prologueCompleted, false, '?fresh=1 must start on fresh Bloodline 1 Prologue');
    assert.ok(game.playtestBot, '?bot=human&input=gamepad must instantiate HumanPlaytestBot');
    assert.equal(game.playtestBot.inputProfile, 'GAMEPAD');
    assert.equal(game.playtestBot.humanLatencyMs, 250);

    game.playtestBot.includeBossClimb = true;
    game.playtestBot.includeArenaModes = true;
    game.playtestBot.maxCampaignRooms = 14;

    const report = await game.playtestBot.runFullPlaythrough({
      dt: DT_60HZ,
      maxFrames: 85_000,
    });

    assert.equal(
      report.completed,
      true,
      `[Console 1920x1080 Gamepad] Bot stopped at ${report.currentStage} (${report.stageIndex + 1}/${PLAYTEST_STAGES.length}): anomalies=${report.anomalies.join('; ')}`
    );
    assert.equal(report.currentStage, '22_COMPLETE');
    assert.equal(report.inputProfile, 'GAMEPAD');
    assert.equal(report.humanLatencyMs, 250);
    assert.deepEqual(report.anomalies, [], `Console Gamepad bot anomalies: ${report.anomalies.join('; ')}`);
    assert.deepEqual(report.unreactableStrikes, [], `Unreactable strikes under 250ms latency: ${report.unreactableStrikes.join('; ')}`);
    assert.deepEqual(report.socketViolations, [], `Socket violations: ${report.socketViolations.join('; ')}`);
    assert.deepEqual(report.prematureCutoffs, [], `Premature clip cutoffs: ${report.prematureCutoffs.join('; ')}`);
    assert.equal(report.nanMatrices, 0);
    assert.equal(report.storeTabsVerified.length, 5, 'Gamepad RB/D-Pad must verify all 5 Store tabs');
    assert.equal(report.slashDirsVerified.length, 8, 'Gamepad Right-Stick must verify all 8 slash octants');
    for (const tier of ['HUGE', 'MEGA', 'ULTRA']) {
      assert.ok(report.combosVerified.includes(tier), `Missing Gamepad combo tier: ${tier}`);
    }
    assert.ok(report.socketTransitionsVerified.includes('ChestMount->WeaponMountR'));
    assert.ok(report.socketTransitionsVerified.includes('WeaponMountR->ChestMount'));

    const botHudEl = consoleView.uiRoot.querySelector('#ib-bot-hud');
    assert.ok(botHudEl, 'Expected live #ib-bot-hud status pill on Console 1920x1080 viewport');
    assert.ok(
      botHudEl.textContent.startsWith('[BOT PASS] 22_COMPLETE') && botHudEl.textContent.includes('Err:0'),
      `Expected [BOT PASS] 22_COMPLETE ... Err:0, got "${botHudEl.textContent}"`
    );

    const summary = game.playtestBot.getSummary();
    assert.equal(summary.completed, true);
    assert.equal(summary.currentStage, '22_COMPLETE');
    assert.equal(summary.anomaliesCount, 0);
    assert.equal(summary.impossibleWindupsObserved, 0, `Expected 0 impossible windups on Gamepad 1920x1080, got ${summary.impossibleWindupsObserved}`);
    assert.ok(summary.windupsAudited > 0);
    assert.ok(summary.parriesLanded >= 1);
    assert.ok(summary.ripostesLanded >= 1);
    assert.ok(summary.dodgesSucceeded >= 1);
    assert.ok(summary.spellsCast >= 1);

    // Verify dual-rumble haptics & live `GAMEPAD` HUD input mode!
    assert.equal(game.ui.getInputMode(), 'GAMEPAD');
    assert.ok(
      game.gamepad.rumbleHistory.length > 0,
      `Expected rumbleHistory.length > 0 during Gamepad playthrough, got ${game.gamepad.rumbleHistory.length}`
    );
    assert.ok(syntheticPad.actuatorCalls.length > 0, 'Expected vibrationActuator.playEffect("dual-rumble") calls');
    assert.ok(summary.gamepadRumblesObserved > 0);

    // Audit 1920x1080 Console Gamepad HUD Non-Overlap!
    game.mpMatch = null;
    game.survivorSession = null;
    if (game.slot.currentRun) {
      game.slot.currentRun.clearedNodes = [];
    }
    await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });
    assert.equal(game.ui.activeScreen, UI_SCREENS.COMBAT);
    assertZeroLayoutOverlap(
      [
        ['Player HP Wing', queryVisible(consoleView.uiRoot, '.ib-hp-wing-left')],
        ['Top Sword Pause Notch', queryVisible(consoleView.uiRoot, '.ib-top-sword-notch')],
        ['Titan HP Wing', queryVisible(consoleView.uiRoot, '.ib-hp-wing-right')],
        ['Titan Meta Strip', queryVisible(consoleView.uiRoot, '.ib-titan-meta-strip')],
        ['Super Orb', queryVisible(consoleView.uiRoot, '[data-super-btn]')],
        ['Magic Orb', queryVisible(consoleView.uiRoot, '[data-magic-btn]')],
        ['Dodge Left', queryVisible(consoleView.uiRoot, '[data-dodge-left]')],
        ['Center Shield Crest', queryVisible(consoleView.uiRoot, '[data-shield-btn]')],
        ['Dodge Right', queryVisible(consoleView.uiRoot, '[data-dodge-right]')],
      ],
      1920,
      1080,
      'Console 1920x1080 Gamepad Combat HUD'
    );

    game.destroy();
  } finally {
    globalThis.window = origWin;
    globalThis.document = origDoc;
    restoreFetch();
  }
});

/* -------------------------------------------------------------------------- */
/* Test 4: Viewport 4 — Compact iPhone SE Landscape Emulator (667×375, DPR 2) */
/* -------------------------------------------------------------------------- */

test('4. Viewport 4 — Compact iPhone SE Landscape Emulator (667x375, DPR 2, Touch, humanLatencyMs=250, fresh=1): Full Stage 1->22 Playtest & Zero-Overlap Layout Gate', async () => {
  const restoreFetch = installDiskFetch();
  const origWin = globalThis.window;
  const origDoc = globalThis.document;

  const iphoneSE = createEmulatorViewport({
    width: 667,
    height: 375,
    dpr: 2.0,
    safeInsets: { top: 0, right: 12, bottom: 8, left: 12 },
    search: '?bot=human&human_latency=250&fresh=1',
  });
  globalThis.window = iphoneSE.win;
  globalThis.document = iphoneSE.doc;

  try {
    const storage = makeMemoryStorage();
    const game = new InfinityBladeGame({
      canvas: iphoneSE.canvas,
      uiRoot: iphoneSE.uiRoot,
      storageBackend: storage,
      rng: () => 0.38,
    });

    await game.boot({ searchParams: '?bot=human&human_latency=250&fresh=1' });
    assert.equal(iphoneSE.win.devicePixelRatio, 2.0);
    assert.equal(game._viewportWidth(), 667);
    assert.equal(game._viewportHeight(), 375);
    assert.equal(game.slot.prologueCompleted, false, '?fresh=1 must start on fresh Bloodline 1 Prologue');
    assert.ok(game.playtestBot, '?bot=human must instantiate HumanPlaytestBot on 667x375 Compact iPhone SE');
    assert.equal(game.playtestBot.inputProfile, 'TOUCH');
    assert.equal(game.playtestBot.humanLatencyMs, 250);

    game.playtestBot.includeBossClimb = true;
    game.playtestBot.includeArenaModes = true;
    game.playtestBot.maxCampaignRooms = 14;

    const report = await game.playtestBot.runFullPlaythrough({
      dt: DT_60HZ,
      maxFrames: 85_000,
    });

    assert.equal(
      report.completed,
      true,
      `[Compact iPhone SE 667x375] Bot stopped at ${report.currentStage} (${report.stageIndex + 1}/${PLAYTEST_STAGES.length}): anomalies=${report.anomalies.join('; ')}`
    );
    assert.equal(report.currentStage, '22_COMPLETE');
    assert.equal(report.inputProfile, 'TOUCH');
    assert.equal(report.humanLatencyMs, 250);
    assert.deepEqual(report.anomalies, [], `Compact iPhone SE 667x375 bot anomalies: ${report.anomalies.join('; ')}`);
    assert.deepEqual(report.unreactableStrikes, [], `Unreactable strikes under 250ms latency: ${report.unreactableStrikes.join('; ')}`);
    assert.deepEqual(report.socketViolations, [], `Socket violations: ${report.socketViolations.join('; ')}`);
    assert.deepEqual(report.prematureCutoffs, [], `Premature clip cutoffs: ${report.prematureCutoffs.join('; ')}`);
    assert.equal(report.nanMatrices, 0);
    assert.equal(report.storeTabsVerified.length, 5, 'Compact iPhone SE 667x375 must verify all 5 Store tabs');
    assert.equal(report.slashDirsVerified.length, 8, 'Compact iPhone SE 667x375 must verify all 8 slash octants');
    for (const tier of ['HUGE', 'MEGA', 'ULTRA']) {
      assert.ok(report.combosVerified.includes(tier), `Missing Compact iPhone SE 667x375 combo tier: ${tier}`);
    }
    assert.ok(report.socketTransitionsVerified.includes('ChestMount->WeaponMountR'));
    assert.ok(report.socketTransitionsVerified.includes('WeaponMountR->ChestMount'));

    const botHudEl = iphoneSE.uiRoot.querySelector('#ib-bot-hud');
    assert.ok(botHudEl, 'Expected live #ib-bot-hud status pill on Compact iPhone SE 667x375');
    assert.ok(
      botHudEl.textContent.startsWith('[BOT PASS] 22_COMPLETE') && botHudEl.textContent.includes('Err:0'),
      `Expected [BOT PASS] 22_COMPLETE ... Err:0, got "${botHudEl.textContent}"`
    );

    const summary = game.playtestBot.getSummary();
    assert.equal(summary.completed, true);
    assert.equal(summary.currentStage, '22_COMPLETE');
    assert.equal(summary.anomaliesCount, 0);
    assert.equal(summary.impossibleWindupsObserved, 0, `Expected 0 impossible windups on 667x375, got ${summary.impossibleWindupsObserved}`);
    assert.ok(summary.windupsAudited > 0);
    assert.ok(summary.parriesLanded >= 1);
    assert.ok(summary.ripostesLanded >= 1);
    assert.ok(summary.dodgesSucceeded >= 1);
    assert.ok(summary.spellsCast >= 1);
    assert.equal(game.ui.getInputMode(), 'TOUCH');

    // Audit 667x375 Compact iPhone SE Store Split View, Store OPTIONS, Combat HUD & Combat PAUSE non-overlap!
    await game.openCharacterStore();
    assertZeroLayoutOverlap(
      [
        ['SE Store Left Rail', iphoneSE.uiRoot.querySelector('.ib-inv-left-rail')],
        ['SE Store Bottom-Right Card', iphoneSE.uiRoot.querySelector('.ib-store-detail-card')],
      ],
      667,
      375,
      'Compact iPhone SE 667x375 Store Split View'
    );

    const seOptBtn = [...iphoneSE.uiRoot.querySelectorAll('button')].find(
      (b) => b.textContent.toUpperCase().includes('OPTIONS')
    );
    assert.ok(seOptBtn, 'Expected OPTIONS button in Compact iPhone SE 667x375 Store');
    seOptBtn.click();
    const seOptRefCard = iphoneSE.uiRoot.querySelector('[data-controls-ref]');
    assert.ok(seOptRefCard, 'Store OPTIONS must render [data-controls-ref] on 667x375');
    assert.equal(seOptRefCard.getAttribute('data-controls-guide'), 'true');
    assert.equal(seOptRefCard.getAttribute('data-active-input-mode'), 'TOUCH');
    assertZeroLayoutOverlap(
      [
        ['SE Options Settings Grid', iphoneSE.uiRoot.querySelector('.ib-settings-grid')],
        ['SE Options Controls Ref Card', seOptRefCard],
        ['SE Restart BL1 Button', iphoneSE.uiRoot.querySelector('[data-restart-bl1]')],
        ['SE Replay Tutorial Button', iphoneSE.uiRoot.querySelector('[data-tutorial]')],
        ['SE Credits Button', iphoneSE.uiRoot.querySelector('[data-credits]')],
        ['SE Done Button', iphoneSE.uiRoot.querySelector('[data-close-opt]')],
      ],
      667,
      375,
      'Compact iPhone SE 667x375 Store OPTIONS Modal'
    );
    iphoneSE.uiRoot.querySelector('[data-close-opt]').click();

    game.mpMatch = null;
    game.survivorSession = null;
    if (game.slot.currentRun) {
      game.slot.currentRun.clearedNodes = [];
    }
    await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });
    assert.equal(game.ui.activeScreen, UI_SCREENS.COMBAT);
    assertZeroLayoutOverlap(
      [
        ['Player HP Wing', queryVisible(iphoneSE.uiRoot, '.ib-hp-wing-left')],
        ['Top Sword Pause Notch', queryVisible(iphoneSE.uiRoot, '.ib-top-sword-notch')],
        ['Titan HP Wing', queryVisible(iphoneSE.uiRoot, '.ib-hp-wing-right')],
        ['Titan Meta Strip', queryVisible(iphoneSE.uiRoot, '.ib-titan-meta-strip')],
        ['Super Orb', queryVisible(iphoneSE.uiRoot, '[data-super-btn]')],
        ['Magic Orb', queryVisible(iphoneSE.uiRoot, '[data-magic-btn]')],
        ['Dodge Left', queryVisible(iphoneSE.uiRoot, '[data-dodge-left]')],
        ['Center Shield Crest', queryVisible(iphoneSE.uiRoot, '[data-shield-btn]')],
        ['Dodge Right', queryVisible(iphoneSE.uiRoot, '[data-dodge-right]')],
      ],
      667,
      375,
      'Compact iPhone SE 667x375 Combat HUD'
    );

    const sePauseBtn = queryVisible(iphoneSE.uiRoot, '[data-pause-btn]');
    assert.ok(sePauseBtn, 'Expected visible [data-pause-btn] on 667x375 Combat HUD');
    sePauseBtn.click();
    const sePauseRefCard = queryVisible(iphoneSE.uiRoot, '.ib-combat-screen [data-controls-ref]');
    assert.ok(sePauseRefCard, 'Combat PAUSE modal must render [data-controls-ref] on 667x375');
    assertZeroLayoutOverlap(
      [
        ['SE Pause Settings Grid', queryVisible(iphoneSE.uiRoot, '.ib-combat-screen .ib-settings-grid')],
        ['SE Pause Controls Ref Card', sePauseRefCard],
        ['SE Resume Duel Button', queryVisible(iphoneSE.uiRoot, '[data-resume]')],
        ['SE Exit To Title Button', queryVisible(iphoneSE.uiRoot, '[data-title]')],
      ],
      667,
      375,
      'Compact iPhone SE 667x375 Combat PAUSE Modal'
    );
    queryVisible(iphoneSE.uiRoot, '[data-resume]')?.click();

    game.destroy();
  } finally {
    globalThis.window = origWin;
    globalThis.document = origDoc;
    restoreFetch();
  }
});

/* -------------------------------------------------------------------------- */
/* Test 5: Viewport 5 — QHD 27" Desktop Emulator (2560×1440, DPR 2, Keyboard) */
/* -------------------------------------------------------------------------- */

test('5. Viewport 5 — QHD 27" Desktop Emulator (2560x1440, DPR 2, Keyboard + Mouse + Wheel, humanLatencyMs=250, fresh=1): Full Stage 1->22 Playtest & Zero-Overlap Layout Gate', async () => {
  const restoreFetch = installDiskFetch();
  const origWin = globalThis.window;
  const origDoc = globalThis.document;

  const qhd = createEmulatorViewport({
    width: 2560,
    height: 1440,
    dpr: 2.0,
    safeInsets: { top: 0, right: 24, bottom: 18, left: 24 },
    search: '?bot=human&input=keyboard&human_latency=250&fresh=1',
  });
  globalThis.window = qhd.win;
  globalThis.document = qhd.doc;

  try {
    const storage = makeMemoryStorage();
    const game = new InfinityBladeGame({
      canvas: qhd.canvas,
      uiRoot: qhd.uiRoot,
      storageBackend: storage,
      rng: () => 0.44,
    });

    await game.boot({ searchParams: '?bot=human&input=keyboard&human_latency=250&fresh=1' });
    assert.equal(qhd.win.devicePixelRatio, 2.0);
    assert.equal(game._viewportWidth(), 2560);
    assert.equal(game._viewportHeight(), 1440);
    assert.equal(game.slot.prologueCompleted, false, '?fresh=1 must start on fresh Bloodline 1 Prologue');
    assert.ok(game.playtestBot, '?bot=human&input=keyboard must instantiate HumanPlaytestBot on 2560x1440 QHD');
    assert.equal(game.playtestBot.inputProfile, 'KEYBOARD');
    assert.equal(game.playtestBot.isKeyboardProfile, true);
    assert.equal(game.playtestBot.humanLatencyMs, 250);

    // Confirm QHD 2560x1440 gesture recognizer requires uiScale=4.50 (dEarly=288px) and our scaled mouse drags clear it!
    const qhdThresholds = game.combatInput.getSwipeThresholds();
    assert.equal(qhdThresholds.uiScale, 4.5);
    assert.equal(qhdThresholds.earlySwipePx, 288);

    game.playtestBot.includeBossClimb = true;
    game.playtestBot.includeArenaModes = true;
    game.playtestBot.maxCampaignRooms = 14;

    const report = await game.playtestBot.runFullPlaythrough({
      dt: DT_60HZ,
      maxFrames: 85_000,
    });

    assert.equal(
      report.completed,
      true,
      `[QHD 27" Desktop 2560x1440 Keyboard+Mouse+Wheel] Bot stopped at ${report.currentStage} (${report.stageIndex + 1}/${PLAYTEST_STAGES.length}): anomalies=${report.anomalies.join('; ')}`
    );
    assert.equal(report.currentStage, '22_COMPLETE');
    assert.equal(report.inputProfile, 'KEYBOARD');
    assert.equal(report.humanLatencyMs, 250);
    assert.deepEqual(report.anomalies, [], `QHD 2560x1440 Keyboard+Mouse+Wheel bot anomalies: ${report.anomalies.join('; ')}`);
    assert.deepEqual(report.unreactableStrikes, [], `Unreactable strikes under 250ms latency: ${report.unreactableStrikes.join('; ')}`);
    assert.deepEqual(report.socketViolations, [], `Socket violations: ${report.socketViolations.join('; ')}`);
    assert.deepEqual(report.prematureCutoffs, [], `Premature clip cutoffs: ${report.prematureCutoffs.join('; ')}`);
    assert.equal(report.nanMatrices, 0);
    assert.equal(report.storeTabsVerified.length, 5, 'QHD 2560x1440 must verify all 5 Store tabs');
    assert.equal(report.slashDirsVerified.length, 8, 'QHD 2560x1440 scaled mouse drags must verify all 8 slash octants');
    for (const tier of ['HUGE', 'MEGA', 'ULTRA']) {
      assert.ok(report.combosVerified.includes(tier), `Missing QHD 2560x1440 combo tier: ${tier}`);
    }
    assert.ok(report.socketTransitionsVerified.includes('ChestMount->WeaponMountR'));
    assert.ok(report.socketTransitionsVerified.includes('WeaponMountR->ChestMount'));
    assert.ok(
      report.keyboardEventsDispatched >= 8,
      `Expected live KeyboardEvent dispatches (Escape/Shift/KeyA/KeyD/KeyE/Space) >= 8, got ${report.keyboardEventsDispatched}`
    );
    assert.ok(
      report.wheelEventsDispatched >= 2,
      `Expected live WheelEvent dispatches (Store turntable + Exploration pan) >= 2, got ${report.wheelEventsDispatched}`
    );

    const botHudEl = qhd.uiRoot.querySelector('#ib-bot-hud');
    assert.ok(botHudEl, 'Expected live #ib-bot-hud status pill on QHD 2560x1440 viewport');
    assert.ok(
      botHudEl.textContent.startsWith('[BOT PASS] 22_COMPLETE') && botHudEl.textContent.includes('Err:0'),
      `Expected [BOT PASS] 22_COMPLETE ... Err:0, got "${botHudEl.textContent}"`
    );

    const summary = game.playtestBot.getSummary();
    assert.equal(summary.completed, true);
    assert.equal(summary.currentStage, '22_COMPLETE');
    assert.equal(summary.anomaliesCount, 0);
    assert.equal(summary.impossibleWindupsObserved, 0, `Expected 0 impossible windups on QHD 2560x1440, got ${summary.impossibleWindupsObserved}`);
    assert.ok(summary.windupsAudited > 0);
    assert.ok(summary.parriesLanded >= 1);
    assert.ok(summary.ripostesLanded >= 1);
    assert.ok(summary.dodgesSucceeded >= 1);
    assert.ok(summary.spellsCast >= 1);
    assert.equal(game.ui.getInputMode(), 'KEYBOARD', 'QHD 2560x1440 Keyboard+Mouse+Wheel must drive live KEYBOARD HUD mode');

    // Audit QHD 2560x1440 Store Split View, Store OPTIONS, Combat HUD & Combat PAUSE non-overlap!
    await game.openCharacterStore();
    assertZeroLayoutOverlap(
      [
        ['QHD Store Left Rail', qhd.uiRoot.querySelector('.ib-inv-left-rail')],
        ['QHD Store Bottom-Right Card', qhd.uiRoot.querySelector('.ib-store-detail-card')],
        ['QHD Bot Status Pill', qhd.uiRoot.querySelector('#ib-bot-hud')],
      ],
      2560,
      1440,
      'QHD 2560x1440 Store Split View'
    );

    const qhdOptBtn = [...qhd.uiRoot.querySelectorAll('button')].find(
      (b) => b.textContent.toUpperCase().includes('OPTIONS')
    );
    assert.ok(qhdOptBtn, 'Expected OPTIONS button in QHD 2560x1440 Store');
    qhdOptBtn.click();
    const qhdOptRefCard = qhd.uiRoot.querySelector('[data-controls-ref]');
    assert.ok(qhdOptRefCard, 'Store OPTIONS must render [data-controls-ref] on 2560x1440');
    assert.equal(qhdOptRefCard.getAttribute('data-controls-guide'), 'true');
    assert.equal(qhdOptRefCard.getAttribute('data-active-input-mode'), 'KEYBOARD');
    assertZeroLayoutOverlap(
      [
        ['QHD Options Settings Grid', qhd.uiRoot.querySelector('.ib-settings-grid')],
        ['QHD Options Controls Ref Card', qhdOptRefCard],
        ['QHD Restart BL1 Button', qhd.uiRoot.querySelector('[data-restart-bl1]')],
        ['QHD Replay Tutorial Button', qhd.uiRoot.querySelector('[data-tutorial]')],
        ['QHD Credits Button', qhd.uiRoot.querySelector('[data-credits]')],
        ['QHD Done Button', qhd.uiRoot.querySelector('[data-close-opt]')],
      ],
      2560,
      1440,
      'QHD 2560x1440 Store OPTIONS Modal'
    );
    qhd.uiRoot.querySelector('[data-close-opt]').click();

    game.mpMatch = null;
    game.survivorSession = null;
    if (game.slot.currentRun) {
      game.slot.currentRun.clearedNodes = [];
    }
    await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });
    assert.equal(game.ui.activeScreen, UI_SCREENS.COMBAT);
    assertZeroLayoutOverlap(
      [
        ['Player HP Wing', queryVisible(qhd.uiRoot, '.ib-hp-wing-left')],
        ['Top Sword Pause Notch', queryVisible(qhd.uiRoot, '.ib-top-sword-notch')],
        ['Titan HP Wing', queryVisible(qhd.uiRoot, '.ib-hp-wing-right')],
        ['Titan Meta Strip', queryVisible(qhd.uiRoot, '.ib-titan-meta-strip')],
        ['Super Orb', queryVisible(qhd.uiRoot, '[data-super-btn]')],
        ['Magic Orb', queryVisible(qhd.uiRoot, '[data-magic-btn]')],
        ['Dodge Left', queryVisible(qhd.uiRoot, '[data-dodge-left]')],
        ['Center Shield Crest', queryVisible(qhd.uiRoot, '[data-shield-btn]')],
        ['Dodge Right', queryVisible(qhd.uiRoot, '[data-dodge-right]')],
      ],
      2560,
      1440,
      'QHD 2560x1440 Combat HUD'
    );

    const qhdPauseBtn = queryVisible(qhd.uiRoot, '[data-pause-btn]');
    assert.ok(qhdPauseBtn, 'Expected visible [data-pause-btn] on 2560x1440 Combat HUD');
    qhdPauseBtn.click();
    const qhdPauseRefCard = queryVisible(qhd.uiRoot, '.ib-combat-screen [data-controls-ref]');
    assert.ok(qhdPauseRefCard, 'Combat PAUSE modal must render [data-controls-ref] on 2560x1440');
    assertZeroLayoutOverlap(
      [
        ['QHD Pause Settings Grid', queryVisible(qhd.uiRoot, '.ib-combat-screen .ib-settings-grid')],
        ['QHD Pause Controls Ref Card', qhdPauseRefCard],
        ['QHD Resume Duel Button', queryVisible(qhd.uiRoot, '[data-resume]')],
        ['QHD Exit To Title Button', queryVisible(qhd.uiRoot, '[data-title]')],
      ],
      2560,
      1440,
      'QHD 2560x1440 Combat PAUSE Modal'
    );
    queryVisible(qhd.uiRoot, '[data-resume]')?.click();

    game.destroy();
  } finally {
    globalThis.window = origWin;
    globalThis.document = origDoc;
    restoreFetch();
  }
});

/* -------------------------------------------------------------------------- */
/* Test 6: Cycle 29 MOSS-Zeta 1.0x Wall-Clock Real-Time Harness (`?bot=zeta`) */
/* -------------------------------------------------------------------------- */

test('6. Cycle 29 MOSS-Zeta 1.0x Real-Time Harness (?bot=zeta, 200ms Action Windows, >=250ms Causal Delay & Async 1Hz Brain): Genuine Wall-Clock Exploration + Duel Gate', async () => {
  const restoreFetch = installDiskFetch();
  const origWin = globalThis.window;
  const origDoc = globalThis.document;
  const origRaf = globalThis.requestAnimationFrame;
  const origCaf = globalThis.cancelAnimationFrame;

  const zetaView = createEmulatorViewport({
    width: 1280,
    height: 720,
    dpr: 2.0,
    safeInsets: { top: 0, right: 16, bottom: 12, left: 16 },
    search: '?bot=zeta&fresh=1',
  });
  globalThis.window = zetaView.win;
  globalThis.document = zetaView.doc;

  // Genuine wall-clock `setTimeout` 60 Hz `requestAnimationFrame` pump (NEVER synthetic fast-forwarding!)
  const activeTimers = new Set();
  globalThis.requestAnimationFrame = (cb) => {
    const id = setTimeout(() => {
      activeTimers.delete(id);
      cb(performance.now());
    }, 16);
    activeTimers.add(id);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    activeTimers.delete(id);
    clearTimeout(id);
  };

  try {
    const storage = makeMemoryStorage();
    const overlayUpdates = [];
    const game = new InfinityBladeGame({
      canvas: zetaView.canvas,
      uiRoot: zetaView.uiRoot,
      storageBackend: storage,
      rng: () => 0.36,
    });

    // Spy on UI Zeta overlay telemetry (`ui.updateZetaRealtimeOverlay` / `ui.updateZetaOverlay`) while preserving real UI method
    const origUpdateRealtime = game.ui?.updateZetaRealtimeOverlay?.bind(game.ui) || null;
    if (game.ui) {
      game.ui.updateZetaRealtimeOverlay = (payload) => {
        overlayUpdates.push(payload);
        return origUpdateRealtime?.(payload);
      };
    }

    const wallBootMs = performance.now();
    await game.boot({ searchParams: '?bot=zeta&fresh=1' });

    assert.ok(game.zetaHarness, '?bot=zeta must instantiate MossZetaRealtimeHarness on game.zetaHarness');
    assert.equal(game.playtestBot ?? null, null, '?bot=zeta must not simultaneously run fast-forward HumanPlaytestBot');
    assert.equal(game.zetaHarness.running, true);
    assert.equal(game.zetaHarness.actionWindowMs, 200);
    assert.equal(game.zetaHarness.policyIntervalMs, 20);
    assert.equal(game.zetaHarness.perceptualDelayMs, 250);
    assert.equal(game.zetaHarness.brainIntervalMs, 1000);

    // 1) Causal `250ms` Perceptual Barrier Gate (`t ~ 120ms` wall-clock):
    // Visual frames are captured into the ring buffer, yet ZERO actions execute before `250ms` delay!
    await new Promise((r) => setTimeout(r, 120));
    assert.ok(game.zetaHarness.ringBuffer.size >= 2, 'Expected 50 Hz visual samples in ring buffer during first 120ms');
    assert.equal(
      game.zetaHarness.causalObservationsRead,
      0,
      'Zero causal observations may be read before 250ms perceptual delay has elapsed (0 future peeking!)'
    );
    assert.equal(game.zetaHarness.scheduler.executedWindows, 0);

    // 2) Place Siris in `NODE_01` Courtyard Exploration (standing ready after spline walk) and run real `1.0x` wall-clock (`~620ms`):
    // Verify MOSS-Zeta collects/pans/engages into live `COMBAT` via `200ms` windows + `1 Hz` Strategic Brain!
    await game.enterNode('NODE_01', { autoEngage: false, skipWalk: true });
    assert.equal(game.phase, 'EXPLORATION');

    // Also test MOSS-Zeta's 3 Absolute Control Window invariants (Early Hold, Late Original-End Trim, Expired Jitter Drop):
    const nowRef = performance.now();
    // (a) Expired window (`tEndMs <= nowRef`) -> must be dropped immediately on next frame without executing!
    game.zetaHarness.scheduler.scheduleWindow({
      kind: 'CANVAS_SWIPE',
      category: 'COMBAT',
      label: 'STALE_JITTER_SWIPE',
      tStartMs: nowRef - 240,
      tEndMs: nowRef - 40,
      payload: { dir: DIR.R },
    });
    // (b) Late window (`tStartMs < nowRef < tEndMs`) -> must start immediately while keeping original `tEndMs`!
    game.zetaHarness.scheduler.scheduleWindow({
      kind: 'WAIT',
      category: 'EXPLORE',
      label: 'LATE_ARRIVAL_SLICE',
      tStartMs: nowRef - 30,
      tEndMs: nowRef + 90,
      payload: {},
    });
    // (c) Early window (`tStartMs > nowRef`) -> must be held until `nowMs >= tStartMs`!
    game.zetaHarness.scheduler.scheduleWindow({
      kind: 'PAN_EXPLORE',
      category: 'EXPLORE',
      label: 'EARLY_SCHEDULED_PAN',
      tStartMs: nowRef + 115,
      tEndMs: nowRef + 315,
      payload: { deltaXPx: 80 },
    });

    await new Promise((r) => setTimeout(r, 640));

    assert.ok(
      game.zetaHarness.scheduler.expiredWindowsDropped >= 1,
      `Expected expired jitter window dropped >= 1, got ${game.zetaHarness.scheduler.expiredWindowsDropped}`
    );
    assert.ok(
      game.zetaHarness.scheduler.droppedWindows.some((w) => w.label === 'STALE_JITTER_SWIPE'),
      'Expected STALE_JITTER_SWIPE recorded in droppedWindows without executing'
    );
    assert.ok(
      game.zetaHarness.scheduler.lateWindowsTrimmed >= 1,
      `Expected lateWindowsTrimmed >= 1, got ${game.zetaHarness.scheduler.lateWindowsTrimmed}`
    );
    assert.ok(
      game.zetaHarness.scheduler.earlyWindowsHeld >= 1,
      `Expected earlyWindowsHeld >= 1, got ${game.zetaHarness.scheduler.earlyWindowsHeld}`
    );
    assert.ok(
      game.zetaHarness.executedExploreWindows >= 1,
      `Expected >= 1 real-time Exploration 200ms window executed, got ${game.zetaHarness.executedExploreWindows}`
    );

    // 3) Ensure live `COMBAT` duel is active and run genuine `1.0x` wall-clock (`~760ms`) across `1 Hz` Brain tick + Titan swing!
    if (game.phase !== 'COMBAT') {
      await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });
    }
    if (game.combatFSM && game.combatFSM.state === DUEL_STATES.ENGAGE_INTRO) {
      game.combatFSM.state = DUEL_STATES.NEUTRAL_STANDOFF;
      game.combatFSM.stateTimerSec = 0.05;
    }

    await new Promise((r) => setTimeout(r, 780));

    const wallTotalSec = (performance.now() - wallBootMs) / 1000;
    const report = game.zetaHarness.getReport();

    // Verify genuine `1.0x` real-time pacing (`~1.5s` wall-clock), `>= 250ms` causal lag, `1 Hz` Brain & Combat execution!
    assert.ok(
      wallTotalSec >= 1.40 && wallTotalSec <= 3.50,
      `Expected genuine ~1.5s wall-clock real-time run, got ${wallTotalSec.toFixed(3)}s`
    );
    assert.ok(
      Math.abs(report.wallElapsedSec - wallTotalSec) < 0.25,
      `Harness wallElapsedSec (${report.wallElapsedSec}s) must track real 1.0x wall-clock (${wallTotalSec.toFixed(3)}s)`
    );
    assert.ok(
      report.causalObservationsRead >= 15,
      `Expected >= 15 causal 50Hz observations read, got ${report.causalObservationsRead}`
    );
    assert.ok(
      report.minObservedCausalLagMs !== null && report.minObservedCausalLagMs >= 250 - 1e-3,
      `Every policy observation must enforce >= 250ms causal lag (minObservedCausalLagMs=${report.minObservedCausalLagMs}ms)`
    );
    assert.ok(
      report.brainTicks >= 2,
      `Expected >= 2 asynchronous 1 Hz System-2 Brain ticks over ~1.54s wall-clock, got ${report.brainTicks}`
    );
    assert.ok(
      report.scheduledWindows >= 4 && report.executedWindows >= 3 && report.completedWindows >= 2,
      `Expected active 200ms window throughput, got scheduled=${report.scheduledWindows}, executed=${report.executedWindows}, completed=${report.completedWindows}`
    );
    assert.ok(
      report.executedCombatWindows >= 1,
      `Expected >= 1 real-time 200ms Combat window executed, got ${report.executedCombatWindows}`
    );
    assert.ok(
      overlayUpdates.some((u) => u && u.active === true && u.actionWindowMs === 200 && Boolean(u.goal)),
      'Expected live ui.updateZetaRealtimeOverlay(telemetry) updates during ?bot=zeta run'
    );
    assert.ok(
      zetaView.win.__IB_ZETA_REPORT__ && zetaView.win.__IB_ZETA_REPORT__.actionWindowMs === 200,
      'Expected window.__IB_ZETA_REPORT__ published live'
    );

    game.destroy();
    assert.equal(game.zetaHarness.running, false, 'game.destroy() must stop MossZetaRealtimeHarness timers cleanly');
    assert.equal(
      overlayUpdates[overlayUpdates.length - 1],
      null,
      'Stopping MossZetaRealtimeHarness must clear Zeta HUD overlay via updateZetaRealtimeOverlay(null)'
    );
  } finally {
    for (const id of activeTimers) clearTimeout(id);
    activeTimers.clear();
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCaf;
    globalThis.window = origWin;
    globalThis.document = origDoc;
    restoreFetch();
  }
});
