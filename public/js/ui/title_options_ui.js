/**
 * Infinity Blade (2010, v1.0–v1.4) — Title & Options 5-Slot Save Backup Helper (`title_options_ui.js`)
 * Provides shared DOM markup and event wiring for `[data-export-save]` and `[data-import-save]`
 * across both the Title Screen top bar and the Store `OPTIONS & LINEAGE SETTINGS` modal.
 */

export { TitleScreen } from "./title_screen.js";
export { CharacterStoreUI } from "./character_store_ui.js";

export function buildSaveBackupRowHTML({ compact = false } = {}) {
  if (compact) {
    return `
      <div class="ib-backup-btn-pair">
        <button type="button" class="ib-btn ib-backup-btn" data-export-save title="Export 5-Slot Save Backup JSON">EXPORT SAVE</button>
        <button type="button" class="ib-btn ib-btn-cyan ib-backup-btn" data-import-save title="Import 5-Slot Save Backup JSON">IMPORT SAVE</button>
        <input type="file" accept=".json,application/json" data-import-save-file style="display:none;" />
      </div>
    `;
  }
  return `
    <div class="ib-settings-row" style="grid-column: 1 / -1;">
      <span>5-SLOT SAVE BACKUP (JSON)</span>
      <div class="ib-backup-btn-pair">
        <button type="button" class="ib-btn ib-btn-gold ib-backup-btn" data-export-save>EXPORT BACKUP</button>
        <button type="button" class="ib-btn ib-btn-cyan ib-backup-btn" data-import-save>IMPORT BACKUP</button>
        <input type="file" accept=".json,application/json" data-import-save-file style="display:none;" />
      </div>
    </div>
  `;
}

export function bindSaveBackupControls(containerEl, { onAction = () => {}, audio = null } = {}) {
  if (!containerEl) return;
  const expBtn = containerEl.querySelector("[data-export-save]");
  const impBtn = containerEl.querySelector("[data-import-save]");
  const fileInput = containerEl.querySelector("[data-import-save-file]");

  expBtn?.addEventListener("click", (e) => {
    e?.stopPropagation?.();
    audio?.playSFX?.("ui_equip");
    onAction("EXPORT_SAVE_BACKUP", {});
  });

  impBtn?.addEventListener("click", (e) => {
    e?.stopPropagation?.();
    audio?.playSFX?.("ui_tap");
    const directJson =
      e?.json ??
      e?.detail?.json ??
      impBtn.getAttribute?.("data-import-json") ??
      impBtn.dataset?.importJson ??
      null;
    if (directJson !== null && directJson !== undefined && directJson !== "") {
      onAction("IMPORT_SAVE_BACKUP", { json: directJson });
      return;
    }
    if (fileInput && typeof fileInput.click === "function") {
      fileInput.click();
    }
  });

  fileInput?.addEventListener("change", async (e) => {
    const file = e?.target?.files?.[0];
    if (!file) return;
    try {
      const text = typeof file.text === "function" ? await file.text() : "";
      onAction("IMPORT_SAVE_BACKUP", { json: text });
    } catch {
      onAction("IMPORT_SAVE_BACKUP", { json: "{invalid" });
    }
    if (e?.target) e.target.value = "";
  });
}

/**
 * Resolves the active local / LAN play URL without making any network requests.
 */
export function resolveLanPlayUrl(win = null) {
  const w = win || (typeof window !== "undefined" ? window : null);
  const rawOrigin = w?.location?.origin || "";
  if (rawOrigin && rawOrigin !== "null" && /^https?:\/\//i.test(rawOrigin)) {
    return rawOrigin;
  }
  const href = w?.location?.href || "";
  if (href && /^https?:\/\//i.test(href)) {
    try {
      return new URL(href).origin;
    } catch {}
  }
  return "http://localhost:8080";
}

/**
 * Generates a deterministic offline 21×21 QR-style Finder-Pattern SVG matrix (`$0.00`, `0` network calls).
 */
export function buildFinderMatrix21SVG(urlString = "http://localhost:8080") {
  const N = 21;
  const grid = Array.from({ length: N }, () => Array(N).fill(false));
  const reserved = Array.from({ length: N }, () => Array(N).fill(false));

  const stampFinder7x7 = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || r >= N || c < 0 || c >= N) continue;
        reserved[r][c] = true;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onRing = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        grid[r][c] = inOuter && (onRing || inCore);
      }
    }
  };

  stampFinder7x7(0, 0);
  stampFinder7x7(0, N - 7);
  stampFinder7x7(N - 7, 0);

  // Canonical timing strips along row 6 and col 6
  for (let i = 8; i <= 12; i += 1) {
    reserved[6][i] = true;
    reserved[i][6] = true;
    grid[6][i] = i % 2 === 0;
    grid[i][6] = i % 2 === 0;
  }

  // Deterministic FNV-1a + xorshift32 fill for remaining data cells
  let hash = 2166136261 >>> 0;
  const str = String(urlString || "");
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  let state = (hash || 0x9e3779b9) >>> 0;
  const nextBit = () => {
    state ^= (state << 13) >>> 0;
    state ^= state >>> 17;
    state ^= (state << 5) >>> 0;
    state >>>= 0;
    return (state & 1) === 1;
  };

  const cmds = [];
  for (let r = 0; r < N; r += 1) {
    for (let c = 0; c < N; c += 1) {
      if (!reserved[r][c]) {
        grid[r][c] = nextBit();
      }
      if (grid[r][c]) {
        cmds.push(`M${c},${r}h1v1h-1z`);
      }
    }
  }

  return `<svg class="ib-lan-qr-svg" data-lan-finder-svg="21x21" viewBox="0 0 21 21" width="38" height="38" shape-rendering="crispEdges" aria-hidden="true"><rect width="21" height="21" fill="#07111f"/><path d="${cmds.join("")}" fill="#eaf6ff"/></svg>`;
}

export function buildLanPlayCardHTML({ url = null, win = null } = {}) {
  const resolvedUrl = escapeAttr(url || resolveLanPlayUrl(win));
  const qrSvg = buildFinderMatrix21SVG(resolvedUrl);
  return `
    <div class="ib-settings-row ib-lan-play-card" data-lan-play-card style="grid-column: 1 / -1;">
      <div class="ib-lan-card-left">
        <div class="ib-lan-qr-frame">${qrSvg}</div>
        <div class="ib-lan-copy-stack">
          <div class="ib-lan-url-line" data-lan-url>${resolvedUrl}</div>
          <div class="ib-lan-pwa-tip" data-lan-tip>Safari -&gt; Share -&gt; Add to Home Screen</div>
        </div>
      </div>
      <button type="button" class="ib-btn ib-btn-gold ib-backup-btn" data-copy-lan-url data-lan-url-value="${resolvedUrl}">COPY IPHONE URL</button>
    </div>
  `;
}

export function bindLanPlayControls(containerEl, { onAction = () => {}, audio = null } = {}) {
  if (!containerEl) return;
  const copyBtn = containerEl.querySelector("[data-copy-lan-url]");
  if (!copyBtn) return;

  copyBtn.addEventListener("click", (e) => {
    e?.stopPropagation?.();
    const doc = containerEl.ownerDocument;
    const url =
      copyBtn.getAttribute?.("data-lan-url-value") ||
      resolveLanPlayUrl(doc?.defaultView || null);

    try {
      globalThis.navigator?.clipboard?.writeText?.(url)?.catch?.(() => {});
    } catch {}

    audio?.playSFX?.("ui_mastered");
    copyBtn.setAttribute?.("data-copied", "true");
    copyBtn.textContent = "IPHONE URL COPIED ✓";

    // Render emerald validation toast into root `.ib-achievement-toast` if mounted
    let root = containerEl;
    while (root?.parentNode) root = root.parentNode;
    const toastEl = root?.querySelector?.(".ib-achievement-toast") || null;
    if (toastEl && doc) {
      toastEl.innerHTML = "";
      toastEl.classList.remove("is-hidden", "is-crimson", "is-key-prompt");
      toastEl.classList.add("is-emerald");

      const orb = doc.createElement("span");
      orb.className = "ib-ach-trophy-orb";
      orb.setAttribute("aria-hidden", "true");
      orb.textContent = "✓";

      const copy = doc.createElement("span");
      copy.className = "ib-ach-copy";
      const kicker = doc.createElement("span");
      kicker.className = "ib-ach-kicker";
      kicker.textContent = "PLAY ON IPHONE / IPAD";
      const headline = doc.createElement("span");
      headline.className = "ib-ach-headline";
      headline.textContent = "IPHONE URL COPIED";

      copy.append(kicker, headline);
      toastEl.append(orb, copy);
      toastEl.style.display = "flex";
    }

    onAction("COPY_LAN_URL", { url, toast: "IPHONE URL COPIED" });
  });
}

function escapeAttr(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
