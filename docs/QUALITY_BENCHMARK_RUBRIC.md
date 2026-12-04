# Ebbsworn — 12-Hour Overnight Swarm Quality Benchmark Rubric & Escalation Charter

## 0. Hard Guardrails (Enforced Every Cycle `01..24`)
1. **$0 Cost Rule**: Strictly free/open-source local models, tools, and procedural/B-Rep/AI pipelines (`$0.00` spend).
2. **Storage Floor (`>= 60 GB` Free Disk at All Times)**:
   - Check `df -h .` at the start and end of every cycle on Apple M5 Pro (`64 GB` RAM).
   - If testing a newly downloaded open-source HuggingFace/GitHub model pushes free space toward the floor or loses to the previous model on a feature branch:
     1. Revert the feature branch cleanly (`git checkout main && git branch -D feat/iter-XX-...`),
     2. Delete the losing model cache, AND
     3. Re-download/verify any evicted prior model weights so `main` and its asset builders remain **100% reproducible and working**.
3. **Strict Feature-Branch + Full Live Playtest Merge Gate**:
   - Every iteration works on `feat/iter-XX-<slug>` branched from `main`.
   - **NEVER merge into `main` without ALL 3 gates passing**:
     1. Full automated test suite (`node --test tests/*.mjs` — `63+` tests, `0` failures),
     2. Side-by-side visual comparison (`read_file`) against the visual identity rules in `docs/ORIGINAL_GAME_BIBLE.md` (section 7: palette, materials, architecture, armour and weapon language) and the last accepted build,
     3. Full, non-partial Stage `1 -> 22` live WebGL2 `HumanPlaytestBot` playthrough (`http://127.0.0.1:8090/?bot=human&fresh=1`) at realistic human reaction speeds (`Err: 0`, `0` console/page errors, `0` HTTP `>=400`).
4. **Crash-Free Rule**: Never invoke `/opt/homebrew/bin/blender` CLI (`SIGSEGV 139`). Use `FreeCAD 1.1.4` (`freecadcmd`), `Three.js 0.187.0`, Python `trimesh`/`scipy`/`numba`/`pygltflib`, local MLX / PyTorch MPS models (`TRELLIS.2-4B`, `DetailGen3D`, `Make-It-Animatable`, `HY-Motion-1.0`, `Kimodo-SOMA-SEED-v1.1`, `MoCapAnythingV2`, `FLUX.2-klein-4B`, `Kokoro-82M` / `Qwen3-TTS` / XTTS), and Antigravity's `image-generator` & `browser` subagents.

---

## 1. The 6 Quality Pillars & Gold-Standard Grading Criteria

### Pillar A — Biomechanical Combat Animation Physics + Big-Move Pizzazz
- **Physics Grounding**:
  - Grounded center-of-mass weight shifts (pelvis translation/drop on lunges, blocks, dodges, and heavy landings — zero "floating torso with waving arms").
  - Proper kinetic chain sequencing: `foot plant -> pelvis/hip rotation -> spine1/spine2 counter-twist -> clavicle/shoulder lead -> elbow extension -> wrist snap -> weapon follow-through & settle`.
  - Clear 3-phase timing on every move: **Anticipation** (coil/windup) -> **Snappy Apex** (high angular velocity arc) -> **Overshoot & Weighted Recovery** (heavy blade momentum).
- **Big-Move Spectacle & Flourish**:
  - `Combo_Finish_Heavy` (`HUGE` / `MEGA` / `ULTRA` 3/4/5-hit finishers): spinning two-handed / torque-loaded cleave or leaping overhead slam with camera punch, hitstop, sparks, and ground shockwave!
  - `Super_Strike`: multi-beat slow-motion heroic windup + dramatic camera orbit + explosive finishing strike!
  - `Magic_Cast_Rune`: arcane left-hand channel + torso recoil + elemental projection burst!
  - `Stab` (`STAB_OPPORTUNITY`): committed lunging two-step thrust + clean extraction!
  - `Draw_Unsheathe` / `Sheathe_Stow` / `Equip_*`: crisp blade flourish, shield forearm lock, helm visor check, armor shoulder roll.
  - Wrecker heavies, shield bashes, kicks, grabs, disarms (the Windlass drops and re-arms twice) and boss intros/deaths (the Keeper, the Bellman, the Cantor).

### Pillar B — Human-Playable Speed, Reaction Windows & Tactile Pacing
- **Human Reaction Benchmark (`220ms–280ms` visual-motor reaction floor)**:
  - No Wrecker attack may go from neutral to unreactable damage faster than a real human can read its telegraph (`>= 480ms` light / `>= 680ms` medium / `>= 900ms` heavy windups, with clear silhouette windup separation between Left, Right, Overhead, Underhand, Shield Bash, and Stepback!).
  - Parry window, Dodge commitment/invulnerability overlap, Shield block responsiveness, `SWORD_CLASH_QTE` tap rate (`<= 5.5 taps/sec` required to win comfortably), `STAB_OPPORTUNITY` reticle duration (`>= 1.35s`) & radius (`>= 48px`), and `MAGIC_RUNE_CANVAS` stroke tolerance must all pass a **Human-Constrained Bot Mode (`?bot=human&human_latency=250`)** that enforces a `250ms` perceptual delay + realistic swipe/tap cadence!

### Pillar C — Environment, Sky, Architecture & Individual Item Craft (maritime folk-gothic, bible section 7)
- **Sky & Atmosphere**: Crisp `2048+` equirectangular overcast coastal skies (Reach teal, low cloud, spray), horizon depth, sea fog, a shadow-casting directional key and cool rim separation. Warm tallow-yellow light is reserved for the Light and what it touches: if a frame is warm, something is wrong.
- **Buildings & Arenas (`NODE_00..NODE_18`)**: Every structure is recognisably a ship part put to a second use: hexagonal basalt columns and masts for verticals, hull ribs for curves, stern lights for windows, patched sailcloth, hemp rope, tarred timber, nothing symmetrical. Only the lantern room is precise, clean and geometric. Below the Stack: the tide lock, the counting vault, the windlass pit, the brine cistern and the Root.
- **Individual Props & 156 Gear Meshes**: Distinct silhouettes built from tools and salvage (hooks, gaffs, adzes, capstan bars, hatch covers, diving domes, figureheads), verdigris copper against tar and salt, readable roughness contrast, chests, potions, keys and salvage bags.

### Pillar D — 100% Modular Armor & Socket Integrity (Zero Overlay / Clipping Glitches)
- Every one of Renn's **9 modular headless armors (`hero_arm_01..09.glb`)** paired across all **41 helmets (`hlm_01..41.glb`)**, **54 weapons (`wpn_01..54.glb`)**, and **29 shields (`shd_01..29.glb`)** must:
  - Swap cleanly in-place with **zero double-armor or double-helmet rendering**,
  - Seat `HeadMount` flush into the dark-maille gorget collar (`0` floating neck gap, `0` chin/cheek penetration),
  - Grip `WeaponMountR` inside closed curled fingers behind the crossguard (`0` blade-in-forearm),
  - Strap `ShieldMountL` flush to the outer left forearm (`0` shoulder clipping),
  - Stow cleanly onto `ChestMount` in Exploration (`Draw_Unsheathe` / `Sheathe_Stow` smooth handoff),
  - Exhibit `0` limb/bicep/thigh twist-tearing across extreme combat poses.

### Pillar E — Crisp, Zero-Bug UI Across All 14 Screens
- Zero overlapping HUD pills/buttons, readable engraved-brass and chart-line framing (tide-gauge health, sounding-line super meter, lamp-wick magic meter), smooth transitions, accurate stat/mastery/XP bars, working turntable drag, working audio/options controls, and clean touch hitboxes at both `932x430` iPhone landscape and desktop viewports.

### Pillar F — Complete Playable Story & Every Baked Cutscene (`0.0s` to Credits)
- Every story beat, Skerrant line with subtitle, plain-tongue line, camera rail and 3D character performance baked and verified:
  1. `SCENE_01_FALSE_LIGHT` (the *Patient Wren* steers onto the false light) -> `SCENE_01B_BOARDING` and the tutorial duel on the Shingle (`NODE_00`),
  2. Secret Spring Tides (`-1`) if defeated in the prologue -> `RESTART CLIMB`,
  3. `"N TIDES UNDER — EBB X"` card and the count ("Two hundred and twelve. Start again.") at the Stack gate (`NODE_01`),
  4. All upper Stack and Throat forks, 3D chests, salvage, potions and keys,
  5. The Tide Door (`NODE_13`, opened with Dead Reckoning) -> three Throat vaults (the Tallywife, the Windlass, the Briner: intros and duels),
  6. The Lantern (`NODE_11`): the Keeper at work -> phase 1 duel -> at `<= 33% HP` the lens choice (**Ending: Tend**: lift the crown; **Ending: Break**: take up the blade -> phase 2 duel -> the lamp goes out -> the light through the floorboards -> credits -> Dead Reckoning in the store),
  7. The Root (`NODE_18`): Dead Reckoning in the lock -> the Bellman -> zero-heal duel with the Cantor -> the stalk is cut -> **Ending: The Root** (another light up the coast, dawn on the causeway) -> Next Moon or continue,
  8. Dry Dock survivor waves and 1v1 play-as-wrecker.

---

## 2. 24-Cycle Escalating Depth Schedule (30-Min Cron x 24 = 12 Hours)
- **Cycles 01–04 (Hours 0–2)**: Reference plates rendered from the bible concept prompts + Full V5.2 Live `22/22 PASS` Baseline + Deep Biomechanical Combat Animation Pass (hip/spine torque, weight shifts, `HY-Motion-1.0` / `Kimodo` motion synthesis experiments, heavy combo/Super/Magic/Stab spectacle & pizzazz).
- **Cycles 05–08 (Hours 2–4)**: Human Reaction & Speed Calibration (`250ms` human-latency playtest bot mode, Wrecker windup silhouette readability, hitstop/camera shake/slash arc feel, clash/stab/rune tuning).
- **Cycles 09–12 (Hours 4–6)**: Exhaustive `9 x 41` Modular Armor/Helmet/Weapon/Shield Matrix Audit & Mesh/PBR Craft Upgrade (inspecting all 9 armors, 41 helms, hero blades & shields, fixing any micro-seam or proportion weak spot).
- **Cycles 13–16 (Hours 6–8)**: Wreck-Built Environments, Skies, Lighting & Props (`NODE_00..NODE_18` architecture bevels, stone/floor/metal 4K-grade normal/ORM detail, sky panoramas, volumetric/rim lighting, interactive 3D chests/potions/pedestals).
- **Cycles 17–20 (Hours 8–10)**: Full Story, Baked Cutscene Choreography & Local Neural Skerrant Voice/Audio Pass (upgrading every cutscene camera & 3D character performance, synthesizing expressive Skerrant voice lines with cached local TTS models, verifying the Tend, Break and Root endings, Spring Tide, the Throat vaults, Dry Dock survivor and PvP).
- **Cycles 21–24 (Hours 10–12)**: Ultra-Fine Micro-Polish, Cross-Viewport (`932x430` iPhone + `1440x900` Mac) UI/UX Audit, Performance (`60–120fps` budget), & Final Back-to-Back Full Human Bot Marathon Sign-Off on `main`.
