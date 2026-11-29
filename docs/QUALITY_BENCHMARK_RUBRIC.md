# Infinity Blade — 12-Hour Overnight Swarm Quality Benchmark Rubric & Escalation Charter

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
     2. Side-by-side visual comparison (`read_file`) against Gold Reference Benchmark Plates (`docs/reference_standards/`) and 2010 *Infinity Blade* captures,
     3. Full, non-partial Stage `1 -> 22` live WebGL2 `HumanPlaytestBot` playthrough (`http://127.0.0.1:8090/?bot=human&fresh=1`) at realistic human reaction speeds (`Err: 0`, `0` console/page errors, `0` HTTP `>=400`).
4. **Crash-Free Rule**: Never invoke `/opt/homebrew/bin/blender` CLI (`SIGSEGV 139`). Use `FreeCAD 1.1.4` (`freecadcmd`), `Three.js 0.187.0`, Python `trimesh`/`scipy`/`numba`/`pygltflib`, local MLX / PyTorch MPS models (`TRELLIS.2-4B`, `DetailGen3D`, `Make-It-Animatable`, `HY-Motion-1.0`, `Kimodo-SOMA-SEED-v1.1`, `MoCapAnythingV2`, `FLUX.2-klein-4B`, `Kokoro-82M` / `Qwen3-TTS` / XTTS), and Antigravity's `image-generator` & `browser` subagents.

---

## 1. The 6 Quality Pillars & Gold-Standard Grading Criteria

### Pillar A — Biomechanical & Dark-Fantasy Combat Animation Physics + Big-Move Pizzazz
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
  - Titan Heavies, Shield Bashes, Kicks, Grabs, Disarms (`Giant` 1st & 2nd weapon drop!), and Boss Intros/Deaths (`Raidriar`, `Zero Mech`, `Archarin`).

### Pillar B — Human-Playable Speed, Reaction Windows & Tactile Pacing
- **Human Reaction Benchmark (`220ms–280ms` visual-motor reaction floor)**:
  - No Titan attack may go from neutral to unreactable damage faster than a real human can read its telegraph (`>= 480ms` light / `>= 680ms` medium / `>= 900ms` heavy windups, with clear silhouette windup separation between Left, Right, Overhead, Underhand, Shield Bash, and Stepback!).
  - Parry window, Dodge commitment/invulnerability overlap, Shield block responsiveness, `SWORD_CLASH_QTE` tap rate (`<= 5.5 taps/sec` required to win comfortably), `STAB_OPPORTUNITY` reticle duration (`>= 1.35s`) & radius (`>= 48px`), and `MAGIC_RUNE_CANVAS` stroke tolerance must all pass a **Human-Constrained Bot Mode (`?bot=human&human_latency=250`)** that enforces a `250ms` perceptual delay + realistic swipe/tap cadence!

### Pillar C — AAA Dark-Fantasy Environment, Sky, Architecture & Individual Item Craft
- **Sky & Atmosphere**: Crisp `2048+` equirectangular dark-fantasy storm/sunset/eclipse skies with horizon depth, subtle atmospheric fog, shadow-casting directional sun, rim separation, and warm/cool point-light contrast (zero washed-out bloom or flat grey stone).
- **Buildings & Arenas (`NODE_00..NODE_18`)**: Beveled Gothic arches, weathered ashlar mortar relief, carved columns, cracked flagstones with specular puddle/wear variation, banners, chains, dungeon obelisk & glowing soul cages, Throne Room solar/astral dais, and Sci-Fi Rebirth Chamber vault.
- **Individual Props & 156 Gear Meshes**: Distinct silhouettes, metallic/roughness contrast between polished blade edges, fuller grooves, engraved crossguards, leather-wrapped grips,宝石/emissive runes, chests, potions, keys, and gold bags.

### Pillar D — 100% Modular Armor & Socket Integrity (Zero Overlay / Clipping Glitches)
- Every one of Siris's **9 modular headless armors (`siris_arm_01..09.glb`)** paired across all **41 helmets (`hlm_01..41.glb`)**, **54 weapons (`wpn_01..54.glb`)**, and **29 shields (`shd_01..29.glb`)** must:
  - Swap cleanly in-place with **zero double-armor or double-helmet rendering**,
  - Seat `HeadMount` flush into the dark-maille gorget collar (`0` floating neck gap, `0` chin/cheek penetration),
  - Grip `WeaponMountR` inside closed curled fingers behind the crossguard (`0` blade-in-forearm),
  - Strap `ShieldMountL` flush to the outer left forearm (`0` shoulder clipping),
  - Stow cleanly onto `ChestMount` in Exploration (`Draw_Unsheathe` / `Sheathe_Stow` smooth handoff),
  - Exhibit `0` limb/bicep/thigh twist-tearing across extreme combat poses.

### Pillar E — Crisp, Zero-Bug UI Across All 14 Screens
- Zero overlapping HUD pills/buttons, readable dark-gold/cyan IB1 AAA framing, smooth transitions, accurate stat/mastery/XP bars, working turntable drag, working audio/options controls, and clean touch hitboxes at both `932x430` iPhone landscape and desktop viewports.

### Pillar F — Complete Playable Story & Every Baked Cutscene (`0.0s` to Credits)
- Every single story beat, Pangean dialogue subtitle + synthesized dark-fantasy voice line, camera rail, and 3D character acting animation baked and verified:
  1. `SCENE_01` Prologue Approach & Tutorial Dark Knight -> `SCENE_02` Raidriar Execution (`NODE_00`),
  2. Secret Negative Bloodline (`-1`) if defeated in Prologue -> `RESTART CASTLE`,
  3. `"20 YEARS LATER — BLOODLINE X"` generational transition & Siris's vow at Citadel Gate (`NODE_01`),
  4. All Upper Castle & Dungeon forks, 3D chests/gold/potions/keys,
  5. Dungeon Infinity Blade Obelisk (`NODE_13`) -> 3 Deathless Soul Cells (`Kuero`, `Gortoel`, `Ealoseum` intros & duels),
  6. Throne Room (`NODE_11`): Raidriar taunt -> Phase 1 duel -> `<= 33% HP` Disarm Cutscene -> Diegetic 3D Choice (**Ending A**: Tap Raidriar `"Join Me"` vs **Ending B**: Tap Fallen Sword -> Phase 2 duel -> Raidriar execution -> `BEACONS` planetary hologram -> Credits -> Store Infinity Blade unlock),
  7. Rebirth Chamber (`NODE_18`): Infinity Blade pedestal unlock -> `Zero Mech` reveal & duel -> Zero-Heal `Archarin` reveal & duel -> Ancestor lineage twist -> **Ending C** `EARTH_MOON` shattered moon hologram -> New Game+ vs Continue Cycle,
  8. `v1.2` Survivor Arena waves & `v1.3` 1v1 Play-as-Titan Arena PvP.

---

## 2. 24-Cycle Escalating Depth Schedule (30-Min Cron x 24 = 12 Hours)
- **Cycles 01–04 (Hours 0–2)**: Gold Reference Benchmark Plates + Full V5.2 Live `22/22 PASS` Baseline + Deep Biomechanical Combat Animation Overhaul (hip/spine torque, weight shifts, `HY-Motion-1.0` / `Kimodo` motion synthesis experiments, heavy combo/Super/Magic/Stab spectacle & pizzazz).
- **Cycles 05–08 (Hours 2–4)**: Human Reaction & Speed Calibration (`250ms` human-latency playtest bot mode, Titan windup silhouette readability, hitstop/camera shake/slash arc feel, clash/stab/rune tuning).
- **Cycles 09–12 (Hours 4–6)**: Exhaustive `9 x 41` Modular Armor/Helmet/Weapon/Shield Matrix Audit & Mesh/PBR Craft Upgrade (inspecting all 9 armors, 41 helms, hero blades & shields, fixing any micro-seam or proportion weak spot).
- **Cycles 13–16 (Hours 6–8)**: AAA Dark-Fantasy Environments, Skies, Lighting & Props (`NODE_00..NODE_18` architecture bevels, stone/floor/metal 4K-grade normal/ORM detail, sky panoramas, volumetric/rim lighting, interactive 3D chests/potions/pedestals).
- **Cycles 17–20 (Hours 8–10)**: Full Story, Baked Cutscene Choreography & Local Neural Pangean Voice/Audio Pass (upgrading every cutscene camera & 3D character performance, synthesizing expressive Pangean voice lines with cached local TTS models, verifying Endings A, B, C, Negative Bloodline, Dungeon Soul Cells, Survivor & PvP).
- **Cycles 21–24 (Hours 10–12)**: Ultra-Fine Micro-Polish, Cross-Viewport (`932x430` iPhone + `1440x900` Mac) UI/UX Audit, Performance (`60–120fps` budget), & Final Back-to-Back Full Human Bot Marathon Sign-Off on `main`.
