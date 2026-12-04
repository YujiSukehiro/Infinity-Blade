# De-IP Inventory — everything carrying the source game's identity

Target identity: **EBBSWORN** (see `docs/ORIGINAL_GAME_BIBLE.md`). This file lists what must change, how much of it there is, what each term becomes, and a conversion order that keeps `node --test tests/test_*.mjs` green.

Method: case-insensitive regex scan of text files (`.js .mjs .json .html .css .md .py .sh .swift .plist .webmanifest .pbxproj`) under `public/` (excluding `public/vendor/`), `ios/`, `tests/`, `tools/`, `docs/`, `scripts/`, plus `README.md` and `package.json`. Binary assets were not opened; they are inventoried by filename and category only. Counts are regex matches, not lines. Nothing in the repo was modified, and the test suite was not run during this analysis.

---

## 1. Headline numbers

| Measure | Count |
|---|--:|
| Text files containing at least one source-identity term | **199** |
| Total matches | **22,211** |
| of which unambiguous source terms ("strong": title, credits, character, place, lore, language, item names) | **11,223** |
| of which source jargon that is also an ordinary word (`titan` 7,244; `bloodline` 1,684) | 8,928 |
| of which internal `ib-` CSS/DOM prefix | 2,060 |
| Asset files whose **filename** carries a source term | **122** (of 650 under `public/assets/`) |
| Distinct code identifiers containing a source term (`public/js`, `tests`, cinema choreography) | **939** |
| Test files affected | **37 of 37** (33 read source files as text) |
| Test assertion lines mentioning a source term | **1,027**; 80 of 302 test titles |
| Asset files that depict source characters or places and need regenerating | about **470** (section 6) |

By area:

| Area | Files | All matches | Strong |
|---|--:|--:|--:|
| `public/` | 53 | 9,632 | 3,657 |
| `tests/` | 37 | 5,737 | 2,619 |
| `tools/` | 86 | 4,168 | 2,993 |
| `docs/` | 12 | 2,546 | 1,843 |
| `README.md` | 1 | 58 | 42 |
| `ios/` | 5 | 40 | 40 |
| `scripts/` | 4 | 27 | 26 |
| `package.json` | 1 | 3 | 3 |

By term family (all areas):

| Family | Matches |
|---|--:|
| Enemy word `titan` | 7,244 |
| Hero (`siris`, `ausar`) | 3,307 |
| Bosses (Archarin, Ealoseum, Kuero, Gortoel, Zero Mech, Dark Knight, Blood Slave) | 2,421 |
| `ib-` prefix | 2,060 |
| Final lord (`god king`, `raidriar`) | 1,875 |
| Run word `bloodline` | 1,684 |
| Title and app ids (`infinity blade`, `ib1`, `ib1_2010`, `ibapp`, bundle id) | 1,375 |
| Lore nouns (Deathless, Lantimor, Dark Citadel, Dragoor, QIP, soul cell, rebirth chamber, X-SC2, XOS-7, named regular enemies, Negative Bloodline) | 1,349 |
| Invented language (`pangean`, oath text) | 500 |
| Distinctive item names as quoted strings | 356 |
| Studio / publisher credits | 40 |

Not in the scan scope but also affected: `build/` and `assets_src/` (about 1,600 further matching lines; `assets_src/voices/` has folders named after source characters), the repository folder name itself, and git history (25 of 85 commit subjects name source characters).

---

## 2. Grouped by kind

### 2.1 User-visible strings (highest priority)

| Where | What | Matches (all / strong) |
|---|---|--:|
| `public/index.html` | `<title>`, PWA meta names, description crediting the original studio, canvas aria-label, noscript text | 12 / 9 |
| `public/manifest.json`, `public/manifest.webmanifest` | `name`, `short_name`, `description` | 4 / 4 each |
| `public/assets/data/voice_lines.json` + `public/js/data/dialogue_pangean.js` | 33 voice lines (English, invented-language text, speaker names), 9 voice profiles, 18 cutscene chapter titles and subtitles, the canonical oath | 535 + 484 |
| `public/assets/data/enemies_catalog.json` + `public/js/data/enemies_db.js` | 28 enemy display names, 62 procedural name parts (two name the source world and lord), `gameTitle` | 151 + 433 |
| `public/assets/data/items_catalog.json` + `public/js/data/items_db.js` | 146 item names + 10 seasonal skins, descriptions, unlock text, `game` field | 426 + 289 |
| `public/assets/data/castle_nodes.json` + `public/js/data/castle_graph.js` | 22 location names, `citadelName`, 4 lighting-zone names | 278 + 330 |
| `public/js/game/achievements.js` | 15 achievement titles and descriptions | 59 / 37 |
| `public/js/ui/*.js` (10 files) | HUD labels, title screen credits, victory/defeat cards ("Bloodline N"), cutscene subtitles, store text | 1,141 / 142 |
| `public/js/main.js`, `combat_fsm.js`, `bloodlines.js`, `cutscene_director.js` | Toasts, prompts, chapter cards built in code | see table |
| `public/css/style.css` | Comment text and a few `content:` strings (5 language, 2 hero) | 965 / 7 |
| `README.md`, `ios/.../README_XCODE.md`, `Info.plist` display name | Title, "1:1 recreation" claims, studio credits | 58, 10, 4 |

Note the four data catalogs each exist twice (JSON under `public/assets/data/` and a JS module under `public/js/data/`). Both copies must change in the same commit; 15 test files read the JSON copies.

### 2.2 Persistent identifiers (change with a migration, not a plain rename)

| Identifier | Location | Proposed | Note |
|---|---|---|---|
| `ib1_2010_save_slot_`, `ib1_2010_global_settings`, `ib1_2010_career_stats_` | `public/js/game/save_system.js` (localStorage) | `ebbsworn_save_slot_`, `ebbsworn_settings`, `ebbsworn_career_` | Read old key once, write new, delete old |
| `ib_device_asset_pack_v1` | `public/js/engine/device_asset_store.js` | `ebb_asset_pack_v1` | Old store can simply be deleted |
| `infinity-blade-ib1-pwa-v50` (+ 14 legacy names) | `public/sw.js` | `ebbsworn-pwa-v1`; append every old name to `LEGACY_CACHE_NAMES` | Otherwise installed PWAs keep serving old assets |
| `infinity_blade_5slot_backup.json` | save export filename | `ebbsworn_saves.json` | Keep importing the old shape |
| `ibapp://` URL scheme | `ios/.../GameWebView.swift` | `ebbapp://` | |
| `com.local.infinityblade.ib1`, `InfinityBlade`, `InfinityBladeApp` | `Info.plist`, `project.pbxproj`, Swift | `com.local.ebbsworn`, `Ebbsworn`, `EbbswornApp` | New bundle id = new app on device |
| `infinity-blade-ib1-recreation` | `package.json` name; description says "1:1 recreation" | `ebbsworn` | |
| Save-slot fields `godKingKills`, `defeatedGodKing`, `soulCellsCleared`, `obeliskUnlocked`, `reachedNegativeBloodline10`, `bloodline`, mode `'NegativeBloodline'` | save schema | `keeperKills`, `defeatedKeeper`, `throatBossesCleared`, `tideDoorOpen`, `reachedSpringTide10`, `ebb`, `'SpringTide'` | Bump save schema version; map old fields on load |
| Achievement ids (`ach_*`), ending codes `ENDING_A/B/C`, event types `ENDING_A_JOIN_RAIDRIAR`, `ENDING_B_GOD_KING_SLAIN`, `ENDING_C_ARCHARIN_SLAIN` | `achievements.js`, `bloodlines.js` | `ENDING_TEND`, `ENDING_BREAK`, `ENDING_ROOT`; events `..._TEND_LIGHT`, `..._KEEPER_SLAIN`, `..._CANTOR_SLAIN` | Stored in saves |

### 2.3 Asset filenames (122 files)

| Folder | Files with source term in name | Pattern | Proposed |
|---|--:|---|---|
| `public/assets/audio/vo/` | 31 of 33 | `vo_NN_<character>_<line>.m4a` | New line set; `vo_NN_<renn|keeper|pell|...>_<slug>.m4a` |
| `public/assets/audio/sfx/` | 29 of 112 | `vox_siris_*`, `vox_raidriar_*`, `vox_titan_*`, `titan_*`, `infinity_blade_swing` | `vox_hero_*`, `vox_keeper_*`, `vox_foe_*`, `foe_*`, `relic_blade_swing` |
| `public/assets/models/characters/` | 28 of 29 | `titan_01..28.glb` | `foe_01..28.glb` |
| `public/assets/models/equipment/` | 9 of 159 | `siris_arm_01..09.glb` | `hero_rig_01..09.glb` |
| `public/assets/video/cutscenes/` | 7 of 18 | `SCENE_02_BLOODLINE_VOW`, `SCENE_07A_OBELISK_ACTIVATE`, `SCENE_07B_KUERO_INTRO`, `..GORTOEL..`, `..EALOSEUM`, `SCENE_08A_ZEROMECH_INTRO`, `SCENE_08B_ARCHARIN_REVEAL` | See scene map, section 4.6 |
| `public/assets/audio/cutscenes/` | 7 of 18 | Same scene ids | Same |
| `public/assets/models/arenas/` | 6 of 22 | `node_14a_obelisk_rotunda`, `node_15/16/17_soul_cell_<name>`, `node_18_rebirth_chamber`, `arena_coliseum` | `node_14a_tide_door`, `node_15_counting_vault`, `node_16_windlass_pit`, `node_17_brine_cistern`, `node_18_root`, `arena_dry_dock` |
| `public/assets/textures/` | 4 of 75 | `mat_deathless_gold_platinum_*` | `mat_lens_brass_*`; also retire `mat_aegis_infinity_*`, `mat_scifi_rebirth_ceramic_*`, `sky_throne_golden`, `sky_rebirth_cavern` |
| `public/assets/models/props/` | 1 of 6 | `prop_obelisk.glb` | `prop_tide_lock.glb` |
| Other paths | 14 | `ios/InfinityBladeWrapper/` (5 files + folder + `.xcodeproj`), `public/js/game/bloodlines.js`, `public/js/data/dialogue_pangean.js`, 4 `tools/qa/render_*{siris,titans,bloodline}*.py`, `tools/audio_builders/build_pangean_voices.py`, 2 `docs/research/images/*` | `ios/EbbswornWrapper/`, `cycles.js`, `dialogue_skerrant.js`, etc. |

Every asset path is also listed in `public/assets/asset_manifest.json` (path, bytes, hash) and referenced from `public/sw.js`; regenerate the manifest with `tools/build_asset_manifest.py` after any rename.

Names inside binaries: at least 50 animation clip names carry source names (`Raidriar_Blade_Skyward`, `Titan_Unblockable_Sky_Cleave`, `ZeroMech_Hydraulic_Slam`, `Archarin_Mirror_Fury`, `GodKing_Infinity_Flurry`, `Siris_*`). They are embedded in the `.glb` JSON chunks and referenced from `animation_manifest.js`, `combat_fsm.js`, the cutscene data and tests. They change only by re-exporting the clips.

### 2.4 Code identifiers (939 distinct)

Most frequent, with a neutral replacement. Neutral names are recommended for code so that a later theme change never touches code again; themed words live only in data.

| Family | Examples (occurrences) | Replace with |
|---|---|---|
| `titan` | `titan` (1,047), `titanId` (298), `Titan` (285), `dbTitan` (133), `titanSpec` (113), `titanPos` (85), `titanAnim` (73), `startTitanChain` (71), `arenaTitanCtrl` (71), `TITAN_WINDUP` (67), `TITAN_ACTIVE_SWING` (60), `getTitanById` (46), `TITANS_DB` (38), `MP_PLAYABLE_TITANS` (37), ids `titan_01..28` | `foe`, `foeId`, `Foe`, `FOE_WINDUP`, `FOES_DB`, `foe_01..28` |
| `siris` | `siris` (709), `Siris` (209), `sirisPos` (127), `sirisAnim` (73), `sirisInst` (49) | `hero`, `Hero`, `heroPos`, `heroAnim` |
| `bloodline` | `bloodline` (338), `Bloodline` (164), `BLOODLINE_CARD` (38), `reachedNegativeBloodline10` (36), module `bloodlines.js` | `cycle` in code (display "Ebb"), `CYCLE_CARD`, `cycles.js` |
| Title | `InfinityBladeGame` (141), `InfinityBladeRenderer` (71), `Infinity`/`infinity` (277) | `Game`, `Renderer`; `relic` for the key blade |
| Final lord | `Raidriar` (186), `raidriar` (49), `godKingKills` (41), `defeatedGodKing` (36), `resolveGodKingMidFightChoice`, `completeGodKingVictory` | `Keeper`, `keeperKills`, `defeatedKeeper`, `resolveLensChoice`, `completeKeeperVictory` |
| Bosses | `Archarin` (89), `gortoel`/`Gortoel` (113), `ealoseum`/`Ealoseum` (111), `kuero`/`Kuero` (106), `ZeroMech_*` | `Cantor`, `Windlass`, `Briner`, `Tallywife`, `Bellman_*` |
| Lore | `Obelisk`/`obelisk` (116), `soulCellsCleared` (46), `obeliskUnlocked` (45), `Deathless` (67), `Dragoor` (43) | `TideDoor`, `throatBossesCleared`, `tideDoorOpen` |
| Language | `Pangean`/`pangean` (92), `pangeanText` (39) | `Skerrant`, `cantText` |
| Scene ids | `SCENE_02_BLOODLINE_VOW` (71), `SCENE_08B_ARCHARIN_REVEAL` (32), 16 more | Section 4.6 |
| Profile ids | `SIRIS_DESCENDANT`, `PROLOGUE_ANCESTOR`, `RAIDRIAR_GOD_KING`, `EALOSEUM_KING`, `KUERO_KING`, `GORTOEL_GIANT`, `ZERO_MECH_SYNTH`, `ARCHARIN_BLOOD_SLAVE`, `TITAN_KNIGHT_TAUNT` | `HERO_PILOT`, `WREN_MATE`, `KEEPER`, `BRINER`, `TALLYWIFE`, `WINDLASS`, `BELLMAN`, `CANTOR`, `WRECKER_BARK` |
| CSS/DOM | `ib-*` classes and `--ib-*` custom properties (2,060 uses; 918 in `style.css`, the rest in `public/js/ui/*`, `main.js`, `index.html`, tests) | `eb-*`, `--eb-*` |

### 2.5 Test assertions

- All 37 test files match; 5,737 matches; 1,027 assertion lines and 80 of 302 test titles name a source term.
- 33 test files read repository files as text (`readFileSync`) and assert on substrings, so a rename in `public/` usually breaks a test even when behaviour is unchanged.
- 15 test files load the JSON catalogs and assert on names, ids, counts and exact dialogue.
- Heaviest: `test_combat.mjs` (1,056), `test_world_progression.mjs` (684), `test_human_story_branches.mjs` (623), `test_enemies_ai.mjs` (598), `test_engine.mjs` (518), `test_full_game_loop.mjs` (394), `test_ui_14_screens.mjs` (246), `test_bespoke_character_animations_v45.mjs` (231).
- `test_ios_pwa_parity.mjs` (78 title matches) pins the cache name, the URL scheme, the bundle strings and the manifest names.
- `test_asset_integrity.mjs` pins asset paths and counts (not hashes of content beyond the manifest).
- `test_human_story_branches.mjs` and `test_world_progression.mjs` encode the source plot (join/refuse branch, three sealed bosses, ancestor reveal). These need rewriting to the new story beats, not renaming.

### 2.6 Docs

| File | Matches | Action |
|---|--:|---|
| `docs/research/00..06_*.md` (7 files) | 2,220 | These are a design study of the source game. **Delete from the repo**, do not rename. |
| `docs/research/images/*.png` (8), `docs/reference_standards/*.jpg` (4) | not opened | Filenames indicate source-game reference sheets (`spec_05_infinity_blade_and_god_king_ortho.png`). Review by eye; delete anything derived from the source game. |
| `docs/OVERNIGHT_RATCHET_LOG.md` | 227 | Historical log. Archive outside the repo or delete. |
| `docs/QUALITY_BENCHMARK_RUBRIC.md` | 39 | Rewrite examples against the new bible. |
| `docs/CONTRACTS.md` | 27 | Rename identifiers when the code renames land. |
| `docs/CINEMA_UNIFICATION_CHECKPOINT.md`, `docs/CLAUDE_HANDOFF_FORGE_V4.md`, `docs/FORGE_V4_CHECKPOINT.md` | 19, 14, 0 | Update or archive. |
| `README.md` | 58 | Rewrite; remove "1:1 faithful recreation" and studio credit lines. |
| `ios/InfinityBladeWrapper/README_XCODE.md` | 10 | Rewrite with new names. |
| `tools/` (86 files, 4,168 matches) | | Generation prompts and reports. `tools/mesh_builders/build_characters.py` (522), `tools/forge_cinema/cinema_choreography.js` (353), `tools/qa/audit_all_150_clips_physics.py` (651) and the `tools/forge_audio/*` voice scripts hold character descriptions and line text used to generate assets. They must be rewritten before regeneration, otherwise the pipeline reproduces the old characters. |

---

## 3. Per-file counts

Columns: All = every match; Strong = unambiguous source terms; then per family. "Run word" = `bloodline`, "Enemy word" = `titan`.

| File | All | Strong | Title | Credit | Final lord | Hero | Bosses | Lore | Lang | Items | Run word | Enemy word | `ib-` |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| `public/js/main.js` | 1717 | 523 | 22 |  | 46 | 374 | 54 | 13 | 14 |  | 105 | 1039 | 50 |
| `public/css/style.css` | 965 | 7 |  |  |  | 2 |  |  | 5 |  | 12 | 28 | 918 |
| `public/assets/data/voice_lines.json` | 535 | 439 | 8 |  | 109 | 132 | 119 | 28 | 43 |  | 14 | 82 |  |
| `public/js/data/dialogue_pangean.js` | 484 | 376 | 11 |  | 90 | 119 | 105 | 27 | 24 |  | 26 | 82 |  |
| `public/js/combat/combat_fsm.js` | 480 | 104 | 24 |  | 44 | 4 | 23 | 8 |  | 1 | 8 | 368 |  |
| `public/js/data/enemies_db.js` | 433 | 89 | 8 |  | 25 |  | 27 | 20 | 5 | 4 | 49 | 295 |  |
| `public/assets/data/items_catalog.json` | 426 | 250 | 10 |  | 10 | 9 | 22 | 41 |  | 158 | 165 | 11 |  |
| `public/js/game/cutscene_director.js` | 360 | 248 | 30 |  | 39 | 93 | 42 | 22 | 22 |  | 8 | 104 |  |
| `public/js/audio/combat_vocals.js` | 337 | 193 | 1 |  | 41 | 129 | 2 | 20 |  |  | 1 | 143 |  |
| `public/js/data/castle_graph.js` | 330 | 163 | 7 |  | 11 | 55 | 41 | 48 | 1 |  | 15 | 152 |  |
| `public/js/game/bloodlines.js` | 312 | 105 | 9 |  | 30 |  | 37 | 26 | 2 | 1 | 62 | 145 |  |
| `public/js/data/items_db.js` | 289 | 247 | 15 |  | 14 | 2 | 24 | 44 |  | 148 | 29 | 13 |  |
| `public/assets/data/castle_nodes.json` | 278 | 125 | 4 |  | 11 | 42 | 29 | 38 | 1 |  | 1 | 152 |  |
| `public/js/ui/combat_hud.js` | 229 | 6 |  |  |  | 6 |  |  |  |  | 3 | 67 | 153 |
| `public/js/qa/human_playtest_bot.js` | 194 | 57 | 1 |  | 9 | 43 | 4 |  |  |  | 18 | 74 | 45 |
| `public/js/ui/character_store_ui.js` | 191 | 0 |  |  |  |  |  |  |  |  | 6 | 9 | 176 |
| `public/js/ui/cutscene_player.js` | 156 | 84 | 1 | 2 | 14 | 3 | 25 | 11 | 28 |  | 13 |  | 59 |
| `public/assets/data/enemies_catalog.json` | 151 | 62 | 9 |  | 9 |  | 19 | 17 | 4 | 4 | 9 | 80 |  |
| `public/js/ui/victory_defeat_modals.js` | 143 | 23 | 2 |  | 15 |  | 2 | 3 | 1 |  | 33 | 1 | 86 |
| `public/js/ui/arena_pvp_hud.js` | 141 | 4 | 1 |  |  |  | 2 | 1 |  |  |  | 68 | 69 |
| `public/js/game/save_system.js` | 134 | 89 | 7 |  | 22 |  | 42 | 18 |  |  | 45 |  |  |
| `public/js/combat/enemy_ai.js` | 133 | 49 | 7 |  | 19 |  | 20 | 3 |  |  | 12 | 72 |  |
| `public/assets/asset_manifest.json` | 122 | 76 | 2 |  | 16 | 27 | 23 | 8 |  |  | 3 | 43 |  |
| `public/js/ui/ui_manager.js` | 120 | 13 | 5 |  | 6 |  |  | 1 | 1 |  | 14 | 10 | 83 |
| `public/js/world/exploration_controller.js` | 105 | 63 | 16 |  | 3 | 2 | 23 | 19 |  |  | 29 | 13 |  |
| `public/js/game/animation_manifest.js` | 103 | 30 | 1 |  | 7 |  | 21 | 1 |  |  |  | 73 |  |
| `public/js/engine/renderer_pbr.js` | 95 | 20 | 2 |  |  | 13 |  | 4 |  | 1 | 34 | 41 |  |
| `public/js/audio/character_audio_profiles.js` | 78 | 13 | 3 |  | 2 | 4 | 2 | 2 |  |  |  | 65 |  |
| `public/js/ui/exploration_hud.js` | 63 | 3 | 3 |  |  |  |  |  |  |  |  | 7 | 53 |
| `public/js/qa/moss_zeta_realtime_harness.js` | 60 | 13 | 1 |  | 6 | 3 | 1 | 1 | 1 |  | 10 | 11 | 26 |
| `public/js/audio/webaudio_mixer.js` | 60 | 13 | 2 |  |  | 8 | 1 | 2 |  |  | 2 | 45 |  |
| `public/js/engine/camera_rails.js` | 60 | 1 |  |  |  | 1 |  |  |  |  |  | 59 |  |
| `public/js/game/achievements.js` | 59 | 37 | 2 |  | 15 |  | 15 | 4 |  | 1 | 18 | 4 |  |
| `public/js/ui/title_options_ui.js` | 56 | 1 | 1 |  |  |  |  |  |  |  | 2 |  | 53 |
| `public/js/game/progression_xp.js` | 53 | 26 | 12 |  | 1 | 2 | 9 | 2 |  |  | 20 | 7 |  |
| `public/js/ui/title_screen.js` | 41 | 7 | 3 | 3 |  |  |  | 1 |  |  | 4 | 1 | 29 |
| `public/js/data/spells_db.js` | 41 | 10 | 7 | 1 | 1 | 1 |  |  |  |  |  | 31 |  |
| `public/sw.js` | 39 | 37 | 35 |  |  | 1 |  |  | 1 |  | 1 | 1 |  |
| `public/index.html` | 12 | 9 | 8 | 1 |  |  |  |  |  |  |  |  | 3 |
| `public/js/combat/gestures.js` | 8 | 7 | 7 |  |  |  |  |  |  |  |  | 1 |  |
| `public/js/combat/magic_runes.js` | 8 | 8 | 8 |  |  |  |  |  |  |  |  |  |  |
| `public/assets/textures/textures_manifest.json` | 7 | 7 |  |  |  |  |  | 7 |  |  |  |  |  |
| `public/js/audio/sound_engine.js` | 5 | 1 | 1 |  |  |  |  |  |  |  |  | 4 |  |
| `public/manifest.json` | 4 | 4 | 3 |  |  |  |  | 1 |  |  |  |  |  |
| `public/manifest.webmanifest` | 4 | 4 | 3 |  |  |  |  | 1 |  |  |  |  |  |
| `public/js/combat/combo_tracker.js` | 2 | 2 | 2 |  |  |  |  |  |  |  |  |  |  |
| `public/js/engine/pbr_shaders.js` | 2 | 2 |  |  |  |  |  | 2 |  |  |  |  |  |
| `public/js/engine/vfx_trails.js` | 2 | 2 |  |  | 1 |  | 1 |  |  |  |  |  |  |
| `public/js/ui/store_inventory_modal.js` | 1 | 1 | 1 |  |  |  |  |  |  |  |  |  |  |
| `public/js/input/gamepad_controller.js` | 1 | 1 | 1 |  |  |  |  |  |  |  |  |  |  |
| `public/js/game/combat_state_machine.js` | 1 | 1 | 1 |  |  |  |  |  |  |  |  |  |  |
| `public/js/engine/gltf_loader.js` | 1 | 1 |  |  | 1 |  |  |  |  |  |  |  |  |
| `public/js/engine/device_asset_store.js` | 1 | 1 | 1 |  |  |  |  |  |  |  |  |  |  |
| `ios/InfinityBladeWrapper/InfinityBlade.xcodeproj/project.pbxproj` | 22 | 22 | 22 |  |  |  |  |  |  |  |  |  |  |
| `ios/InfinityBladeWrapper/README_XCODE.md` | 10 | 10 | 10 |  |  |  |  |  |  |  |  |  |  |
| `ios/InfinityBladeWrapper/Info.plist` | 4 | 4 | 4 |  |  |  |  |  |  |  |  |  |  |
| `ios/InfinityBladeWrapper/GameWebView.swift` | 3 | 3 | 3 |  |  |  |  |  |  |  |  |  |  |
| `ios/InfinityBladeWrapper/InfinityBladeApp.swift` | 1 | 1 | 1 |  |  |  |  |  |  |  |  |  |  |
| `README.md` | 58 | 42 | 11 | 2 | 6 | 1 | 6 | 11 | 5 |  | 6 | 10 |  |
| `package.json` | 3 | 3 | 3 |  |  |  |  |  |  |  |  |  |  |
| `tests/test_combat.mjs` | 1056 | 259 | 77 |  | 58 | 62 | 43 | 11 |  | 8 | 33 | 759 | 5 |
| `tests/test_world_progression.mjs` | 684 | 299 | 20 |  | 60 | 21 | 97 | 74 | 27 |  | 167 | 218 |  |
| `tests/test_human_story_branches.mjs` | 623 | 388 | 21 |  | 85 | 51 | 129 | 54 | 48 |  | 94 | 121 | 20 |
| `tests/test_enemies_ai.mjs` | 598 | 189 | 4 |  | 18 | 36 | 115 | 14 | 2 |  | 37 | 372 |  |
| `tests/test_engine.mjs` | 518 | 307 | 64 |  | 2 | 231 |  | 8 | 2 |  | 43 | 168 |  |
| `tests/test_full_game_loop.mjs` | 394 | 206 | 26 |  | 10 | 100 | 40 | 16 | 14 |  | 40 | 144 | 4 |
| `tests/test_ui_14_screens.mjs` | 246 | 57 | 17 | 1 | 10 | 7 | 4 | 4 | 12 | 2 | 31 | 80 | 78 |
| `tests/test_bespoke_character_animations_v45.mjs` | 231 | 118 |  |  | 23 | 50 | 44 | 1 |  |  | 2 | 111 |  |
| `tests/test_full_human_playtest_bot.mjs` | 189 | 125 | 12 |  | 4 | 70 | 30 | 9 |  |  | 3 | 56 | 5 |
| `tests/test_dual_viewport_emulator.mjs` | 140 | 21 | 8 |  |  | 11 | 2 |  |  |  | 6 | 27 | 86 |
| `tests/test_exaggerated_animations_v43.mjs` | 137 | 81 |  |  | 5 | 69 | 6 | 1 |  |  | 1 | 55 |  |
| `tests/test_ios_pwa_parity.mjs` | 128 | 100 | 78 |  | 4 | 13 | 4 | 1 |  |  | 4 | 23 | 1 |
| `tests/test_items_progression.mjs` | 121 | 83 | 21 |  | 13 | 6 | 6 | 16 |  | 21 | 21 | 17 |  |
| `tests/test_human_combat_vocals_v43.mjs` | 80 | 50 |  |  | 6 | 43 |  | 1 |  |  |  | 30 |  |
| `tests/test_prologue_and_perf_v46.mjs` | 64 | 31 | 4 |  | 5 | 5 | 17 |  |  |  | 7 | 25 | 1 |
| `tests/test_phase_b_full_game_cinema_v49.mjs` | 62 | 43 | 3 |  | 6 | 1 | 28 | 3 | 2 |  | 2 | 9 | 8 |
| `tests/test_prologue_enrage_and_cutscene_sync_v48.mjs` | 55 | 36 | 5 |  | 6 | 6 | 11 | 4 | 4 |  | 3 | 14 | 2 |
| `tests/test_combat_and_ui_audio_wiring.mjs` | 44 | 4 | 2 |  | 2 |  |  |  |  |  |  | 40 |  |
| `tests/test_browser_webgl2_e2e.mjs` | 43 | 23 | 7 |  | 3 | 6 | 6 | 1 |  |  | 1 | 16 | 3 |
| `tests/test_poi_exploration_and_pan_v43.mjs` | 39 | 31 | 5 |  |  | 25 | 1 |  |  |  | 1 | 5 | 2 |
| `tests/test_layered_cutscenes_v48.mjs` | 39 | 28 | 3 |  | 9 | 6 | 3 | 6 | 1 |  | 11 |  |  |
| `tests/test_asset_integrity.mjs` | 35 | 20 | 7 |  |  | 9 |  | 1 | 3 |  |  | 15 |  |
| `tests/test_acted_voices_poc_v47.mjs` | 25 | 18 | 1 |  | 12 | 2 |  |  | 3 |  | 1 | 6 |  |
| `tests/test_giant_rig_twist_v45.mjs` | 24 | 1 |  |  |  |  | 1 |  |  |  |  | 23 |  |
| `tests/test_cohesive_map_and_3d_loot_v45.mjs` | 23 | 15 | 4 |  |  | 11 |  |  |  |  | 1 | 6 | 1 |
| `tests/test_phase_a_cinema_sync_v49.mjs` | 20 | 5 | 3 |  |  | 1 |  |  | 1 |  | 14 |  | 1 |
| `tests/test_neural_bone_weights_v44.mjs` | 19 | 15 |  |  | 2 | 13 |  |  |  |  |  | 4 |  |
| `tests/test_cinema_native_audio_v47.mjs` | 19 | 7 | 1 |  | 2 | 3 |  |  | 1 |  | 5 |  | 7 |
| `tests/test_full_loop_multimodal_critic_v44.mjs` | 17 | 13 |  |  |  | 13 |  |  |  |  |  | 4 |  |
| `tests/test_neural_3d_slice_v47.mjs` | 14 | 8 |  |  | 1 | 6 | 1 |  |  |  |  | 6 |  |
| `tests/test_nextgen_voice_weights_v44.mjs` | 13 | 8 |  |  | 3 | 1 | 4 |  |  |  |  | 5 |  |
| `tests/test_veo_game_audio_v48.mjs` | 10 | 8 | 1 |  | 2 | 1 | 1 |  | 3 |  | 2 |  |  |
| `tests/test_voice_expressiveness_v45.mjs` | 10 | 10 |  |  | 3 | 4 | 2 |  | 1 |  |  |  |  |
| `tests/test_cinema_cutscenes_v45.mjs` | 7 | 2 | 1 |  |  |  |  |  | 1 |  | 1 |  | 4 |
| `tests/test_vfx_layer_compositor_v48.mjs` | 6 | 6 | 6 |  |  |  |  |  |  |  |  |  |  |
| `tests/test_neural_pbr_pom_v47.mjs` | 3 | 3 | 2 |  |  | 1 |  |  |  |  |  |  |  |
| `tests/test_coherence_horizon_pipeline_v47.mjs` | 1 | 1 | 1 |  |  |  |  |  |  |  |  |  |  |
| `tools/qa/audit_all_150_clips_physics.py` | 651 | 363 | 1 |  | 32 | 257 | 57 | 16 |  |  |  | 288 |  |
| `tools/mesh_builders/build_characters.py` | 522 | 300 | 8 |  | 57 | 115 | 106 | 14 |  |  |  | 222 |  |
| `tools/forge_cinema/cinema_choreography.js` | 353 | 337 | 13 |  | 73 | 133 | 95 | 20 | 3 |  | 3 | 13 |  |
| `tools/forge_audio/c45_expressive_voice_report.json` | 209 | 181 |  |  | 81 | 36 | 64 |  |  |  | 2 | 26 |  |
| `tools/forge_v2/bespoke_character_animations.py` | 141 | 88 | 3 |  | 14 | 35 | 36 |  |  |  |  | 53 |  |
| `tools/forge_audio/forge_v47_method_acted_voices.py` | 136 | 111 | 8 |  | 46 | 18 | 30 | 5 | 4 |  | 6 | 19 |  |
| `tools/forge_cinema/build_uniform_layered_cutscenes_v48.py` | 136 | 121 | 5 |  | 29 | 35 | 15 | 37 |  |  | 15 |  |  |
| `tools/render_scene_composite.py` | 125 | 68 | 3 |  | 15 | 47 | 2 | 1 |  |  | 1 | 56 |  |
| `tools/qa/audit_iphone_wifi_and_vram_stress.py` | 110 | 48 | 2 |  | 4 | 26 | 16 |  |  |  | 6 | 52 | 4 |
| `tools/forge_audio/slice_aistudio_masters_v48.py` | 103 | 101 | 2 |  | 45 | 45 | 1 | 2 | 6 |  | 2 |  |  |
| `tools/forge_audio/forge_c45_expressive_voices.py` | 100 | 86 | 3 |  | 33 | 10 | 23 | 6 | 11 |  | 4 | 10 |  |
| `tools/forge_audio/build_phase_b_audio_v49.py` | 89 | 82 | 3 |  | 20 | 16 | 41 | 1 | 1 |  | 2 | 5 |  |
| `tools/forge_audio/c43_nextgen_voice_benchmark_report.json` | 77 | 66 | 2 |  | 26 | 4 | 32 | 2 |  |  |  | 11 |  |
| `tools/mesh_builders/build_arenas.py` | 75 | 74 | 1 |  | 6 | 1 | 10 | 49 | 7 |  |  | 1 |  |
| `tools/forge_v3_meshes/forge_hero_characters.py` | 59 | 29 |  |  | 9 | 14 | 6 |  |  |  |  | 30 |  |
| `tools/mesh_builders/build_shields_helms_rings.py` | 58 | 57 | 8 |  | 4 | 6 | 3 | 33 | 3 |  | 1 |  |  |
| `tools/qa/render_bloodline_4atmospheres_sheet.py` | 56 | 19 | 2 |  |  | 15 |  | 2 |  |  | 25 | 12 |  |
| `tools/forge_audio/master_veo_soundstage_audio_v48.py` | 56 | 53 | 1 |  | 21 | 21 | 1 | 2 | 7 |  | 3 |  |  |
| `tools/forge_v2/synthesize_exaggerated_combat_clips.py` | 53 | 25 | 1 |  | 4 | 14 | 6 |  |  |  |  | 28 |  |
| `tools/mesh_builders/build_weapons.py` | 53 | 53 | 10 | 1 | 1 |  |  | 27 | 14 |  |  |  |  |
| `tools/forge_audio/kokoro_tuned_speaker_meta.json` | 52 | 47 |  |  | 11 | 5 | 27 | 4 |  |  |  | 5 |  |
| `tools/forge_audio/voice_forge.py` | 51 | 49 | 3 |  | 4 | 8 | 15 | 4 | 15 |  |  | 2 |  |
| `tools/forge_v2/weight_tuning_benchmark.py` | 49 | 28 |  |  |  | 28 |  |  |  |  |  | 21 |  |
| `tools/forge_audio/train_voice_and_grunt_weights.py` | 48 | 43 | 5 |  | 18 | 1 | 11 | 3 | 5 |  |  | 5 |  |
| `tools/qa/render_bloodline_atmospheres.py` | 47 | 17 |  |  | 2 | 14 |  | 1 |  |  | 17 | 13 |  |
| `tools/qa/full_loop_multimodal_critic.py` | 46 | 34 | 1 |  |  | 33 |  |  |  |  |  | 12 |  |
| `tools/forge_v2/evaluate_v44_bone_tuning_and_showcase.py` | 44 | 30 |  |  | 10 | 20 |  |  |  |  |  | 14 |  |
| `tools/forge_v3_meshes/neural_sculpt_and_bake.py` | 44 | 26 | 3 |  | 2 | 18 | 3 |  |  |  |  | 18 |  |
| `tools/forge_audio/forge_c42_human_combat_vocals.py` | 37 | 31 | 2 |  | 13 | 13 | 1 | 2 |  |  |  | 6 |  |
| `tools/qa/render_all_28_titans_roster.py` | 35 | 4 |  |  |  |  | 2 | 2 |  |  |  | 31 |  |
| `tools/forge_audio/forge_c41_bespoke_neural_audio.py` | 35 | 22 | 3 |  | 9 | 4 | 6 |  |  |  |  | 13 |  |
| `tools/forge_cinema/render_cinema_cutscenes.py` | 31 | 26 | 3 |  | 2 | 1 | 17 | 3 |  |  | 5 |  |  |
| `tools/forge_audio/audio_critic.py` | 30 | 27 | 2 |  | 5 | 4 | 16 |  |  |  |  | 3 |  |
| `tools/forge_v3_meshes/generate_concept_and_turnaround_plates.py` | 24 | 21 | 2 |  | 6 | 6 | 4 | 2 | 1 |  |  | 3 |  |
| `tools/forge_v2/rig_and_mocap_adapter.py` | 22 | 18 |  |  |  | 18 |  |  |  |  |  | 4 |  |
| `tools/qa/audit_audio_and_cutscenes.py` | 22 | 13 |  |  |  | 12 |  |  | 1 |  |  | 8 | 1 |
| `tools/qa/render_all_18_cutscenes_sheet.py` | 21 | 19 | 3 |  | 1 | 1 | 11 | 3 |  |  | 2 |  |  |
| `tools/qa/render_siris_9armors_turntable.py` | 21 | 21 | 1 |  | 1 | 17 |  | 2 |  |  |  |  |  |
| `tools/qa/audit_apple_webkit_iphone.py` | 20 | 1 | 1 |  |  |  |  |  |  |  | 1 | 9 | 9 |
| `tools/qa/vlm_blind_quality_critic.py` | 19 | 12 |  |  |  | 11 |  | 1 |  |  | 3 | 4 |  |
| `tools/qa/render_all_41_helms_equipped.py` | 19 | 19 | 2 |  |  | 17 |  |  |  |  |  |  |  |
| `tools/qa/audit_modular_matrix.py` | 16 | 16 |  |  |  | 15 |  | 1 |  |  |  |  |  |
| `tools/qa/render_all_23rings_and_8spells_sheet.py` | 16 | 16 | 3 |  |  | 13 |  |  |  |  |  |  |  |
| `tools/qa/render_12h_6pillar_showcase.py` | 16 | 10 | 1 |  |  | 4 |  |  | 5 |  | 5 | 1 |  |
| `tools/forge_v2/train_bone_mapping_weights.py` | 14 | 9 | 1 |  |  | 8 |  |  |  |  |  | 5 |  |
| `tools/forge_audio/run_metal_studio_audio.py` | 14 | 13 | 3 |  | 1 | 1 | 5 |  | 3 |  |  | 1 |  |
| `tools/forge_cinema/cinema_studio.html` | 13 | 10 | 1 |  |  | 3 | 1 | 5 |  |  | 1 | 2 |  |
| `tools/qa/render_iter07_closeup_sheet.py` | 12 | 0 |  |  |  |  |  |  |  |  |  | 12 |  |
| `tools/forge_cinema/coherence_horizon_pipeline.py` | 12 | 11 | 1 |  | 8 |  | 1 | 1 |  |  | 1 |  |  |
| `tools/forge_cinema/vfx_layer_compositor.py` | 12 | 12 | 6 |  | 2 | 2 | 1 | 1 |  |  |  |  |  |
| `tools/rig_and_animate.py` | 11 | 6 | 1 |  | 2 | 1 | 1 | 1 |  |  |  | 5 |  |
| `tools/qa/render_holiday_and_secret_gear.py` | 11 | 11 |  |  |  | 10 |  | 1 |  |  |  |  |  |
| `tools/forge_cinema/mux_phase_b_cutscenes_v49.py` | 11 | 9 | 1 |  |  |  | 7 | 1 |  |  | 2 |  |  |
| `tools/forge_audio/music_sfx_forge.py` | 10 | 6 | 5 |  |  |  | 1 |  |  |  |  | 4 |  |
| `tools/forge_v4/biomechanical_rigger.py` | 9 | 1 |  |  |  | 1 |  |  |  |  |  | 8 |  |
| `tools/texture_builders/build_textures.py` | 9 | 9 |  |  |  |  | 1 | 8 |  |  |  |  |  |
| `tools/mesh_builders/build_props.py` | 8 | 8 | 1 |  |  |  |  | 3 | 4 |  |  |  |  |
| `tools/qa/render_all_54wpns_29shields_equipped.py` | 7 | 7 |  |  |  | 7 |  |  |  |  |  |  |  |
| `tools/forge_pbr/render_v47_pbr_pom_showcase.py` | 7 | 3 |  |  |  | 3 |  |  |  |  |  | 4 |  |
| `tools/build_asset_manifest.py` | 6 | 3 | 1 |  |  | 2 |  |  |  |  |  | 3 |  |
| `tools/qa/render_hero_weapons_macro_sheet.py` | 6 | 6 | 2 |  |  |  |  | 3 | 1 |  |  |  |  |
| `tools/forge_v2/forge_v2_pipeline.py` | 5 | 2 |  |  |  | 2 |  |  |  |  |  | 3 |  |
| `tools/qa/audit_all_156_gear_pbr_quality.py` | 5 | 5 |  |  |  | 5 |  |  |  |  |  |  |  |
| `tools/qa/audit_9armors_extreme_poses.py` | 5 | 5 |  |  |  | 3 |  |  |  | 2 |  |  |  |
| `tools/qa/render_all_22_arenas_grid.py` | 5 | 3 |  |  |  |  |  | 2 | 1 |  |  | 2 |  |
| `tools/forge_v3_meshes/forge_hero_gear.py` | 5 | 5 | 5 |  |  |  |  |  |  |  |  |  |  |
| `tools/forge_pbr/forge_neural_pbr_materials.py` | 5 | 5 | 1 |  |  |  |  | 4 |  |  |  |  |  |
| `tools/audio_builders/build_pangean_voices.py` | 4 | 4 | 2 |  |  |  |  |  | 2 |  |  |  |  |
| `tools/forge_audio/weight_tuner.py` | 4 | 4 | 2 |  |  |  |  |  | 2 |  |  |  |  |
| `tools/qa/audit_shop_icons.py` | 3 | 3 | 2 |  |  | 1 |  |  |  |  |  |  |  |
| `tools/forge_audio/README.md` | 3 | 1 | 1 |  |  |  |  |  |  |  | 1 | 1 |  |
| `tools/forge_v3_meshes/forge_hero_arenas.py` | 3 | 2 |  |  |  | 2 |  |  |  |  |  | 1 |  |
| `tools/render_glb_preview.py` | 2 | 2 | 2 |  |  |  |  |  |  |  |  |  |  |
| `tools/audio_builders/build_combat_sfx.py` | 2 | 2 | 2 |  |  |  |  |  |  |  |  |  |  |
| `tools/audio_builders/build_music_stems.py` | 2 | 2 | 2 |  |  |  |  |  |  |  |  |  |  |
| `tools/forge_v2/neural_rigging_models.py` | 2 | 2 | 2 |  |  |  |  |  |  |  |  |  |  |
| `tools/forge_v4/mlx_mesh_generator.py` | 2 | 0 |  |  |  |  |  |  |  |  |  | 2 |  |
| `tools/forge_v4/qwen_mocap_critic_loop.py` | 2 | 1 | 1 |  |  |  |  |  |  |  |  | 1 |  |
| `tools/qa/render_hero_shields_helms_macro_sheet.py` | 2 | 2 |  |  |  |  | 1 | 1 |  |  |  |  |  |
| `tools/forge_audio/build_phase_a_audio_v49.py` | 2 | 1 | 1 |  |  |  |  |  |  |  | 1 |  |  |
| `tools/qa/render_23_rings_and_props_macro_sheet.py` | 1 | 1 | 1 |  |  |  |  |  |  |  |  |  |  |
| `tools/qa/render_elemental_weapons_glow_sheet.py` | 1 | 1 |  |  |  |  |  |  | 1 |  |  |  |  |
| `tools/forge_audio/__init__.py` | 1 | 1 | 1 |  |  |  |  |  |  |  |  |  |  |
| `tools/forge_v3_meshes/__init__.py` | 1 | 1 | 1 |  |  |  |  |  |  |  |  |  |  |
| `tools/forge_pbr/purge_unused_hf_caches.py` | 1 | 1 | 1 |  |  |  |  |  |  |  |  |  |  |
| `tools/forge_cinema/__init__.py` | 1 | 1 | 1 |  |  |  |  |  |  |  |  |  |  |
| `docs/research/03_world_story_and_progression.md` | 846 | 654 | 96 | 4 | 131 | 56 | 144 | 157 | 61 | 5 | 121 | 71 |  |
| `docs/research/04_enemies_and_bosses.md` | 413 | 325 | 50 | 2 | 50 | 17 | 118 | 85 | 3 |  | 45 | 43 |  |
| `docs/research/05_visuals_ui_audio_and_references.md` | 278 | 198 | 71 | 14 | 28 | 13 | 25 | 28 | 19 |  | 29 | 42 | 9 |
| `docs/research/01_combat_and_controls.md` | 267 | 114 | 70 | 2 | 9 | 23 | 5 | 5 |  |  | 12 | 141 |  |
| `docs/OVERNIGHT_RATCHET_LOG.md` | 227 | 142 | 22 |  | 19 | 45 | 34 | 15 | 7 |  | 15 | 64 | 6 |
| `docs/research/02_items_equipment_and_magic.md` | 177 | 135 | 36 | 3 | 11 | 6 | 25 | 54 |  |  | 21 | 21 |  |
| `docs/research/00_MASTER_GAME_DESIGN_BIBLE.md` | 168 | 132 | 30 | 2 | 19 | 3 | 34 | 31 | 13 |  | 11 | 25 |  |
| `docs/research/06_tech_stack_and_asset_pipeline.md` | 71 | 67 | 20 | 2 | 9 | 3 | 12 | 8 | 13 |  | 4 |  |  |
| `docs/QUALITY_BENCHMARK_RUBRIC.md` | 39 | 32 | 6 |  | 5 | 3 | 8 | 7 | 3 |  | 3 | 4 |  |
| `docs/CONTRACTS.md` | 27 | 21 | 6 |  |  | 13 |  | 2 |  |  |  | 6 |  |
| `docs/CINEMA_UNIFICATION_CHECKPOINT.md` | 19 | 12 | 6 |  |  | 2 | 4 |  |  |  | 6 | 1 |  |
| `docs/CLAUDE_HANDOFF_FORGE_V4.md` | 14 | 11 | 9 |  |  | 1 |  | 1 |  |  |  | 3 |  |
| `scripts/run_ios_simulator.sh` | 13 | 13 | 13 |  |  |  |  |  |  |  |  |  |  |
| `scripts/serve_https_lan.py` | 9 | 9 | 9 |  |  |  |  |  |  |  |  |  |  |
| `scripts/build_all_assets.sh` | 3 | 2 | 1 |  |  |  |  |  | 1 |  |  | 1 |  |
| `scripts/play_on_mac_and_iphone.sh` | 2 | 2 | 2 |  |  |  |  |  |  |  |  |  |  |

---

## 4. Term map (every distinct source term found → EBBSWORN)

### 4.1 Title, world, concepts

| Source term | Replacement |
|---|---|
| Infinity Blade (title) | **Ebbsworn** |
| The Infinity Blade (weapon, key item `wpn_43`) | **Dead Reckoning** |
| ChAIR Entertainment, Epic Games, "(2010, v1.0–v1.4)", "1:1 recreation", patch names (Deathless Kings, Arena, Awakening, Content Pack) | Remove entirely. Drop the `patch` field's display use. |
| Titan (any enemy) | **Wrecker** (display); `foe` (code) |
| Bloodline (run counter) | **Ebb** (display); `cycle` (code) |
| Negative Bloodline | **Spring Tide** |
| New Game+ | **Next Moon** |
| The Sacrifice / the First Sacrifice | **the Pilot** / (prologue speaker) **the Mate of the *Patient Wren*** |
| Deathless | **the Lamp Court** (faction); delete the immortality concept |
| QIP, Quantum Identity Pattern, rebirth | Delete the concept; no replacement |
| Pangean | **Skerrant** |
| Oath "Padre, vego vonzé" / "Father, I will avenge you" | "Two hundred and twelve. Start again." (plain tongue) |
| "Dei Rex" and all pseudo-Latin lines | Rewrite in Skerrant per the bible's lexicon |
| Lantimor, Temple of Lantimor | **the Vennar Reach** (region) |
| The Dark Citadel | **Garrow Stack** / **the Garrowlight** |
| Dragoor (creature, item prefix) | **Leviathan** (the thing below; never shown) |
| Worker of Secrets | Delete |
| Obelisk | **the Tide Door** / **tide lock** |
| Soul Cell | Named working rooms (see 4.5) |
| Rebirth Chamber | **the Root** |
| Coliseum, Arena | **the Dry Dock** |
| Gold, XP, Level | **Salvage**, **Answer**, **Names Answered** |
| Ring (slot) / Helmet / Armor | **Knot** / **Hood** / **Rig** |
| "Dark" unlock set, X-SC2, Omega XOS-7 | **Drowned** set, **Bellman's Clapper**, **Fathom Nine Dress** |
| Palette tier names (Weathered, ...) | Washed Up, Salted, Glassed, Lit |
| Lighting zones: "Sun-Bleached Coastal Limestone Exterior", "Vaulted Gothic Interior", "Shattered Apex Sanctuary", "Subterranean QIP Prison & Sterile Rebirth Lab" | "Shingle and Causeway Overcast", "Hull-Roofed Halls, Whale-Oil Light", "Lantern Gallery, Night Beams", "The Throat, Black Water and Root-Glow" |

### 4.2 Characters

| Source | Slot | Replacement |
|---|---|---|
| Siris (also Ausar) | player | **Odalie Renn, the Pilot** |
| The father / prologue ancestor | prologue speaker | **the Mate** (voice only) |
| Raidriar, the God King | `titan_07` | **the Keeper of the False Light** (first: Sabeth Marl) |
| The Dark Knight | `titan_17` | **Brannoch Tole, the Shingle Reeve** |
| Kuero | `titan_21` | **Isaude Pell, the Tallywife** |
| Gortoel | `titan_25` | **Hob Capstan, the Windlass** |
| Ealoseum | `titan_18` | **the Briner** (mini-boss of the Brine Cistern) |
| Zero Mech | `titan_28` | **Fathom Nine, the Bellman** |
| Archarin, the Blood Slave | `titan_08` | **Mistress Evenlode, the Cantor** |
| "Citadel Titan Sentinel" (taunt speaker) | | **Wrecker of the Stack** |

Slots are reused for engineering reasons only; none of the new characters shares the role, motive or look of the one it displaces (see bible section 4).

### 4.3 Regular enemies (21 slots)

| Slot | Source name | Replacement |
|---|---|---|
| `titan_01` | Hedge Knight | Shingle-Picker |
| `titan_02` | Assassin | Gaffman |
| `titan_03` | Cavalier | Prize-Master |
| `titan_04` | Iron Guard | Chainwarden |
| `titan_05` | Knight Templar | Lantern-Jack |
| `titan_06` | Rogue Knight | Pressed Hand |
| `titan_09` | Horned Guardian | Figurehead-Bearer |
| `titan_10` | Storm Paladin | Corposant Brute |
| `titan_11` | Inferno Paladin | Flare Brute |
| `titan_12` | Frozen Paladin | Rime Brute |
| `titan_13` | Venom Paladin | Verdigris Brute |
| `titan_14` | Brute | Stevedore |
| `titan_15` | Marrow Fiend | Ballast-Bearer |
| `titan_16` | Rookbane | Hatchwarden (Stevedore elite) |
| `titan_19` | Wood Jester | Rigger |
| `titan_20` | Plated Sorok | Flenser |
| `titan_22` | Feral Troll | Tide-Ox |
| `titan_23` | Executioner | Mastbreaker |
| `titan_24` | Warden | Dredger |
| `titan_26` | Iron Golem | Lamp-Engine |
| `titan_27` | Plated Golem | Buoy-Walker |

Procedural names: replace all 32 personal names (one, Terrovax, is a source-lore name), 14 prefixes and 16 epithets. Two epithets name the source world and lord ("Guard of Lantimor", "Hound of Raidriar"). New rule and name list are in bible section 5 and 6.

### 4.4 Items

Weapons (54), in catalog order `wpn_01..54`:
Steel Sword → Ship's Cutlass · Talon → Boathook · Bronze Axe → Wrecking Adze · Dawn Blade → First Light · Wormwood → Shipworm · Gemini → Port and Starboard · Sword of Storms → Gale Warning · Slither → Conger · Oathborn → Articles Signed · Claymourn → Keelson · Saw Tooth → Ripsaw Strake · FireBrand → Flare Iron · Retribution → Reckoner · Kludd → Maul of the *Maud Ellory* · Marrow → Whalerib · Riptide → Rip Current · Incubus → Night Watch · Fang → Marlinspike · Thorneblade → Urchin · Lady Finger → Fid and Needle · Bolt → Corposant Rod · Iron Claw → Grapnel · Ruin → Lee Shore · Unfaithful → False Bearing · Glimmer → Wick-Trimmer · Ellorium → *Brightwater* Steel · Nexus → Cross-Staff · Kraken → Deepline · Ember → Slow Match · Balloon of War → Bladder Buoy · Brunt → Capstan Bar · Aeternum → Long Watch · Frostbite → Rime Edge · Nerrix → Flensing Pair · Touch of Death → Last Sounding · Forge → Rivet Hammer · Khill → Gaff of the *Cormorant* · Echo → Fog Answer · Jawbreaker → Anchor Fluke · Bobi → Cook's Cleaver · Shiver → Hoarfrost Tiller · Ricochet → Skipping Stone · The Infinity Blade → **Dead Reckoning** · Dragoor Blade → Leviathan Tooth · Silver → Quicksilver · Poison Scythe → Verdigris Sickle · Enslaver → Press-Gang Hook · Randor → *Halcyon Debt* · Gnarl → Driftwood Knee · Grayson → *Iron Margaret* · Obsidian → Basalt Splinter · Shard → Lens Sliver · X-SC2 → Bellman's Clapper · Dark X-SC2 → Drowned Clapper

Shields (29), `shd_01..29`:
Wooden Shield → Hatch Cover · Iron Guard → Scuttle Plate · Grummun → Barrel Head · Aegis → Lee Board · Osseous → Scapula · Odin Guard → Storm Shutter · Dorn → Deadlight · Prime → Binnacle Lid · Supreme Shield → Harbour Seal · Silverlight → Reflector Dish · Ruby Shield → Port Lamp · Sunstorm → Heliograph · Hailstone → Ice Fender · The Wall → Bulkhead · Norsal → Rudder Blade · Elith → Sternboard of the *Constant Anne* · The Maiden → Figurehead's Face · The Patriot → Ensign Board · Gnash → Sharkjaw · Cloven → Split Keel · Maximus → Great Wheel · Terrapin → Turtleback · Phoenix Guard → Relit Lamp · Hexan → Basalt Hex · Dragoor Bone → Leviathan Scale · Foundry → Boiler Door · Vulcanis → Furnace Grate · Tempest → Bellman's Porthole · Dark Tempest → Drowned Porthole

Helmets → Hoods (31), `hlm_01..31`:
Steel Helm → Watch Cap · Gold Fury → Brass Sou'wester · Plated Crown → Riveted Hood · Raulum → Binnacle Hood · Titanium Horn → Foghorn · Blue Steel → Slate Bonnet · Phoenix Helm → Lamp Cage · Mighty Helm → Bollard · Holiday Helm → Feast-Day Hood · Midas Helm → Gilded Figurehead · Dark Helm → Tarred Cowl · Gladius → Cutwater · Legion → Crew Mask · Iron Skull → Deadeye · Odin's Wisdom → Lookout's Eye · Mana Crown → Knot Crown · The Snake → Eel Hood · Adamantine → Basalt Cap · Trajan → Harbourmaster's Brim · Kaldan → Kelp Veil · Libertine → Mutineer's Scarf · Oroku → Crab Shell · Helio Helm → Lens Hood · Shadow → Dark Lantern · Devil's Crown → Urchin Crown · Royal Helm → Keeper's Circlet · Vim → Bosun's Cap · Colossal Helm → Capstan Head · Conqueror → Prize-Master's Hat · Fusion Helmet → Bellman's Dome · Dark Fusion → Drowned Dome

Seasonal skins (10): Frosted → Rimed · LoveBaby → Sweetheart Knot · Kaun → Greenweed · EggHead → Gull's Egg · Sprung → Spring Tide · Sunspike → Midsummer Glare · Leatherhead → Tarpaulin · Hallow → Corpse-Candle · Gobble → Harvest Catch · Clauz → Yule Lantern

Armors → Rigs (9), `arm_01..09`:
Leather Armor → Oilskin Rig · Bronze Armor → Cork and Canvas Rig · Iron Armor → Chain-Locker Rig · Plate Armor → Copper-Sheathed Rig · Adamant Armor → Basalt-Scale Rig · Helio Armor → Lampwright's Rig · Night Armor → Dark-Lantern Rig · Omega Armor XOS-7 → Fathom Nine Dress · Dark Omega XOS-7 → Drowned Fathom Dress

Rings → Knots (23), `rng_01..23`:
Shattered Circle → Frayed Knot · Ring of Flames → Flare Hitch · Lightning Round → Corposant Bend · Rusty Ring → Rust Shackle · Ring of Elements → Four-Winds Knot · Shield Halo → Lee Hitch · Venom Ring → Verdigris Loop · Frozen Band → Rime Bend · Gridiron → Grating Knot · The Conduit → Lightning-Rod Splice · Zeus Loop → Thunderhead Bight · Circle of Life → Calm Loop · Ring of Ice and Fire → Fire-and-Rime Splice · Jade Band → Sea-Glass Band · Cryo Loop → Black-Ice Loop · Soulless Circle → Nameless Knot · Dragoor Scale → Leviathan Barb · Kward → Monkey's Fist · Fire Circle → Tallow Ring · Illuminatus → Beacon Hitch · The Cog → Escapement Ring · Thorne → Urchin Spine · Dark Halo → Drowned Hitch

Spells (display only; keep keys): Fire → Flare · Ice → Rime · Shock → Corposant · Poison → Verdigris · Light → Beacon · Dark → Fathom · Heal → Slack · Shield → Lee

Achievements (15 titles; several quote the source game's own achievement names or pop-culture lines): Training Day → First Ebb · Circle of Life → Ebb and Flood · Royal Bloodline → Ten Ebbs · Delved Too Deeply → Below the Waterline · Not In Kansas → Off the Chart · Now Stay Down! → Lamp Out · Usurper → Lens-Breaker · Waste Not, Want Not → Nothing Overboard · Prison Break → Tide Door · King Slayer → Keeper's End · All Good Things... → All Hands Answered · New Mastery → Hand of Every Trade · Survivor → Dry Dock Standing · Titan Master → Wrecker's Bane · How'd You Do That? → Sounding Taken

### 4.5 Locations

| Node | Source name | Replacement |
|---|---|---|
| `NODE_00` | Throne Room (Prologue, 20 Years Earlier) | Deck of the *Patient Wren* (Prologue, the night of the wreck) |
| `NODE_01` | The River & Cobblestone Bridge | The Shingle |
| `NODE_02` | Outer Gate & Castle Drawbridge | The Causeway and Chain Gate |
| `NODE_03A` | Courtyard Entry Archway | Stern Gate Passage |
| `NODE_03B` | Courtyard Balcony 1 | Quarter Gallery |
| `NODE_04` | Statue Courtyard | Figurehead Yard |
| `NODE_05` | The Long Bridge | The Ropewalk |
| `NODE_06` | Central Gate / Lower Hall | The Auction Floor |
| `NODE_07` | Central Stairway | Bidders' Stair |
| `NODE_08` | Central Balcony (Balcony 2) | The Gallery of Bells |
| `NODE_09` | The Atrium & Elevator Pit | The Oil Stair and Hoist |
| `NODE_10` | Throne Room Antechamber | The Watch Room |
| `NODE_11` | The God King's Throne Room | The Lantern |
| `NODE_12` | The Prison / Well Landing | The Sump |
| `NODE_13` | Dungeon Corridor | The Bilgeway |
| `NODE_14A` | Dungeon Obelisk Chamber | The Tide Door |
| `NODE_14B` | Dungeon Ascent Stairwell | Weeded Stair |
| `NODE_15` | Kuero's Soul Cell | The Counting Vault |
| `NODE_16` | Gortoel's Soul Cell | The Windlass Pit |
| `NODE_17` | Ealoseum's Soul Cell | The Brine Cistern |
| `NODE_18` | The Rebirth Chamber | The Root |
| `ARENA_COLISEUM` | The Arena Coliseum | The Dry Dock (`ARENA_DRY_DOCK`) |

### 4.6 Cutscene ids (18 slots → bible section 8)

| Source id | New id | Bible scene |
|---|---|---|
| `SCENE_01_PROLOGUE_INTRO` | `SCENE_01_FALSE_LIGHT` | 1 |
| `SCENE_01_EXECUTION` | `SCENE_01B_BOARDING` | 2 |
| `SCENE_02_BLOODLINE_VOW` | `SCENE_02_FIRST_EBB` | 3 |
| `SCENE_03_PLAYER_DEATH_MIDCASTLE` | `SCENE_03_THE_FLOOD` | 4 |
| `SCENE_04A_THRONE_CONFRONTATION_FIRST` | `SCENE_04A_LANTERN_FIRST` | 7 |
| `SCENE_04B_THRONE_CONFRONTATION_REBORN` | `SCENE_04B_LANTERN_NEW_KEEPER` | 8 |
| `SCENE_04C_THRONE_PLAYER_DEFEAT` | `SCENE_04C_BLEACHED` | 9 |
| `SCENE_05_JOIN_ME_DISARM_PROMPT` | `SCENE_05_THE_LENS` | 10 (now after victory, not mid-fight) |
| `SCENE_05A_ENDING_A_COMPLIANCE` | `SCENE_05A_ENDING_TEND` | 11 |
| `SCENE_05B_REFUSE_JOIN_PHASE_2` | remove, or reuse as Keeper phase-2 sting | none |
| `SCENE_06_ENDING_B_USURPER` | `SCENE_06_ENDING_BREAK` | 12 |
| `SCENE_07A_OBELISK_ACTIVATE` | `SCENE_07A_TIDE_DOOR` | 13 |
| `SCENE_07B_KUERO_INTRO` | `SCENE_07B_TALLYWIFE` | 13 |
| `SCENE_07C_GORTOEL_INTRO` | `SCENE_07C_WINDLASS` | 13 |
| `SCENE_07D_EALOSEUM` | `SCENE_07D_BRINER` | 13 |
| `SCENE_08A_ZEROMECH_INTRO` | `SCENE_08A_BELLMAN` | 13 |
| `SCENE_08B_ARCHARIN_REVEAL` | `SCENE_08B_THE_ROOT` | 14 |
| `SCENE_08C_EARTH_MOON_HOLOGRAM` | `SCENE_08C_DAWN_CAUSEWAY` | 14 |

New scenes with no existing slot: bible 5 (Figurehead Yard) and 6 (Her Bell). All 33 voice lines are replaced; none is a translation of an old line.

---

## 5. Order of operations (keeps the test suite green)

Rule for every step: one term family per commit; change source, data, tests and tools together; run `node --test tests/test_*.mjs`; do not start the next step on red. Before step 0, record the current pass/fail baseline so pre-existing failures are not blamed on the conversion.

| # | Step | Touches | Why this position |
|--:|---|---|---|
| 0 | Baseline and branch. Record test results. Add a throwaway scan script (the regex families in section 1) that prints remaining counts; use it as the burn-down. | none | Gives a measurable target (22,211 → 0). |
| 1 | **Outer shell strings.** `index.html` title/meta, both manifests, `package.json`, `README.md`, `Info.plist` display name, credits text in `title_screen.js`. Update `test_ios_pwa_parity.mjs` and `test_ui_14_screens.mjs` expectations in the same commit. | ~10 files | Small, user-facing, removes the title and studio credits first. |
| 2 | **Persistent keys with migration** (section 2.2): localStorage keys, SW cache name plus legacy list, export filename, save schema version bump with field mapping. | `save_system.js`, `device_asset_store.js`, `sw.js`, tests | Do before field renames so existing saves survive every later step. |
| 3 | **Display names in data, ids untouched.** Edit `name`/text fields only in the four JSON catalogs and their four JS twins: 28 enemy names, 156 item names, 22 node names, zone names, procedural name lists, achievements, spell display names. Update string assertions. | 8 data files, `achievements.js`, `spells_db.js`, ~15 tests | Ids (`titan_07`, `wpn_43`, `NODE_11`) stay, so code paths and asset paths are unaffected. |
| 4 | **Story rewrite.** Replace the 33 voice lines, 9 profiles, 18 scene scripts and chapter cards; move the choice prompt to after the top fight; rename ending codes and events with save mapping. Rewrite `test_human_story_branches.mjs`, `test_world_progression.mjs` and the cutscene tests to the new beats. Keep audio/video file paths pointing at the old files for now (silent mismatch is acceptable on a branch) or ship placeholders. | `voice_lines.json`, `dialogue_pangean.js`, `cutscene_director.js`, `bloodlines.js`, `cutscene_player.js`, `victory_defeat_modals.js`, ~8 tests | The only step that changes behaviour; isolate it. |
| 5 | **Identifier codemods, one family per commit**, word-boundary and case-aware, across `public/js`, `tests`, `tools`, `docs/CONTRACTS.md`: (a) `siris` → `hero`; (b) `titan` → `foe` (exclude `titanium`); (c) `bloodline` → `cycle`; (d) `raidriar`/`godKing` → `keeper`; (e) the five boss names; (f) `pangean` → `skerrant`/`cant`; (g) `obelisk`, `soulCell`, `deathless`, `dragoor`; (h) `InfinityBlade*` class names. Exclude string literals that are asset paths or clip names until steps 6–7. | up to ~150 files per commit | Mechanical; tests read source as text, so tests must be in the same codemod. Largest families first surface problems early. |
| 6 | **Asset path renames** with `git mv`: `titan_NN.glb` → `foe_NN.glb`, `siris_arm_NN.glb`, arena and prop names, texture set, sfx names, scene ids for video and audio. Same commit: all path literals, `sw.js`, regenerate `asset_manifest.json`, `test_asset_integrity.mjs`, bump SW cache version. | 122 files + references | After step 5 so only path literals remain to change. |
| 7 | **Module and folder renames:** `bloodlines.js`, `dialogue_pangean.js`, `ios/InfinityBladeWrapper/` (+ `.xcodeproj`, Swift type, URL scheme, bundle id), the tool scripts named after characters, `scripts/run_ios_simulator.sh` references. | imports, `sw.js` precache list, tests | Import-path churn kept to one commit. |
| 8 | **`ib-` → `eb-` prefix** in `style.css`, `index.html`, `public/js/ui/*`, `main.js`, tests. One atomic commit. | 2,060 uses | Internal only; lowest risk if atomic, highest if partial. |
| 9 | **Rewrite generation tooling** (`tools/mesh_builders`, `tools/forge_*`, `tools/audio_builders`): character descriptions, prompts, voice scripts, clip names. | 86 files | Must precede regeneration. |
| 10 | **Regenerate assets** per section 6, keeping the filenames from step 6 so no code or test changes are needed; regenerate `asset_manifest.json`; bump SW cache. Re-export animation clips under new names and update `animation_manifest.js` and its tests together. | binaries | Last, because it is the slow part and is independent of code once names are fixed. |
| 11 | **Docs and hygiene.** Delete `docs/research/`, review `docs/reference_standards/`, clean `build/` and `assets_src/voices/`, rename the repo folder. If the project will be published, start a fresh repository from the final tree, since history contains the source names, text and assets. | docs, build | |
| 12 | **Gate.** Burn-down scan returns zero strong matches; grep the final tree for every term in section 4; full test run; manual pass through all 14 UI screens and 18 scenes. | | |

Hazards to watch:
- `titan` inside `titanium` (the scan already excludes it; the codemod must too). `Titanium Horn` is an item name and is replaced separately.
- `Iron Guard` is both an enemy and a shield; `Marrow`, `Obsidian`, `Shard`, `Shadow`, `Echo`, `Forge`, `Silver`, `Prime`, `Bolt`, `Ruin`, `Fang`, `Ember` are item names that are also ordinary words in code. Replace by id-keyed data edit, not global search.
- `ib` substring: only replace `ib-`, `--ib-`, `ib_` prefixes and the listed keys; never a bare `ib`.
- JSON and JS twins drifting apart (step 3); consider generating one from the other afterwards.
- Installed PWAs: without the legacy cache list they will keep the old shell.
- `sacrifice`, `obelisk`, `coliseum`, `awakening` are ordinary words; each hit needs a look rather than a blind replace (97, 482, 69 and 67 hits).

---

## 6. Assets that depict source material: regenerate, do not rename

| Category | Files | Size | Why |
|---|--:|--:|---|
| Character models `public/assets/models/characters/titan_*.glb` | 28 | 84 MB | Built from descriptions of the source roster (for example the final lord's crown and plate, the machine boss). All 28 need new designs from bible sections 4–5. `forge_shared_clips.glb` (motion only) can be kept after clip names are re-exported. |
| Hero armour models `equipment/siris_arm_*.glb` | 9 | part of 192 MB | Modelled on the source hero's armour sets. |
| Weapon, shield, helmet, ring models `equipment/*.glb` | 150 | part of 192 MB | Each is modelled to a named source item. Generic shapes may survive review; anything recognisable (the key blade, the sci-fi sets, the seasonal helmets) must be redone. Assume all. |
| Store icons `public/assets/ui/icons/*.webp` | 156 | 2.2 MB | Rendered from the equipment models above. |
| Arena models `models/arenas/*.glb` | 22 | 70 MB | Layout follows the source castle room by room (limestone gothic, throne room, sci-fi basement). Rebuild as wreck-built architecture; node graph can stay. |
| Cutscene videos `video/cutscenes/*.mp4` | 18 | 56 MB | Stage the source story beats with the source characters. |
| Cutscene audio beds `audio/cutscenes/*.m4a` | 18 | 5.4 MB | Contain the source dialogue. |
| Voice lines `audio/vo/*.m4a` | 33 | 3.7 MB | Source dialogue, some near-verbatim, in the pseudo-Latin language. |
| Character vocal sfx `audio/sfx/vox_*`, `vox_taunt_*` | about 29 | part of 2.6 MB | Performed as the source characters; taunts contain words. Plain impact and whoosh sfx can be kept and renamed. |
| Music `audio/music/track_01..11.m4a` | 11 | 5.4 MB | Not opened. If any track imitates the source score, replace; the new audio direction (bells, harmonium, drone chorus) calls for new music anyway. |
| Material textures | about 20 of 75 | part of 29 MB | `mat_deathless_gold_platinum_*`, `mat_aegis_infinity_*`, `mat_scifi_rebirth_ceramic_*`, `mat_royal_gold_filigree_*`, `sky_throne_golden`, `sky_rebirth_cavern` belong to the old look. Stone, wood, bronze and leather sets can be reused. |
| Brand art `ui/title_logo.png`, `app_icon_180.png`, `app_icon_512.png`, `shield_crest.png`, `store_olive_backdrop.png`, `rune_atlas.png` | 6 | | Logo and icons carry the old title or emblem; rune glyphs should become knot glyphs. |
| Source-side voice references `assets_src/voices/{siris,raidriar,father,ealoseum,kuero,gortoel,zero_mech,worker,titan}/` | 9 folders | | Reference/clone inputs for the old cast. Delete; confirm none are samples of the source game's actors. |
| Reference images `docs/research/images/*.png`, `docs/reference_standards/*.jpg` | 12 | | Delete if derived from the source game. |

Approximate total to regenerate: 28 + 159 + 156 + 22 + 18 + 18 + 33 + 29 + 6 ≈ **470 files** (plus music and about 20 textures on review).
