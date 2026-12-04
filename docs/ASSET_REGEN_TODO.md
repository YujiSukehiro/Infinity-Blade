# Asset regeneration list (Ebbsworn)

The code, data, tests and tools now use the Ebbsworn names and story from `docs/ORIGINAL_GAME_BIBLE.md`. The binary assets were not regenerated. Each file below still shows, speaks or internally names the previous cast and staging. The right-hand column is what it should become; section numbers refer to the bible.

File names in sections 1 to 8 are already the new names, so a regenerated file can be dropped in at the same path. Run `python3 tools/build_asset_manifest.py` after replacing anything under `public/assets/`.

## 1. Things to settle before regenerating

- **Voice references are third-party voices.** The nine files under `assets_src/voices/` are named after other productions' performers and characters, and the tool docs describe the shipped voice-over as cloned from them. Replace them with recordings you have the right to use before any voice is regenerated, then retrain the six weight files in section 7. Until then every spoken file in sections 4 and 5 carries those voices.
- **The 33 voice files still speak the old script.** Their file names and subtitles are new; the audio is not. The same is true of the 18 cutscene sound masters and the 10 spoken taunts.
- **Cutscene video still shows the old staging** (throne, kneeling duel, storm cathedral, globe projection). The procedural ending projection in `public/js/game/cutscene_director.js` and `renderer_pbr.js` also still draws a globe with continents, a scarred crescent and drifting shards; only its labels were renamed. Restaging it as "light through the floorboards" / "another light up the coast" is a renderer change and was left for the art pass.
- **Three QA tools read reference plates that were deleted** with `docs/reference_standards/`: `tools/qa/audit_all_150_clips_physics.py` (`load_gold_crop`), `tools/mesh_builders/build_characters.py` (`fit_ref_plate` callers) and `tools/render_scene_composite.py` (`ref_dir`). They need new reference plates rendered from the bible concept prompts, or those comparison panels removed.

## 2. Characters (`public/assets/models/characters/`)

All 28 enemy models were built as plate-armoured knights, brutes, giants and mechs. Each needs a new sculpt in the wreck-salvage armour language (bible 7) with one identifiable ship object. Clip names inside each file are listed in section 9.

| File | Rig | Now named | Bible entry |
|---|---|---|---|
| `foe_01.glb` | RIG_A_KNIGHT | Shingle-Picker | 5 Regular enemies (wreckers of the Stack) |
| `foe_02.glb` | RIG_A_KNIGHT | Gaffman | 5 Regular enemies (wreckers of the Stack) |
| `foe_03.glb` | RIG_A_KNIGHT | Prize-Master | 5 Regular enemies (wreckers of the Stack) |
| `foe_04.glb` | RIG_A_KNIGHT | Chainwarden | 5 Regular enemies (wreckers of the Stack) |
| `foe_05.glb` | RIG_A_KNIGHT | Lantern-Jack | 5 Regular enemies (wreckers of the Stack) |
| `foe_06.glb` | RIG_A_KNIGHT | Pressed Hand | 5 Regular enemies (wreckers of the Stack) |
| `foe_07.glb` | RIG_A_KNIGHT | The Keeper of the False Light | 4.6 The Keeper of the False Light |
| `foe_08.glb` | RIG_A_KNIGHT | Mistress Evenlode, the Cantor | 4.5 Mistress Evenlode, the Cantor |
| `foe_09.glb` | RIG_B_BRUTE | Figurehead-Bearer | 5 Regular enemies (wreckers of the Stack) |
| `foe_10.glb` | RIG_B_BRUTE | Corposant Brute | 5 Regular enemies (wreckers of the Stack) |
| `foe_11.glb` | RIG_B_BRUTE | Flare Brute | 5 Regular enemies (wreckers of the Stack) |
| `foe_12.glb` | RIG_B_BRUTE | Rime Brute | 5 Regular enemies (wreckers of the Stack) |
| `foe_13.glb` | RIG_B_BRUTE | Verdigris Brute | 5 Regular enemies (wreckers of the Stack) |
| `foe_14.glb` | RIG_B_BRUTE | Stevedore | 5 Regular enemies (wreckers of the Stack) |
| `foe_15.glb` | RIG_B_BRUTE | Ballast-Bearer | 5 Regular enemies (wreckers of the Stack) |
| `foe_16.glb` | RIG_B_BRUTE | Hatchwarden | 5 Regular enemies (wreckers of the Stack) |
| `foe_17.glb` | RIG_B_BRUTE | Brannoch Tole, the Shingle Reeve | 4.1 Brannoch Tole, the Shingle Reeve |
| `foe_18.glb` | RIG_B_BRUTE | The Briner | 5 (the Briner, Throat vault officer) |
| `foe_19.glb` | RIG_C_DUAL | Rigger | 5 Regular enemies (wreckers of the Stack) |
| `foe_20.glb` | RIG_C_DUAL | Flenser | 5 Regular enemies (wreckers of the Stack) |
| `foe_21.glb` | RIG_C_DUAL | Isaude Pell, the Tallywife | 4.2 Isaude Pell, the Tallywife |
| `foe_22.glb` | RIG_D_GIANT | Tide-Ox | 5 Regular enemies (wreckers of the Stack) |
| `foe_23.glb` | RIG_D_GIANT | Mastbreaker | 5 Regular enemies (wreckers of the Stack) |
| `foe_24.glb` | RIG_D_GIANT | Dredger | 5 Regular enemies (wreckers of the Stack) |
| `foe_25.glb` | RIG_D_GIANT | Hob Capstan, the Windlass | 4.3 Hob Capstan, the Windlass |
| `foe_26.glb` | RIG_E_MECH | Lamp-Engine | 5 Regular enemies (wreckers of the Stack) |
| `foe_27.glb` | RIG_E_MECH | Buoy-Walker | 5 Regular enemies (wreckers of the Stack) |
| `foe_28.glb` | RIG_E_MECH | Fathom Nine, the Bellman | 4.4 Fathom Nine, the Bellman |

`forge_shared_clips.glb` (same folder) carries the shared animation set; see section 9.

## 3. Hero rigs and gear (`public/assets/models/equipment/`, `public/assets/ui/icons/`)

The hero is Odalie Renn, the Pilot (bible 3): oilskin, cork vest, inked forearm, no plate armour. The nine body rigs are plate suits and need replacing first.

| File | Now named | Bible entry |
|---|---|---|
| `hero_arm_01.glb` | Oilskin Rig | 3 The hero (tier looks: Washed Up, Salted, Glassed, Lit) and 7 Armour language |
| `hero_arm_02.glb` | Cork and Canvas Rig | 3 The hero (tier looks: Washed Up, Salted, Glassed, Lit) and 7 Armour language |
| `hero_arm_03.glb` | Chain-Locker Rig | 3 The hero (tier looks: Washed Up, Salted, Glassed, Lit) and 7 Armour language |
| `hero_arm_04.glb` | Copper-Sheathed Rig | 3 The hero (tier looks: Washed Up, Salted, Glassed, Lit) and 7 Armour language |
| `hero_arm_05.glb` | Basalt-Scale Rig | 3 The hero (tier looks: Washed Up, Salted, Glassed, Lit) and 7 Armour language |
| `hero_arm_06.glb` | Lampwright's Rig | 3 The hero (tier looks: Washed Up, Salted, Glassed, Lit) and 7 Armour language |
| `hero_arm_07.glb` | Dark-Lantern Rig | 3 The hero (tier looks: Washed Up, Salted, Glassed, Lit) and 7 Armour language |
| `hero_arm_08.glb` | Fathom Nine Dress | 3 The hero (tier looks: Washed Up, Salted, Glassed, Lit) and 7 Armour language |
| `hero_arm_09.glb` | Drowned Fathom Dress | 3 The hero (tier looks: Washed Up, Salted, Glassed, Lit) and 7 Armour language |

Gear models and their shop icons were modelled on the previous item set. Display names and descriptions are new (see `public/js/data/items_db.js`); the meshes and 156 icons are not. Counts: 54 weapons (`wpn_NN.glb`), 29 shields (`shd_NN.glb`), 31 helmets (`hlm_NN.glb` plus holiday variants), 23 rings (`rng_NN.glb`). Target: bible 7 "Weapon language" (tools first: hooks, gaffs, adzes, marlinspikes, capstan bars) and "Armour language" (helmets are nautical objects). The ones whose shape is most tied to the old game:

| File | Now named | Should become |
|---|---|---|
| `wpn_43.glb` | Dead Reckoning | Dead Reckoning, the officer's sword that opens the Tide Door (inventory 4.1) |
| `wpn_44.glb` | Leviathan Tooth | bible 7 weapon / armour language; inventory 4.3 item names |
| `wpn_53.glb` | Bellman's Clapper | bible 7 weapon / armour language; inventory 4.3 item names |
| `wpn_54.glb` | Drowned Clapper | bible 7 weapon / armour language; inventory 4.3 item names |
| `wpn_35.glb` | Last Sounding | bible 7 weapon / armour language; inventory 4.3 item names |
| `shd_25.glb` | Leviathan Scale | bible 7 weapon / armour language; inventory 4.3 item names |
| `shd_29.glb` | Drowned Porthole | bible 7 weapon / armour language; inventory 4.3 item names |
| `rng_17.glb` | Leviathan Barb | bible 7 weapon / armour language; inventory 4.3 item names |
| `hlm_30.glb` | Bellman's Dome | bible 7 weapon / armour language; inventory 4.3 item names |
| `hero_arm_08.glb` | Fathom Nine Dress | bible 7 weapon / armour language; inventory 4.3 item names |

## 4. Voice-over (`public/assets/audio/vo/`)

Re-record all 33. The text below is the current line (Skerrant lines are spoken in Skerrant with this subtitle; Renn and the Mate speak the plain tongue).

| File | Speaker | Line |
|---|---|---|
| `vo_01_mate_chart_shows_nothing.m4a` | Mate of the Patient Wren | Pilot. The chart shows nothing on that bearing. Nothing at all. |
| `vo_02_reeve_sea_collects.m4a` | Wrecker of the Stack | Wreck-taker. The sea collects its debt. |
| `vo_03_renn_two_hundred_twelve.m4a` | Odalie Renn, the Pilot | Two hundred and twelve. Start again. |
| `vo_04_wrecker_bark_wreck_taker.m4a` | Wrecker of the Stack | Wreck-taker! Come on, wreck-taker! |
| `vo_05_wrecker_bark_flood_coming.m4a` | Wrecker of the Stack | Flood's coming! The sea sinks you. |
| `vo_06_wrecker_bark_no_name.m4a` | Wrecker of the Stack | No name, no debt! |
| `vo_07_wrecker_bark_come_drowned.m4a` | Wrecker of the Stack | Come, drowned one — give back the salt, give back the blade, and sink! |
| `vo_08_keeper_youre_early.m4a` | The Keeper of the False Light | Come in, drowned one. Have you counted right? You're early. The sea usually takes longer to send the bill. |
| `vo_09_renn_steering_at_you.m4a` | Odalie Renn, the Pilot | I steered by you. Now I'm steering at you. |
| `vo_10_keeper_choose_where.m4a` | The Keeper of the False Light | The sea was always going to have them. I only choose where. Eyes to the light! |
| `vo_11_renn_marl_is_dead.m4a` | Odalie Renn, the Pilot | Marl is dead. I put her down myself. |
| `vo_12_keeper_light_isnt.m4a` | The Keeper of the False Light | Marl's dead. The Light isn't. What did you think you were killing? A keeper. There is always another keeper. |
| `vo_13_keeper_not_one_ship.m4a` | The Keeper of the False Light | Not one ship I didn't weep for. Not one I'd give back. Down you go — the ebb will hand you up again. |
| `vo_14_keeper_want_trimming.m4a` | The Keeper of the False Light | It'll want trimming by morning. Somebody will. Tend it, or break it. |
| `vo_15_keeper_false_light_true_light.m4a` | The Keeper of the False Light | False light, true light: light. Lift the crown. There — a ship is already altering course toward you. Count them as they come, Keeper. You won't need the names any more. |
| `vo_16_renn_its_warm.m4a` | Odalie Renn, the Pilot | It's warm. Of course it's warm. |
| `vo_17_keeper_hands_off_light.m4a` | The Keeper of the False Light | Hands off the Light! Back to the sea, drowned one! |
| `vo_18_keeper_look_down.m4a` | The Keeper of the False Light | Break the lens... the Light does not sink. Look down, drowned one. Look below. |
| `vo_19_tallywife_lot_213.m4a` | Isaude Pell, the Tallywife | Lot two-thirteen. One pilot, water-damaged. Do I hear an opening bid? |
| `vo_20_windlass_ebb_flood.m4a` | Hob Capstan, the Windlass | Ebb... flood... ebb... |
| `vo_21_briner_piece_of_it.m4a` | The Briner | You're carrying a piece of it, aren't you? |
| `vo_22_renn_what_is_kept.m4a` | Odalie Renn, the Pilot | What are you keeping down here? |
| `vo_23_briner_kept_in_salt.m4a` | The Briner | What the Court can't sell, I keep in salt. The sea doesn't give back, and neither do I. That shard has seen you, and you can't count what it saw. Come on, then — one of us goes in the cask. |
| `vo_24_bellman_nine_bells.m4a` | Fathom Nine, the Bellman | Nine bells. |
| `vo_25_cantor_true_eye.m4a` | Mistress Evenlode, the Cantor | A true eye, pilot. You held your course all the way down. |
| `vo_26_renn_what_is_it.m4a` | Odalie Renn, the Pilot | That stalk. What is it? |
| `vo_27_cantor_where_its_feeding.m4a` | Mistress Evenlode, the Cantor | We don't lure ships. We only tell you where it's feeding. The Court built its house around the mouth. |
| `vo_28_renn_name_it.m4a` | Odalie Renn, the Pilot | Give it a name. |
| `vo_29_cantor_sing_the_bearing.m4a` | Mistress Evenlode, the Cantor | It has no name. It is an eye, and the sea is its hand. I sing it the bearing it wants, and it gives the Reach slack water in return. An honest debt. |
| `vo_30_renn_answer_for_them.m4a` | Odalie Renn, the Pilot | Two hundred and twelve went down on your bearing. I answer for them. |
| `vo_31_cantor_read_the_flags.m4a` | Mistress Evenlode, the Cantor | Then read my flags, pilot. Some of them are true. |
| `vo_32_cantor_another_light.m4a` | Mistress Evenlode, the Cantor | Cut it, then... there is always another light, further up the coast... |
| `vo_33_renn_then_ill_walk.m4a` | Odalie Renn, the Pilot | Then I'll walk. |

## 5. Cutscenes, taunts and other spoken or sung audio

| Files | What they still contain | Bible entry |
|---|---|---|
| `public/assets/video/cutscenes/SCENE_01_FALSE_LIGHT.mp4`, `public/assets/audio/cutscenes/SCENE_01_FALSE_LIGHT.m4a` | previous staging and voices for this slot | 8 Cutscene outline: PROLOGUE • A LIGHT WHERE NO LIGHT SHOULD BE |
| `public/assets/video/cutscenes/SCENE_01B_BOARDING.mp4`, `public/assets/audio/cutscenes/SCENE_01B_BOARDING.m4a` | previous staging and voices for this slot | 8 Cutscene outline: BOARDING |
| `public/assets/video/cutscenes/SCENE_02_FIRST_EBB.mp4`, `public/assets/audio/cutscenes/SCENE_02_FIRST_EBB.m4a` | previous staging and voices for this slot | 8 Cutscene outline: FIRST EBB |
| `public/assets/video/cutscenes/SCENE_03_THE_FLOOD.mp4`, `public/assets/audio/cutscenes/SCENE_03_THE_FLOOD.m4a` | previous staging and voices for this slot | 8 Cutscene outline: THE FLOOD |
| `public/assets/video/cutscenes/SCENE_04A_LANTERN_FIRST.mp4`, `public/assets/audio/cutscenes/SCENE_04A_LANTERN_FIRST.m4a` | previous staging and voices for this slot | 8 Cutscene outline: THE LANTERN |
| `public/assets/video/cutscenes/SCENE_04B_LANTERN_NEW_KEEPER.mp4`, `public/assets/audio/cutscenes/SCENE_04B_LANTERN_NEW_KEEPER.m4a` | previous staging and voices for this slot | 8 Cutscene outline: A DIFFERENT KEEPER |
| `public/assets/video/cutscenes/SCENE_04C_BLEACHED.mp4`, `public/assets/audio/cutscenes/SCENE_04C_BLEACHED.m4a` | previous staging and voices for this slot | 8 Cutscene outline: BLEACHED |
| `public/assets/video/cutscenes/SCENE_05_THE_LENS.mp4`, `public/assets/audio/cutscenes/SCENE_05_THE_LENS.m4a` | previous staging and voices for this slot | 8 Cutscene outline: THE LENS |
| `public/assets/video/cutscenes/SCENE_05A_ENDING_TEND.mp4`, `public/assets/audio/cutscenes/SCENE_05A_ENDING_TEND.m4a` | previous staging and voices for this slot | 8 Cutscene outline: ENDING: TEND |
| `public/assets/video/cutscenes/SCENE_05B_BREAK_PHASE_2.mp4`, `public/assets/audio/cutscenes/SCENE_05B_BREAK_PHASE_2.m4a` | previous staging and voices for this slot | 8 Cutscene outline: BREAK THE LENS |
| `public/assets/video/cutscenes/SCENE_06_ENDING_BREAK.mp4`, `public/assets/audio/cutscenes/SCENE_06_ENDING_BREAK.m4a` | previous staging and voices for this slot | 8 Cutscene outline: ENDING: BREAK |
| `public/assets/video/cutscenes/SCENE_07A_TIDE_DOOR.mp4`, `public/assets/audio/cutscenes/SCENE_07A_TIDE_DOOR.m4a` | previous staging and voices for this slot | 8 Cutscene outline: THE TIDE DOOR |
| `public/assets/video/cutscenes/SCENE_07B_TALLYWIFE.mp4`, `public/assets/audio/cutscenes/SCENE_07B_TALLYWIFE.m4a` | previous staging and voices for this slot | 8 Cutscene outline: THE COUNTING VAULT |
| `public/assets/video/cutscenes/SCENE_07C_WINDLASS.mp4`, `public/assets/audio/cutscenes/SCENE_07C_WINDLASS.m4a` | previous staging and voices for this slot | 8 Cutscene outline: THE WINDLASS PIT |
| `public/assets/video/cutscenes/SCENE_07D_BRINER.mp4`, `public/assets/audio/cutscenes/SCENE_07D_BRINER.m4a` | previous staging and voices for this slot | 8 Cutscene outline: THE BRINE CISTERN |
| `public/assets/video/cutscenes/SCENE_08A_BELLMAN.mp4`, `public/assets/audio/cutscenes/SCENE_08A_BELLMAN.m4a` | previous staging and voices for this slot | 8 Cutscene outline: THE BELL CHAMBER |
| `public/assets/video/cutscenes/SCENE_08B_THE_ROOT.mp4`, `public/assets/audio/cutscenes/SCENE_08B_THE_ROOT.m4a` | previous staging and voices for this slot | 8 Cutscene outline: THE ROOT |
| `public/assets/video/cutscenes/SCENE_08C_DAWN_CAUSEWAY.mp4`, `public/assets/audio/cutscenes/SCENE_08C_DAWN_CAUSEWAY.m4a` | previous staging and voices for this slot | 8 Cutscene outline: ENDING: THE ROOT |
| `public/assets/audio/sfx/vox_taunt_*.m4a` (10) | spoken taunts with the old wording and cloned voices; new wording is in `public/js/audio/combat_vocals.js` | 10 Sample voice lines |
| `public/assets/audio/sfx/vox_hero_*.m4a` (10), `vox_keeper_*.m4a` (3), `vox_foe_*.m4a` (4) and the other `vox_*` grunts | male knight grunts; the hero is now a woman navigator | 3 The hero; 4 antagonists |
| `public/assets/audio/sfx/relic_blade_swing.m4a` | signature swing made for the old key blade | Dead Reckoning (inventory 4.1) |
| `public/assets/audio/music/track_01.m4a` .. `track_11.m4a` | orchestral dark-fantasy score | 7 Audio: bells, harmonium, concertina, bowed saw, drone chorus; no orchestra hits |

## 6. Arenas, props, textures and UI art

| File | Now named | Bible entry |
|---|---|---|
| `arenas/node_00_prologue_throne.glb` | Deck of the Patient Wren (Prologue — the Night of the Wreck) | 6 Setting; 7 Architecture rules |
| `arenas/node_01_river_bridge.glb` | The Shingle | 6 Setting; 7 Architecture rules |
| `arenas/node_02_drawbridge_tree.glb` | The Causeway and Chain Gate | 6 Setting; 7 Architecture rules |
| `arenas/node_03a_courtyard_arch.glb` | Stern Gate Passage | 6 Setting; 7 Architecture rules |
| `arenas/node_03b_balcony_1.glb` | Quarter Gallery | 6 Setting; 7 Architecture rules |
| `arenas/node_04_statue_courtyard.glb` | Figurehead Yard | 6 Setting; 7 Architecture rules |
| `arenas/node_05_long_bridge.glb` | The Ropewalk | 6 Setting; 7 Architecture rules |
| `arenas/node_06_lower_hall.glb` | The Auction Floor | 6 Setting; 7 Architecture rules |
| `arenas/node_07_central_stairway.glb` | Bidders' Stair | 6 Setting; 7 Architecture rules |
| `arenas/node_08_balcony_2.glb` | The Gallery of Bells | 6 Setting; 7 Architecture rules |
| `arenas/node_09_atrium_elevator.glb` | The Oil Stair and Hoist | 6 Setting; 7 Architecture rules |
| `arenas/node_10_throne_antechamber.glb` | The Watch Room | 6 Setting; 7 Architecture rules |
| `arenas/node_11_throne_room.glb` | The Lantern | 6 Setting; 7 Architecture rules |
| `arenas/node_12_prison_well.glb` | The Sump | 6 Setting; 7 Architecture rules |
| `arenas/node_13_dungeon_corridor.glb` | The Bilgeway | 6 Setting; 7 Architecture rules |
| `arenas/node_14a_tide_door.glb` | The Tide Door | 6 Setting; 7 Architecture rules |
| `arenas/node_14b_dungeon_stairs.glb` | Weeded Stair | 6 Setting; 7 Architecture rules |
| `arenas/node_15_counting_vault.glb` | The Counting Vault | 6 Setting; 7 Architecture rules |
| `arenas/node_16_windlass_pit.glb` | The Windlass Pit | 6 Setting; 7 Architecture rules |
| `arenas/node_17_brine_cistern.glb` | The Brine Cistern | 6 Setting; 7 Architecture rules |
| `arenas/node_18_root.glb` | The Root | 6 Setting; 7 Architecture rules |
| `arenas/arena_dry_dock.glb` | The Dry Dock (Survivor & 1v1 Versus) | 6 Setting; 7 Architecture rules |
| `arenas/arena_dry_dock.glb` | the Dry Dock | 6 Setting (arena) |
| `props/prop_tide_lock.glb` | the Tide Door lock | 6 Setting (the Tide Door) |
| `textures/mat_scifi_rebirth_ceramic_{albedo,normal,orm}.webp` | old laboratory ceramic set. **Cannot be renamed yet**: referenced by URI from inside 26 shipped `.glb` files | retire; Root materials: basalt, black water, kelp (6, 7) |
| `textures/mat_aegis_infinity_{albedo,normal,orm,emissive}.webp` | old glowing-circuit set. **Cannot be renamed yet**: referenced by URI from inside 14 shipped `.glb` files | retire; "no glowing circuitry" (7) |
| `textures/mat_lens_brass_{albedo,normal,orm,emissive}.webp` | renamed from the old gold-and-platinum trim; pixels unchanged | lens brass and prism glass (7 Materials) |
| `textures/sky_root_cavern.webp`, `textures/sky_throne_golden.webp`, `textures/sky_storm_cliffs.webp` | old skies (laboratory cavern, golden throne storm) | overcast teal coastal skies; warm light reserved for the Light (7 Palette) |
| `ui/app_icon_180.png`, `ui/app_icon_512.png`, `ui/shield_crest.png`, `ui/store_olive_backdrop.png`, `ui/rune_atlas.png` | icons and heraldic UI made for the old title (not opened during this pass; check by eye). The old-name `ui/title_logo.png` is deleted; the title is the CSS wordmark | 1 Title; 7 UI: engraved brass, chart linework, no heraldic shields |
| `ui/icons/*.webp` (156) | shop icons rendered from the old gear meshes | regenerate after section 3 |

## 7. Source-side voice inputs and trained weights

| File | Problem | Action |
|---|---|---|
| `assets_src/voices/hero/actor_ref_blaidd.wav` | third-party voice reference (see section 1) | replace with a licensed or original reference for this role |
| `assets_src/voices/mate/actor_ref_morgan_freeman.wav` | third-party voice reference (see section 1) | replace with a licensed or original reference for this role |
| `assets_src/voices/keeper/actor_ref_death.wav` | third-party voice reference (see section 1) | replace with a licensed or original reference for this role |
| `assets_src/voices/cantor/actor_ref_gandalf.wav` | third-party voice reference (see section 1) | replace with a licensed or original reference for this role |
| `assets_src/voices/briner/actor_ref_gandalf.wav` | third-party voice reference (see section 1) | replace with a licensed or original reference for this role |
| `assets_src/voices/tallywife/actor_ref_attenborough.wav` | third-party voice reference (see section 1) | replace with a licensed or original reference for this role |
| `assets_src/voices/windlass/actor_ref_john_butler.wav` | third-party voice reference (see section 1) | replace with a licensed or original reference for this role |
| `assets_src/voices/bellman/actor_ref_blaidd.wav` | third-party voice reference (see section 1) | replace with a licensed or original reference for this role |
| `assets_src/voices/foe/actor_ref_blaidd.wav` | third-party voice reference (see section 1) | replace with a licensed or original reference for this role |
| `tools/forge_audio/kokoro_tuned_speaker_weights.safetensors` | trained on those references; three of them also embed old role names in their metadata | retrain after the references are replaced |
| `tools/forge_audio/kokoro_v44_lora_weights.safetensors` | trained on those references; three of them also embed old role names in their metadata | retrain after the references are replaced |
| `tools/forge_audio/kokoro_v45_expressive_weights.safetensors` | trained on those references; three of them also embed old role names in their metadata | retrain after the references are replaced |
| `tools/forge_audio/nextgen_sota_conditioning_weights.safetensors` | trained on those references; three of them also embed old role names in their metadata | retrain after the references are replaced |
| `tools/forge_audio/tangoflux_v44_grunt_conditioning.safetensors` | trained on those references; three of them also embed old role names in their metadata | retrain after the references are replaced |
| `tools/forge_audio/v47_method_acted_speaker_weights.safetensors` | trained on those references; three of them also embed old role names in their metadata | retrain after the references are replaced |
| `tools/forge_v2/tuned_bone_skin_weights.safetensors`, `tools/forge_v2/kimodo_diffused_priors.npz` | fitted to the old character meshes | refit after section 2 |

## 8. Local inputs the tools now look for under new names

These files are not in the repository; they live in local caches or `build/`. The tools were renamed along with everything else, so each tool now expects the name on the right. Most are source-era material and should be replaced rather than renamed.

| Old local name | Name the tools now expect |
|---|---|
| `Armored_knight_confronts_God_King_faef3b0d.mp4` | `Armored_knight_confronts_Keeper_faef3b0d.mp4` |
| `God_King_Raidriar_descends_steps_ea5107bc.mp4` | `Keeper_descends_steps_ea5107bc.mp4` |
| `God_King_stabbing_kneeling_knight_49b64163.mp4` | `Keeper_stabbing_kneeling_knight_49b64163.mp4` |
| `Deathless_rules_mankind_c3adf646.mp4` | `LampCourt_rules_mankind_c3adf646.mp4` |
| `Warlord_confronts_Ausar_22f166cc.mp4` | `Warlord_confronts_Wren_22f166cc.mp4` |
| `ib1_bull_gate_relief.jpg` | `game_bull_gate_relief.jpg` |
| `ib1_ornate_armor_trim.jpg` | `game_ornate_armor_trim.jpg` |
| `ib1_skybox_storm_cliffs.jpg` | `game_skybox_storm_cliffs.jpg` |
| `deathless_gold_platinum_trim.jpg` | `lamp_court_gold_platinum_trim.jpg` |
| `scifi_rebirth_lab_panorama.jpg` | `scifi_root_vault_lab_panorama.jpg` |
| `siris_campaign_all_master.wav` | `hero_campaign_all_master.wav` |
| `siris_combat_vox_master.wav` | `hero_combat_vox_master.wav` |
| `raidriar_campaign_part1_master.wav` | `keeper_campaign_part1_master.wav` |
| `raidriar_campaign_part2_master.wav` | `keeper_campaign_part2_master.wav` |
| `raidriar_prologue_3lines_master.wav` | `keeper_prologue_3lines_master.wav` |
| `ausar_prologue_2lines_master.wav` | `wren_prologue_2lines_master.wav` |
| `step_315_shot_1_raidriar_1155s.png` | `step_315_shot_1_keeper_1155s.png` |
| `step_361_shot_4_ib1_combo_4.png` | `step_361_shot_4_game_combo_4.png` |
| `ref_siris.png / ref_ausar.png / ref_raidriar.png / ref_dark_knight.png` | ref_hero.png / ref_wren.png / ref_keeper.png / ref_reeve.png (regenerate from the new prompts in `tools/forge_v3_meshes/generate_concept_and_turnaround_plates.py`) |
| `ib_wpn43_brep.npz, ib_shr_brep_iter01b.npz` | eb_wpn43_brep.npz, eb_shr_brep_iter01b.npz (caches; rebuilt on demand) |
| `build/previews/iter*_{siris,titans,bloodline,zeromech,dragoor,citadel}*.png` | same names with hero / foes / ebb / bellman / leviathan / garrow (outputs; rebuilt on demand) |

## 9. Names baked inside shipped `.glb` files

These cannot change without re-exporting the file. Animation clip names are translated at load time by `EMBEDDED_CLIP_NAME_COMPAT` in `public/js/engine/gltf_loader.js` (the three.js path in `renderer_pbr.js` uses the same map), so code and tests only ever see the new names. Remove an entry from that map when its clip is re-exported under the new name.

| Baked clip name | Name used in code | Files |
|---|---|---|
| `GodKing_Infinity_Flurry` | `Keeper_Lens_Flurry` | 2 (forge_shared_clips.glb, foe_07.glb) |
| `Raidriar_Helio_Tempest` | `Keeper_Helio_Tempest` | 2 (forge_shared_clips.glb, foe_07.glb) |
| `Raidriar_Blade_Skyward` | `Keeper_Blade_Skyward` | 2 (forge_shared_clips.glb, foe_07.glb) |
| `ZeroMech_Hydraulic_Slam` | `Bellman_Hydraulic_Slam` | 4 (forge_shared_clips.glb, foe_26.glb, ...) |
| `Archarin_Mirror_Fury` | `Cantor_Mirror_Fury` | 3 (forge_shared_clips.glb, foe_07.glb, ...) |
| `Titan_Shield_Bash_Kick` | `Foe_Shield_Bash_Kick` | 29 (forge_shared_clips.glb, foe_01.glb, ...) |
| `Titan_Unblockable_Sky_Cleave` | `Foe_Unblockable_Sky_Cleave` | 29 (forge_shared_clips.glb, foe_01.glb, ...) |
| `Intro_Taunt_Raidriar` | `Intro_Taunt_Keeper` | 2 (forge_shared_clips.glb, foe_07.glb) |
| `Intro_Taunt_ZeroMech` | `Intro_Taunt_Bellman` | 2 (forge_shared_clips.glb, foe_28.glb) |
| `Intro_Taunt_Gortoel` | `Intro_Taunt_Windlass` | 2 (forge_shared_clips.glb, foe_25.glb) |
| `Intro_Taunt_Kuero` | `Intro_Taunt_Tallywife` | 2 (forge_shared_clips.glb, foe_21.glb) |
| `Intro_Taunt_Ealoseum` | `Intro_Taunt_Briner` | 2 (forge_shared_clips.glb, foe_18.glb) |
| `Boss_Intro_Raidriar` | `Boss_Intro_Keeper` | 2 (forge_shared_clips.glb, foe_07.glb) |
| `Boss_Intro_ZeroMech` | `Boss_Intro_Bellman` | 2 (forge_shared_clips.glb, foe_28.glb) |
| `Boss_Intro_Gortoel` | `Boss_Intro_Windlass` | 2 (forge_shared_clips.glb, foe_25.glb) |
| `Boss_Intro_Kuero` | `Boss_Intro_Tallywife` | 2 (forge_shared_clips.glb, foe_21.glb) |
| `Boss_Intro_Ealoseum` | `Boss_Intro_Briner` | 2 (forge_shared_clips.glb, foe_18.glb) |
| `Cutscene_Plunge_Obelisk` | `Cutscene_Plunge_Tide_Door` | 10 (forge_shared_clips.glb, hero_arm_01.glb, ...) |

Other baked names (no compatibility map; nothing in the game looks them up except where noted):

| Kind | Baked name | In (current file name) | Note |
|---|---|---|---|
| node | `arena_coliseum` | `arena_dry_dock.glb` |  |
| node | `node_00_prologue_throne` | `node_00_prologue_throne.glb` |  |
| node | `node_11_throne_room` | `node_11_throne_room.glb` |  |
| node | `rng_17_Dragoor_Scale` | `rng_17.glb` |  |
| node | `shd_25_Dragoor_Bone` | `shd_25.glb` |  |
| node | `wpn_43_The_Infinity_Blade` | `wpn_43.glb` | the renderer still treats material names containing "infinity" as energy surfaces (three marked checks) |
| node | `wpn_44_Dragoor_Blade` | `wpn_44.glb` |  |
| node | `prop_obelisk` | `prop_tide_lock.glb` |  |
| mesh | `arena_coliseum_mesh` | `arena_dry_dock.glb` |  |
| mesh | `node_00_prologue_throne_mesh` | `node_00_prologue_throne.glb` |  |
| mesh | `node_11_throne_room_mesh` | `node_11_throne_room.glb` |  |
| mesh | `rng_17_Dragoor_Scale` | `rng_17.glb` |  |
| mesh | `shd_25_Dragoor_Bone` | `shd_25.glb` |  |
| mesh | `wpn_43_The_Infinity_Blade` | `wpn_43.glb` | the renderer still treats material names containing "infinity" as energy surfaces (three marked checks) |
| mesh | `wpn_44_Dragoor_Blade` | `wpn_44.glb` |  |
| mesh | `prop_obelisk_mesh` | `prop_tide_lock.glb` |  |
| material | `coliseum_arena_sand` | `arena_dry_dock.glb` | asserted by `tests/test_engine.mjs`; written by `tools/mesh_builders/build_arenas.py` |
| material | `forge_kit_obsidian_throne` | `node_00_prologue_throne.glb` |  |
| material | `distant_citadel_stone` | `node_01_river_bridge.glb`, `node_02_drawbridge_tree.glb`, `node_03a_courtyard_arch.glb` and 6 more | written by `tools/mesh_builders/build_arenas.py` |
| material | `scifi_rebirth_white` | `node_14a_tide_door.glb`, `node_18_root.glb`, `prop_tide_lock.glb` | matched by name in `renderer_pbr.js` (two marked checks) and `tools/forge_cinema/cinema_studio.html` |
| material | `DeathlessKnuckleGem` | `wpn_35.glb` |  |
| material | `wpn_43_The_Infinity_Blade_neural_pbr` | `wpn_43.glb` | the renderer still treats material names containing "infinity" as energy surfaces (three marked checks) |
| material | `DragoorScaleLeatherGrip` | `wpn_44.glb` |  |
| material | `DragoorGildedWingGuard` | `wpn_44.glb` |  |
| material | `DragoorCrimsonBronzeFuller` | `wpn_44.glb` |  |
| material | `DragoorMoltenEmberRunes` | `wpn_44.glb` |  |
| material | `DragoorVolcanicObsidian` | `wpn_44.glb` |  |
| scene | `arena_coliseum` | `arena_dry_dock.glb` |  |
| scene | `node_00_prologue_throne` | `node_00_prologue_throne.glb` |  |
| scene | `node_11_throne_room` | `node_11_throne_room.glb` |  |
| scene | `prop_obelisk` | `prop_tide_lock.glb` |  |
| image URI | `../../textures/mat_scifi_rebirth_ceramic_*.webp` | 26 models (arenas, `hlm_30.glb`, `prop_tide_lock.glb`, ...) | reason those three texture files keep their names |
| image URI | `../../textures/mat_aegis_infinity_*.webp` | 14 models (arenas, `prop_key_skeleton.glb`, ...) | reason those four texture files keep their names |

Clip names `Cutscene_Throne_Command` and `Cutscene_Reclaim_Sword_Rise`, and arena node names `node_00_prologue_throne`, `node_10_throne_antechamber`, `node_11_throne_room`, use ordinary words rather than source names and were left as they are; rename them when those assets are rebuilt as the Shingle and the Lantern.
