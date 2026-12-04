/**
 * Ebbsworn — Canonical Store & Inventory Modal Alias (`store_inventory_modal.js`)
 * Re-exports `CharacterStoreUI` (and `StoreInventoryModal` alias) plus `STORE_CATEGORIES`,
 * `ELEMENT_BADGE_META`, and `computeItemStatDeltas`.
 */

export {
  CharacterStoreUI,
  CharacterStoreUI as StoreInventoryModal,
  STORE_CATEGORIES,
  ELEMENT_BADGE_META,
  computeItemStatDeltas,
  resolveEquipFoleyCue,
} from "./character_store_ui.js";
