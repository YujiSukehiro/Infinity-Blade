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
