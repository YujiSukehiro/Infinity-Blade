# 00 — Master Game Design Bible & Phase 2 Engineering Checklist (`Infinity Blade`, 2010, v1.0–v1.4)

> **Canonical Authority & Phase 2 Master Blueprint:** This Master Game Design Bible synthesizes and cross-verifies all six Phase 1 specialist specifications and 18 visual reference artifacts for our complete, $0-cost, 1:1 faithful recreation of ChAIR Entertainment & Epic Games' landmark 2010 iOS title ***Infinity Blade*** (`SwordGame`, Unreal Engine 3 Mobile), encompassing **v1.0 Launch** (Dec 9, 2010), **v1.1 Content Pack #1**, **v1.2 *The Deathless Kings***, **v1.3 *Infinity Blade: Arena***, and **v1.4 *Content Pack #4* (*Awakening* Tie-In)**.

---

## 1. Master Index of Verified Phase 1 Specifications & Visual References

Every constant, formula, item stat, castle fork, enemy telegraph, shader equation, UI coordinate, audio cue, and build command across the six specialist specifications has been cross-checked for 100% internal consistency and strict *Infinity Blade I* purity:

| Doc ID | Specification File | Domain Coverage | Verified Scope & Key Metrics |
| :---: | :--- | :--- | :--- |
| **`01`** | [01_combat_and_controls.md](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/01_combat_and_controls.md) | **Combat Engine, Gestures & Arena Controls** | 60 Hz duel FSM, 8-sector swipe math (`D_min=42pt`, `D_early=64pt`, `V_min=320pt/s`), prefix-free `HUGE` (`2.0x`) / `MEGA` (`2.5x`) / `ULTRA` (`3.0x`) combos, `Scratch!` (`0.20x`), Left/Right Dodge matrix, flat Shield drain & bleed, `\|dot\| >= cos(45°)` Parry, `TAP!` Sword Clash, Super Move, Slow-Mo Rune Canvas, `Finishing Bonus!`, 5 Victory XP modifiers, `1/N` Mastery XP split, v1.3 Survivor & 1v1 Titan PvP HUD. |
| **`02`** | [02_items_equipment_and_magic.md](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/02_items_equipment_and_magic.md) | **Complete Item Database, Stats, Economy & Magic** | **146 canonical items** (`54` Weapons, `29` Shields, `31` Helmets + `10` Holiday calendar skins = `40` helm models, `9` Armors, `23` Magic Rings), **8 castable Spells (`Tier 1–6`)**, `+60 HP/pt` Health scaling, `2,068,791 XP` total mastery pool (`Lv 59`/`83` OG soft cap, uncapped `NewGame+`), Instant Gold Mastery, `25%` -> `50%` Mastered Store sellback, `100,000 * 2^R` stat respec, Enchantments & Potions. |
| **`03`** | [03_world_story_and_progression.md](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/03_world_story_and_progression.md) | **World Graph, Castle Nodes, Story & Progression** | **19 Dark Citadel Nodes (`NODE_00`–`NODE_18`)**, 4 Blue-Arrow Forks (`Fork A–D`), Elevator loop, **10 free-opening/guarded Chests**, **31 RNG Gold/Potion anchors**, `NODE_14A` Infinity Blade Obelisk (`514,900g` Store sword key), Soul Cells (`Kuero`, `Gortoel`, `Ealoseum`), Rebirth Bay (`Zero Mech` -> `Archarin`), Endings A/B/C, Negative Bloodlines (`-1` to `-10`), 15 Achievements, Pangean lexicon & verbatim Scenes 1–8 script. |
| **`04`** | [04_enemies_and_bosses.md](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/04_enemies_and_bosses.md) | **Enemies, Skeletal Rigs, Bosses & AI Movesets** | **5 Master Rigs** (`RIG_A_KNIGHT` to `RIG_E_MECH`, 22-bone `.glb` hierarchy within 24-bone GPU limit), **all 28 canonical IB1 Titans & Bosses**, procedural Pangean Titan naming, **16 frame-timed Attack Chains** (`A1–A3`, `B1–B3`, `C1–C2`, `D1–D3` w/ 1st & 2nd Giant Weapon Disarm, `E1–E2`, `GK-1..GK-3`), Raidriar `33% HP` choice & `Lv 100+` Magic/Elemental immunity, Zero-Heal Archarin mirror-stat duel. |
| **`05`** | [05_visuals_ui_audio_and_references.md](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/05_visuals_ui_audio_and_references.md) | **Visuals, UI Wireframes, Shaders, Camera & Audio** | **18 verified reference & blueprint images**, `480x320 pt` / `960x640 px` / `19.5:9` safe-area coordinates for **all 9 UI screens**, 4 Citadel lighting palettes, WebGL2 `#version 300 es` GGX + Cubemap + UE3 Fresnel Rim-Light GLSL, **12 spring-damped Camera States**, **Josh Aker OST Tracks 01–11**, and **32 modal/foley SFX + Pangean VO recipes**. |
| **`06`** | [06_tech_stack_and_asset_pipeline.md](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/06_tech_stack_and_asset_pipeline.md) | **Hardware Audit, $0 Phone Engine & Asset Pipeline** | Verified on Connor's Apple M5 Pro (`18` cores, `64 GB` RAM, macOS `27.0.1`, no `Xcode.app`): zero-dependency **ES2024 WebGL2 PBR + 24-Bone GPU Skinning + `.glb` Engine** packaged as an **iOS Standalone Fullscreen PWA** (`192.168.4.20` / `cloudflared` HTTPS + offline `sw.js`) + crash-free Python `uv` offline `.glb`/PBR/audio builders & `0.080s` CPU GGX turnaround critique loop. |

### Visual Reference Artifacts Verified via Multimodal Inspection (`18 Total`)
- **Workspace Blueprints & Reference Sheet (`docs/research/images/`):**
  - [spec_01_combat_hud_layout.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/images/spec_01_combat_hud_layout.png) — Active Combat HUD (`#1B6BFF` Player HP, `#D92B20` Enemy HP, Super/Magic radials, Dodge/Shield/Stab/Clash)
  - [spec_02_exploration_and_preview_hud.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/images/spec_02_exploration_and_preview_hud.png) — Exploration Spline Pan, Blue Path Circles, Free Chests, `!` Titan Inspect & Pangean Subtitle Bar
  - [spec_03_character_inventory_mastery_ui.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/images/spec_03_character_inventory_mastery_ui.png) — Character Turntable, `+60 HP/pt` Stats, 5-Tab Store/Mastery & `514,900 G` Infinity Blade
  - [spec_04_magic_rune_gestures.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/images/spec_04_magic_rune_gestures.png) — `0.12x` Slow-Mo Magic Rune Canvas & 8-Spell Gesture Templates
  - [spec_05_infinity_blade_and_god_king_ortho.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/images/spec_05_infinity_blade_and_god_king_ortho.png) — The Infinity Blade (Keyhole Ring, 3+3 Fuller Holes, Blue Arc) & Eyeless 3-Spire Helio Set
  - [spec_06_citadel_palette_and_ue3_shaders.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/images/spec_06_citadel_palette_and_ue3_shaders.png) — 4 Dark Citadel Zone Color Palettes & UE3 Specular/Cubemap/Fresnel Shader Spheres
  - [spec_07_bloodline_victory_and_modals.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/images/spec_07_bloodline_victory_and_modals.png) — Victory `1/N` XP Split, Defeat/Bloodline Card, Diegetic Throne Choice & Arena PvP Titan HUD
  - [ref_10_magic_rings_and_rune_glyphs.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/images/ref_10_magic_rings_and_rune_glyphs.png) — Official IB1 3D Ring Sprites & Cyan HUD Rune Icons (`Ice ┐`, `Fire O`, `Shock /_/`, `Heal |_|`)
- **Live Archival Captures (`en.wikipedia.org` & `infinityblade.fandom.com`, linked in `05` Sec 1.1):**
  - `step_4_shot_1.png` (2010 App Store Icon), `step_6_shot_1.png` (2010 Giant Duel HUD), `step_17.png` (Temple of Lantimor Title Shot), `step_25.png` (8-Up Launch Gallery: Chest, Bridge, Store UI, Violet Shock Rune), `step_27.png` (Full-Res `BLOCK BREAK!` HUD), `step_42.png` (`The Infinity Blade` `514,900g` / `+200 Atk` / `128,725g` `25%` unmastered sell), `step_44.png` (`MASTERED` `257,450g` `50%` sell & Throne cutscene), `step_50.png` (`Raidriar` Eyeless 3-Spire Helio Portrait & IB1 Loadout), `step_54.png` (`Temple of Lantimor` Cliff Vista), `step_74.png` (`Rings_in_Infinity_Blade_I`).

---

## 2. Non-Negotiable Guardrails for Phase 2 Agents

> [!CAUTION]
> **PART A — ZERO-CRASH UNATTENDED SANDBOX EXECUTION RULES (FROM `06` SEC 2):**
> 1. **BANNED — `blender` CLI & GUI:** Never invoke `blender` or `blender --background` (segfaults in `MTLBackend` on macOS 27 sandbox and pops up a macOS CrashReporter dialog on Connor's screen).
> 2. **BANNED — Worker GPU Helpers & `BypassSandbox: true`:** Never launch `Google Chrome` / `chrome-headless-shell` / `mlx` / `ollama` from worker `run_command` calls, and never set `BypassSandbox: true` (unattended `/goal` approval prompts time out after 60s). Live WebGL2 browser capture is run solely by `@coordinator`'s dedicated `browser` subagent.
> 3. **Preview Path Rule (`build/previews/`):** Always write rendered `.glb` turnaround sheets and UI previews into `<workspace>/build/previews/` (gitignored), **never `/tmp/`**, so `read_file` multimodal vision succeeds in `< 1s` with zero permission prompts.
> 4. **Offline Dependencies Only:** Never run `npm install`, online `pip install`, or `/usr/bin/say`. Bootstrap `<workspace>/.venv` offline via `uv pip install --offline --cache-dir ~/.cache/uv` (`0.187s`), write zero-dependency ES2024 modules for the WebGL2 game, and synthesize audio/Pangean VO in Python + `/opt/homebrew/bin/ffmpeg` (`.m4a`).

> [!IMPORTANT]
> **PART B — STRICT *INFINITY BLADE I* (2010) CANONICAL FIDELITY RULES (ZERO SEQUEL BLEED):**
> 1. **Player Stance:** **One-Handed Sword + Left-Arm Shield ONLY** across all 54 weapons (no IB2 Dual crouch-dodge or Heavy 2H directional weapon-block stances for the player; enemies use all 5 rigs).
> 2. **Zero Gems, Zero Chest Keys, Zero In-Combat Potions, Zero Dodge Stamina:** Every standard chest opens **free on tap**; the **only** physical lock in IB1 is the `NODE_14A` **Dungeon Obelisk**, unlocked by owning **The Infinity Blade** (`514,900 Gold` in Store, `+200 Attack`, `15,000 XP` — **not** dropped for free on Raidriar's death). Potions are used strictly **between fights** in the Character menu. Dodging has **zero stamina/exhaustion**.
> 3. **Exact IB1 Stat, Parry & XP Rules:** `Health` grants **`+60 MaxHP` per point** (Lv 1 starter = `600 HP`, `14 Attack`, `19 Shield`, `10 Magic`, 4 slots occupied, no starter Ring). IB1 has a **single `Parry!` grade** (`|dot| >= cos(45°)`), **no** Perfect Block (unresisted elemental damage always bleeds `100%` through shields), **5 Post-Battle Victory XP Modifiers** (no IB2 mid-fight quest popups), and an even **`1/N` (`20%`) equipped-slot Mastery XP split** where already-Mastered slots discard their `20%` share in **crimson red**.
> 4. **Canonical Soundtrack:** Synthesize/score exclusively **Josh Aker IB1 OST Tracks 01–11** (never IB2 Tracks 12–25).

---

## 3. Unified Phase 2 Engine & Asset Architecture

```mermaid
flowchart TB
    subgraph BuildTime["1. Offline Crash-Free Asset & Audio Pipeline (.venv Python 3.11 + ~/.cache/uv)"]
        T1["tools/texture_builders/<br/>9 Cached 2K AmbientCG Scans +<br/>Procedural Damascene/Filigree/UI PBR (.webp)"]
        T2["tools/mesh_builders/ + rig_and_animate.py<br/>54 Weapons, 29 Shields, 40 Helms, 9 Armors,<br/>28 Titans (5 Rigs, 22 Bones), 19 Citadel Arenas (.glb)"]
        T3["tools/render_glb_preview.py<br/>Numba 18-Core CPU GGX Turnaround (0.080s)<br/>-> build/previews/*.png -> read_file Critique (>=2 Passes)"]
        T4["tools/audio_builders/ + ffmpeg<br/>32 Modal/Foley Combat SFX + 11 Music Stems +<br/>Klatt 4-Formant Pangean Voiceover (.m4a)"]
        T1 --> T2 --> T3
    end

    subgraph Runtime["2. Zero-Dependency ES2024 WebGL2 Game Engine (public/)"]
        E1["js/engine/<br/>WebGL2 #version 300 es GGX + Cubemap + UE3 Fresnel Rim,<br/>24-Bone GPU Skinning, 2048 PCF Shadows, Bloom, Ribbon Trails"]
        E2["js/combat/<br/>60Hz Duel FSM, 8-Sector Early-Fire Swipes, Combos,<br/>Dodge/Shield/Parry, Clash QTE, Super, $P Magic Runes"]
        E3["js/game/<br/>146-Item DB, 1/N Mastery & NG+ Math, 19-Node Castle DAG,<br/>Bloodlines (-10..N), 28-Titan AI, Scenes 1–8 Cutscenes"]
        E4["js/ui/ + js/audio/<br/>9 Retina Safe-Area Screens + WebAudio Polyphonic Mixer"]
        E1 <--> E2 <--> E3 <--> E4
    end

    subgraph Deploy["3. $0 Mac & iPhone Delivery"]
        D1["Mac Browser: http://localhost:8080<br/>(+ @coordinator browser WebGL2 QA)"]
        D2["Connor's iPhone Safari -> Add to Home Screen<br/>LAN https://192.168.4.20:8443 or cloudflared HTTPS<br/>(Fullscreen Landscape PWA + Offline sw.js, Never Expires)"]
        D3["ios/InfinityBladeWrapper/<br/>Optional Ready-to-Build SwiftUI WKWebView Shell"]
    end

    T3 -->|"Approved .glb + .webp"| E1
    T4 -->|"128kbps AAC .m4a"| E4
    Runtime --> D1 & D2 & D3
```

### Recommended Phase 2 Module Sharding (Zero File Collisions)
1. **Asset Tooling Foundation (`scripts/bootstrap_env.sh`, `tools/render_glb_preview.py`, `tools/texture_builders/`)**: Offline `.venv`, Numba GGX `.glb` preview renderer, AmbientCG 2K stone/wood/grass ORM+Normal packer, procedural metal/filigree texture generator.
2. **3D Equipment & Props (`tools/mesh_builders/build_weapons.py`, `build_shields.py`, `build_helms_rings.py`)**: Parametric `.glb` models + studio shop-icon renders for all 54 Weapons (hero focus: *The Infinity Blade* & *Claymourn*), 29 Shields, 40 Helmet meshes (`31` + `9` extra Holiday variants), 23 Ring icons, Chests, Gold Bags, Potions, and Obelisk.
3. **3D Characters, Rigs & Animations (`tools/mesh_builders/build_characters.py`, `tools/rig_and_animate.py`)**: Rigid-plate + smooth-joint 22-bone `.glb` characters & animations for Siris (9 Armor Sets) + all 5 Enemy Rig Classes (`RIG_A`..`RIG_E` covering all 28 Titans & Bosses).
4. **3D Citadel Environments (`tools/mesh_builders/build_arenas.py`)**: Modular Gothic/Deathless/Sci-Fi `.glb` arena stages & skyboxes across all 19 Castle Nodes (`Zone A` Exterior, `Zone B` Great Hall/Atrium, `Zone C` Throne Room + Beacons Hologram, `Zone D` Dungeon Soul Cells & Sci-Fi Rebirth Bay + Earth/Shattered Moon Hologram) + Arena Coliseum.
5. **Procedural Audio & Pangean VO (`tools/audio_builders/`)**: 32 Combat/Magic/UI SFX `.m4a` files, 11 Josh Aker-inspired IB1 music stems `.m4a`, and Klatt formant Pangean spoken dialogue `.m4a` clips for Scenes 1–8 & Titan taunts.
6. **Core WebGL2 Engine (`public/js/engine/`)**: `math.js`, `gltf_loader.js`, `renderer_pbr.js`, `post_fx.js`, `vfx_trails.js`, `camera_rails.js`.
7. **Combat & Enemy AI Engine (`public/js/combat/`)**: `gestures.js`, `combo_tracker.js`, `combat_fsm.js`, `enemy_ai.js` (all 16 chains + Raidriar/Deathless/Archarin boss scripts + Arena PvP Titan controller), `magic_runes.js`.
8. **World, Items, Progression & UI (`public/js/game/`, `public/js/ui/`, `public/index.html`, `public/css/style.css`, `public/sw.js`)**: 146-item DB, `1/N` Mastery/Level/Store economy, 19-node Castle DAG, Save Slots (`localStorage`/`IndexedDB`), Scenes 1–8 real-time cutscenes, all 9 HUD/Menu screens, PWA manifest/Service Worker, and launch scripts.

---

## 4. Actionable Phase 2 Feature & Content Checklists

### 4.1 Combat Engine, Controls & Special States Checklist (`Spec 01`)

- [ ] **60 Hz Deterministic Duel Loop (`combat_fsm.js`):** Implement `PreCombatInspect -> EngageIntro -> NeutralStandoff <-> TitanWindup / TitanActiveSwing / BreakStunWindow / SwordClashQTE / StabOpportunity / SuperSequence / MagicRuneCanvas -> FinishingBonusPhase -> VictorySummary / PlayerDefeat`.
- [ ] **Touch Input & Mid-Stroke 8-Way Slash Recognizer (`gestures.js`):**
  - [ ] Early-fire slash trigger while finger is still down once `D >= 64 pt` (`D_min = 42 pt` on lift) and `V >= 320 pt/s` (`T_max = 280 ms` origin reset; refractory lock `1` slash per touch ID).
  - [ ] Quantize `atan2(dy, dx)` into 8 `45°` sectors (`DIR_R=0`, `DIR_UR=1`, `DIR_U=2`, `DIR_UL=3`, `DIR_L=4`, `DIR_DL=5`, `DIR_D=6`, `DIR_DR=7`).
  - [ ] `1-Slot` late-cancel input buffer (`[0.18s, 0.38s]` of `0.38s` slash; defensive `Dodge`/`Block` cancel priority `4` frames earlier at `0.20s`).
  - [ ] Blue Weak-Point `Stab!` circle hit-testing (`44 pt` tap radius on projected 3D bone sockets `head`, `chest`, `left_shoulder`, `right_rib`, `stomach`, `left_knee`; `0.60s–0.90s` lifetime; `2.0x` raw physical damage, `0x` elemental, resets `BreakStunTimer` to `2.40s`; supports 1–3 chained stabs).
- [ ] **Prefix-Free Combo State Machine (`combo_tracker.js`):**
  - [ ] `0.55s` inter-hit timeout; neutral slashes against guarded Titan deal `0` damage and trigger immediate Titan counter-chain.
  - [ ] **`HUGE HIT!` (3-Hit, `A -> -A -> A` across all 8 cardinal/diagonal patterns `HUGE_01..08`):** Hits `1.0x, 1.0x, 2.0x` (`4.0x` total phys + `3x` weapon elem).
  - [ ] **`MEGA HIT!` (4-Hit, `A -> A -> -A -> -A` across all 8 patterns `MEGA_01..08`):** Hits `1.0x, 1.0x, 1.0x, 2.5x` (`5.5x` total phys + `4x` weapon elem).
  - [ ] **`ULTRA HIT!` (5-Hit, 4-distinct-direction cross-axis + non-repeat 5th `ULTRA_01..14`):** Hits `1.0x, 1.0x, 1.0x, 1.0x, 3.0x` (`7.0x` total phys + `5x` weapon elem).
  - [ ] **`Scratch!` Window:** Slashing in first `45%` of slow windups (`>= 0.65s`) deals `0.20x` phys (`min 1`) + `1.00x` weapon elem without interrupting Titan's swing.
- [ ] **Defensive Triad (`Dodge`, `Shield Block`, `Parry`):**
  - [ ] **Dodge (`Left <` / `Right >`):** Instant `TouchDown` activation (`33 ms` startup, `0.42s` tap evade, `0.85s` hold-to-extend evade, `0.13s–0.15s` recovery, **zero stamina**). Enforce exact directional dodge rule: dodge **toward** high swing origin (`L->R`/`UL->DR` = Left Dodge; `R->L`/`UR->DL` = Right Dodge), **away** from low rising scoops (`DL->UR` = Right; `DR->UL` = Left), **either** side on centered overheads/thrusts/bashes/stomps, and **neither** on tracking gut-punches (`Chain D3`).
  - [ ] **Shield Block (Bottom-Center Hold):** `MaxShieldHP = PlayerShieldStat + EquippedShieldBonus`; drains flat integer `ShieldDrain` (`1` light, `2` medium, `3` heavy, scaled by `floor(BL/4)`). Negates `100%` physical damage; **unresisted enemy elemental damage bleeds `100%` into `PlayerHP`** (`0%` bleed if Shield resists that element). At `ShieldHP <= 0`, triggers **`Shield Broken!`** (`0.35s` stagger + `50%` overflow phys damage + cracked red `0` icon until battle ends or `Shield` spell repairs it). Refills `100%` free between battles. Bypassed by `GUARD_CRUSH_UNBLOCKABLE` bashes/stomps/grabs.
  - [ ] **Parry (`[t_impact - 0.24s, t_impact + 0.03s]`, `0.20s` on fast bosses):** Single IB1 grade (`Parry!`, `0` damage, `+10%` Super). Vector plane check `abs(dot(U_player, U_enemy)) >= cos(45°) = 0.7071` (plus optional `strictOpposingParryOnly` debug flag). Multi-parry chains spark & continue until final strike `K` or interruptible opener triggers **`Parry Break!!`** (`2.35s–2.95s`). All body kicks/punches/bashes/stomps/grabs are `parryable = false`.
- [ ] **Special States & Post-KO Flow:**
  - [ ] **Blade Clash QTE (`TAP!`):** `25%` roll on parrying `WEAPON_HEAVY` (`18s` cooldown); `M = 0.50`, `PushDecayRate = clamp(0.32 + 0.004*Lv, 0.32, 0.68)/s`, `+0.085` per multi-touch tap (`<=14/s`), `3.50s` cap -> Win (`+25%` Super + 1–3 Stabs or `2.65s` stun) vs Loss (`1.25x` heavy hit).
  - [ ] **Super Move:** Persists across battles in a Bloodline; charges `+4%` hit (`+8/+10/+12%` finishers), `+10%` Parry, `+8%` Stab, `+4%` Dodge, `+2.5%` Block/Scratch, `+25%` Clash (`100%` in Arena PvP), `+35% * (Dmg/MaxHP)`. Activation interrupts Titan (`0.45s` shockwave -> `1.80s` `0.40x` slow-mo free slashes -> `2.50s` Dizzy Stars for a guaranteed follow-up `Ultra Hit!`, supporting frame-tight Super Carryover).
  - [ ] **Slow-Mo Magic Casting (`magic_runes.js`):** `0.12x` world time (`2.00s` draw timer, `0.32s` multi-stroke lift grace); `$1`/`$P` recognizer matching **only spells on equipped Ring**; non-punitive fizzle (`100%` charge kept on mismatch/timeout); valid cast interrupts Titan and starts `T_cooldown = max(1.5s, BaseCD * (1 - TotalMagic/185))`.
  - [ ] **Post-KO `FINISHING BONUS!` (`1.75s` at `0.35x` speed):** Halved swipe cooldown (`0.16s`) allowing `8–12` frantic overkill slashes (`+2%` XP up to `+20%` + bonus Gold).
  - [ ] **Update 1.3 Arena Modes:** Single-player **Survivor** (HP persists between waves, Armor purchase full-heals, Shield resets `100%`) & **1v1 Knight-vs-Titan Multiplayer** (Best-of-7 / First-to-4, 15s Comeback Gold shop, AI Knight option so Connor can play **AS** any of the 6 Titan tiers offline using 8-way swipes, Left Speed/Power Slider, Chain Pips, `4.0s` Idle Dizzy bar, and tap-to-charge Fury Skulls!).

---

### 4.2 Complete 146-Item Database, 8 Spells & Progression Math Checklist (`Spec 02`)

- [ ] **54 Weapons (`#01`–`#54`, all 1H Sword-and-Shield stance):**
  - *v1.0–v1.4 Standard & Elemental Swords/Axes/Maces (`48`):* `01 Steel Sword` (`320g, +4`), `02 Talon`, `03 Bronze Axe`, `04 Dawn Blade`, `05 Wormwood`, `06 Gemini`, `07 Sword of Storms`, `08 Slither`, `09 Oathborn`, `10 Claymourn` (franchise logo sword), `11 Saw Tooth`, `12 FireBrand`, `13 Retribution`, `14 Kludd`, `15 Marrow`, `16 Riptide`, `17 Incubus`, `18 Fang`, `19 Thorneblade`, `20 Lady Finger` (rainbow/heart VFX), `21 Bolt`, `22 Iron Claw`, `23 Ruin` (`+1 Atk, XPGain+++`), `24 Unfaithful`, `25 Glimmer`, `26 Ellorium`, `27 Nexus`, `28 Kraken` (spinning dynamo), `29 Ember`, `30 Balloon of War` (balloon squeak SFX + rainbow/heart VFX), `31 Brunt`, `32 Aeternum`, `33 Frostbite`, `34 Nerrix`, `35 Touch of Death` (giant pointing finger + slap SFX), `36 Forge`, `37 Khill`, `38 Echo`, `39 Jawbreaker`, `40 Bobi` (only `Light` sword in IB1), `41 Shiver`, `42 Ricochet`, `45 Silver`, `46 Poison Scythe`, `47 Enslaver`, `48 Randor`, `49 Gnarl`, `50 Grayson`.
  - *Endgame / Boss / NG+ / Secret Unlocks (`6`):* `43 The Infinity Blade` (`514,900g` Store unlock after Raidriar, `+200 Atk`, `15,000 XP`, keyhole ring + 3+3 fuller holes + unique **blue slash arc**), `44 Dragoor Blade` (Ealoseum free drop, `+160 Atk, Fire +100`), `51 Obsidian` (NG+), `52 Shard` (NG++), `53 X-SC2` (NG+, `+195 Atk, Drain +250`), `54 Dark X-SC2` (BL `-10` unlock, `2,495,000g, +199 Atk, Dark +301`).
- [ ] **29 Shields (`#01`–`#29`, `100%` block bleed immunity + `50%` passive reduction on listed elements):**
  - `01 Wooden Shield` (`60g, +9`), `02 Iron Guard`, `03 Grummun`, `04 Aegis`, `05 Osseous`, `06 Odin Guard`, `07 Dorn`, `08 Prime`, `09 Supreme Shield`, `10 Silverlight`, `11 Ruby Shield`, `12 Sunstorm`, `13 Hailstone`, `14 The Wall` (`+50`), `15 Norsal`, `16 Elith`, `17 The Maiden`, `18 The Patriot`, `19 Gnash`, `20 Cloven`, `21 Maximus`, `22 Terrapin`, `23 Phoenix Guard`, `24 Hexan`, `25 Dragoor Bone` (Gortoel free drop, `+65, Fire/Shock/Drain`), `26 Foundry` (`+70 Shd, +20 Atk`), `27 Vulcanis` (`+72, Shock/Light/Dark`), `28 Tempest` (NG+, `+80, Shock/Light/Drain`), `29 Dark Tempest` (BL `-10`, `+25 Shd, +25 Atk`).
- [ ] **31 Helmets + 10 Seasonal `Holiday Helm` Skins = 40 Helmet Models:**
  - `01 Steel Helm` (`210g, HP +2, LifeDrop+`), `02 Gold Fury`, `03 Plated Crown`, `04 Raulum`, `05 Titanium Horn`, `06 Blue Steel`, `07 Phoenix Helm`, `08 Mighty Helm`, `09 Holiday Helm` (date-driven `09-A Frosted`, `09-B LoveBaby`, `09-C Kaun`, `09-D EggHead`, `09-E Sprung`, `09-F Sunspike`, `09-G Leatherhead`, `09-H Hallow`, `09-I Gobble`, `09-J Clauz`), `10 Midas Helm`, `11 Dark Helm`, `12 Gladius`, `13 Legion`, `14 Iron Skull`, `15 Odin's Wisdom`, `16 Mana Crown`, `17 The Snake`, `18 Adamantine`, `19 Trajan`, `20 Kaldan`, `21 Libertine`, `22 Oroku`, `23 Helio Helm` (eyeless 3-spire God King crown), `24 Shadow`, `25 Devil's Crown`, `26 Royal Helm`, `27 Vim`, `28 Colossal Helm`, `29 Conqueror`, `30 Fusion Helmet` (NG+, `ItemDrop++++`), `31 Dark Fusion` (BL `-10`, `Atk +25`).
- [ ] **9 Full-Body Armor Sets (`#01`–`#09`, `+60 MaxHP` per `+1 Health`, full-heal on purchase/equip):**
  - `01 Leather Armor` (`1,900g, HP +6 = +360 HP`), `02 Bronze Armor` (`+10`), `03 Iron Armor` (`+15, XPGain+`), `04 Plate Armor` (`+21`), `05 Adamant Armor` (`+28`), `06 Helio Armor` (`+34`), `07 Night Armor` (`+52`), `08 Omega Armor XOS-7` (NG+, `+60 = +3,600 HP, XPGain+++`), `09 Dark Omega XOS-7` (BL `-10`, `+50 HP, +50 Atk, XPGain+++`).
- [ ] **23 Magic Rings (`#01`–`#23`) & All 8 Castable Spells (`Tier 1–6`):**
  - *Rings:* `01 Shattered Circle` (`490g, Ice 1`), `02 Ring of Flames`, `03 Lightning Round`, `04 Rusty Ring`, `05 Ring of Elements`, `06 Shield Halo`, `07 Venom Ring`, `08 Frozen Band`, `09 Gridiron`, `10 The Conduit`, `11 Zeus Loop`, `12 Circle of Life`, `13 Ring of Ice and Fire` (`+30 Magic`), `14 Jade Band`, `15 Cryo Loop`, `16 Soulless Circle`, `17 Dragoor Scale` (Kuero free drop, `+16 Magic, Heal 4, Fire 4`), `18 Kward`, `19 Fire Circle` (`+40 Magic, Fire 6, Poison 6, Heal 4`), `20 Illuminatus`, `21 The Cog` (NG+, `Light 5`), `22 Thorne` (NG+, `Heal 5, Shock 6, Dark 6` with disambiguated `|_|` recognizer), `23 Dark Halo` (BL `-10`, spell-less `+50 Atk, +5 Shd`).
  - *8 Spells:* `Fire` (`O`), `Ice` (`┐` hook + `|` vertical), `Shock` (`/_/`), `Poison` (`X` / hourglass), `Light` (`/\`), `Dark` (`\/`), `Heal` (`|_|`), `Shield` (`| |` + `∩` arch). Opposing `2.0x` pairs: `Fire <-> Ice`, `Shock <-> Poison`, `Light <-> Dark`.
- [ ] **Progression, Economy & Mastery Equations (`progression_xp.js`):**
  - [ ] `BaseBattleXP = 75 + 35 * TitanLevel`; 5 modifiers (`Kill Speed <=30%`, `Finishing <=25%`, `Shield <=15%`, `Super <=15%`, `Magic <=15%`) × `M_XP_Gear`; `SlotShareXP_i = floor((TotalXP / N) * M_ItemXPGain_i)`; Mastered item (`+1 SP`) doubles sellback `25% -> 50%` and discards future slot XP in red; `XPToNextLevel(L) = 500 + 250*(L-1) + 15*(L-1)^2` (`+2 SP` + `100%` HP heal); Instant Gold Mastery feeds `100%` remaining XP to Character Level; `RestatGoldCost(R) = 100,000 * 2^R`; `NewGame+` (`MasteryTargetXP = BaseXP * (C + 1)`).

---

### 4.3 World Graph, 19 Castle Nodes, Pickups & Cutscene Script Checklist (`Spec 03`)

- [ ] **19-Node Dark Citadel (`Temple of Lantimor`) Spline-Rail Graph (`castle_graph.js`):**
  - [ ] `NODE_00` Throne Prologue (`The Dark Knight` tutorial -> scripted Raidriar execution; OR release-block death + `"Restart Castle"` -> **Negative Bloodlines `-1`..`-10`** wearing loaned `Dark Mech` set vs `Lv 50+` Titans!).
  - [ ] `NODE_01` River & Cobblestone Bridge (`E1`, 2 anchors) -> `NODE_02` Outer Gate, Drawbridge & Hanging Tree (`E2`, `Chest #1`, 3 anchors, **`FORK A`**: Main Gate vs Stone Well `BL >= 2`).
  - [ ] Upper Courtyard & Keep: `NODE_03A` Entry Hub (1 anchor; engage `E4` directly OR detour `NODE_03B` Balcony 1 `E3` + `Chest #2` + 2 anchors) -> `NODE_04` Statue Courtyard (`E4`, `Chest #3` pan far-right, 3 anchors) -> `NODE_05` Long Bridge (`E5`, 3 anchors, **`FORK B`**: Stairs `NODE_07` vs Big Door `NODE_06`) -> `NODE_06` Lower Hall (`E6`, `Chest #4` pan far-left, 2 anchors, **`FORK C`**: Stairs `NODE_07` Max-Loot route vs Shortcut `NODE_09`) -> `NODE_07` Central Stairway (`E7`, 2 anchors) -> `NODE_08` Balcony 2 (`E8`, `Chest #5`, 2 anchors) -> `NODE_09` Atrium & Elevator Pit (`E9`, `Chest #6`, 2 anchors, **`FORK D`**: Ride Lift to `NODE_10` vs Descend to `NODE_14A`).
  - [ ] Apex Climax: `NODE_10` Throne Antechamber (`E10 The Dark Knight`, 2 anchors) -> `NODE_11` **The God King's Throne Room** (`E11 Raidriar Lv 50 + 50*K + 50*C`, 1 anchor beside throne steps; `<=33% HP` diegetic 3D tap choice: **Tap Raidriar** = **Ending A** *"Not In Kansas"* vs **Tap Fallen Sword** = Enraged Phase 2 -> Victory = **Ending B** *"Now Stay Down!"* + Global Citadel Beacons Throne Hologram).
  - [ ] Subterranean Well, Soul Cells & True Ending: `NODE_12` Prison/Well (`E12`, 2 anchors) -> `NODE_13` Dungeon Corridor (`E13`, `Chest #7` pre-fight right, 2 anchors) -> `NODE_14A` **Dungeon Obelisk Rotunda** (1 anchor; climb `NODE_14B` `E14` + 1 anchor <-> `NODE_09` grind loop; OR insert owned `The Infinity Blade` into Obelisk -> unlocks `NODE_15` Center Cell **Kuero Lv 50** [`Dragoor Scale` + `Chest #8`], `NODE_16` Right Cell **Gortoel Lv 100** [`Dragoor Bone` + `Chest #9`], `NODE_17` Left Cell **Ealoseum Lv 150** [`Dragoor Blade` + `Chest #10`]) -> all 3 slain opens `NODE_18` **Sci-Fi Rebirth Chamber** (**Zero Mech Lv 200** -> immediate zero-heal **Archarin** mirror-stat duel -> **Ending C** *"All Good Things..."* + **Planet Earth & Shattered Moon** Hologram -> `Continue` or `Start NewGame+`).
- [ ] **Real-Time In-Armor Cutscenes (`Scenes 1–8`), Pangean VO & 15 Game Center Achievements:**
  - [ ] Render all cutscenes using Siris's **currently equipped** Sword, Shield, Helmet, and Armor; implement all 8 verbatim scenes (`"Padre, vego vonzé"` = *"Father, I will avenge you."*, `18–21 Years Later` cards, Raidriar `K=0` vs `K>=1` "How?! I killed you!" variant, Ealoseum's puppet speech, Archarin's lineage reveal) and track all **15 Achievements** (including *"Waste Not, Want Not"* 100% upper-route treasure check).

---

### 4.4 All 5 Skeletal Rigs, 28 Titans/Bosses & 16 Attack Chains Checklist (`Spec 04`)

- [ ] **Standardized 22-Bone `.glb` Rig Architecture (`<= 24` GPU Joint Uniforms) Across 5 Classes:**
  - [ ] **`RIG_A_KNIGHT` (`1.00–1.08x`, 8 members):** `01 Hedge Knight`, `02 Assassin`, `03 Cavalier`, `04 Iron Guard`, `05 Knight Templar`, `06 Rogue Knight`, `07 Raidriar (The God King)`, `08 Archarin`. Chains: `A1` Cross-Combo (3-hit), `A2` Shield-Jab & Kick Mixup (4-hit), `A3` Triple-Slash Stepback Flurry (4-hit, Hit 1 parry aborts chain!).
  - [ ] **`RIG_B_BRUTE` (`1.25–1.40x`, 10 members):** `09 Horned Guardian`, `10 Storm Paladin`, `11 Inferno Paladin`, `12 Frozen Paladin`, `13 Venom Paladin`, `14 Brute`, `15 Marrow Fiend`, `16 Rookbane`, `17 The Dark Knight`, `18 Ealoseum`. Chains: `B1` Crushing 3-Piece, `B2` Elemental Tempest (5-hit), `B3` Berserker Fury Stampede (5-hit).
  - [ ] **`RIG_C_DUAL` (`1.05–1.28x`, 3 members):** `19 Wood Jester` (`360°` owl head-spin dual-face mask!), `20 Plated Sorok`, `21 Kuero`. Chains: `C1` Scissor Flurry (5-hit), `C2` Jester's Owl-Spin & Acrobatics (6-hit).
  - [ ] **`RIG_D_GIANT` (`1.85–2.20x`, 4 members, Disarmable!):** `22 Feral Troll`, `23 Executioner`, `24 Warden`, `25 Gortoel` (un-disarmable skeleton-bound pillar). Implement **1st Parry Break Weapon Disarm** (`D1` 1H Club/Axe -> draws 2H Tree Trunk/Stone Pillar `D2` *Bash & Slam*) and **2nd Disarm** (`D3` Bare-Handed Brawler w/ unparryable punches & bear-grab!).
  - [ ] **`RIG_E_MECH` (`1.80–2.15x`, 3 members):** `26 Iron Golem` (spinning `Kraken` dynamo), `27 Plated Golem`, `28 Zero Mech` (`360°` waist-turret spin). Chains: `E1` Dynamo Overload (4-hit), `E2` Zero-Mech Servo Overdrive (5-hit).
  - [ ] **Boss-Specific Mechanics:** Raidriar exclusive chains `GK-1`, `GK-2`, `GK-3` (6-hit Phase 2 Infinity Flurry) + **`100%` Magic & Elemental Immunity at `Lv 100+`**; Ealoseum `Fire + Drain` shield-bleed pressure; Zero Mech -> Archarin zero-heal transition (`ArcharinMaxHP = max(12000, PlayerMaxHP)`, Dark element `Claymourn`).

---

### 4.5 UI Screens, Shaders, Camera, Audio & Multimodal Critique Gate Checklist (`Specs 05 & 06`)

- [ ] **All 9 Responsive Retina / Safe-Area UI Screens (`public/js/ui/` + `style.css`):**
  1. `Screen 01` Live 3D Title Screen + v1.3 Mode Bar (`Solo Campaign`, `Survivor Arena`, `Multiplayer 1v1`) + Portrait Rotate Guard.
  2. `Screen 02` Cutscene Letterbox Matte + Pangean Subtitle Bar + tap-to-reveal `SKIP >>`.
  3. `Screen 03` Exploration HUD (Free-look pan, Blue Path Circles, Sparkle Pickups, Top-Right Helmet Hub, `!` Titan Inspect Card, Red Crossed-Swords Engage).
  4. `Screen 04` Active Combat HUD (`#1B6BFF` Blue Player HP, `#D92B20` Red Enemy HP, `||` Pause, 3-claw Super & 6-star Magic radials, `<` / `>` Dodge chevrons scaled by `S ∈ [0.75, 1.50]`, Center Shield HP crest, Stab circles, Clash ring, `0.12x` Rune Canvas, floating callouts).
  5. `Screen 05` Character Sheet (360° live 3D Knight turntable + 4 Stat `+` rows + Respec), smoky olive-emerald 5-Tab Store/Inventory (`25%/50%` sell medallions, `Master Item Now`), between-fight `Use Potion`, & Options Modal (`Music`/`FX` sliders, `Dodge Size` slider, `3–5` Save Slots, `Restart Bloodline 1`).
  6. `Screen 06` Post-Battle Victory Summary (5 XP modifiers + `1/N` Mastery bars + crimson red wasted XP + `MASTERED!`).
  7. `Screen 07` Defeat Modal (`Restart Battle` / `Save & Next Bloodline`) & `"20 YEARS LATER... BLOODLINE B"` title card.
  8. `Screen 08` Diegetic 3D Throne Choice Circles (`Tap Raidriar` vs `Tap Fallen Sword`) & Hologram Endings A/B/C + Credits.
  9. `Screen 09` Update 1.3 Arena Inter-Round Shop & Human-Controlled Titan PvP HUD.
- [ ] **WebGL2 (`#version 300 es`) Visuals & 12-State Camera (`renderer_pbr.js`, `post_fx.js`, `camera_rails.js`):**
  - [ ] Cook-Torrance GGX + per-zone `128x128` procedural environment cubemap + **UE3 Fresnel Rim-Light** (`pow(1 - NdotV, 3.0)`) + `2048x2048` PCF shadow map + Dual-Kawase Bloom + God-Ray cones + ACES tone mapping.
  - [ ] `120 Hz` Catmull-Rom sword trail ribbons (`#FF5A1F` red-orange physical default, `#00D8FF` electric blue on *The Infinity Blade*, plus 6 elemental trail tints, rainbow/hearts on *Lady Finger*/*Balloon of War*), GPU sparks (`28–45`), and stylized dark-crimson blood bursts.
  - [ ] Spring-damped (`ζ = 0.78, ω = 14`) camera choreography across all 12 exploration/combat states (`50ms`/`90ms` Parry hitstop, `0.30x` finisher micro-slow-mo).
- [ ] **Complete Procedural Audio Suite (`43+ .m4a` Assets via `scipy` + `ffmpeg`):**
  - [ ] **11 Canonical Josh Aker-Style IB1 Music Stems:** `01 Father, I Will Avenge You`, `02 Bloodlines`, `03 Guardian of the Gate`, `04 Iron and Blood`, `05 Citadel`, `06 The Blade Master`, `07 Dungeon`, `08 The Deathless Kings`, `09 The Tower`, `10 Dark Knight`, `11 They'll Be Coming for You Now` (with `650 Hz` LPF ducking during Slow-Mo Magic).
  - [ ] **32 Combat, Magic, Novelty & UI SFX Cues** + **Klatt 4-Formant Pangean Voiceover Pack** (Siris, Raidriar, Ealoseum, Archarin, Titan taunts, Zero Mech).
- [ ] **Mandatory Phase 2 Quality Gates Before Final Sign-Off:**
  - [ ] **Asset Critique Gate:** Every `.glb` hero weapon, shield, helm, character rig, boss, and arena stage rendered through `tools/render_glb_preview.py` -> `build/previews/*.png`, visually inspected via `read_file`, and refined across **>= 2 passes** against the 6-point rubric (silhouette, proportions, metallic specular, normal/rune detail, zero Z-fighting/inverted normals, clean animated poses).
  - [ ] **Live Gameplay & iPhone PWA Gate:** Zero console/WebGL errors; verified 60fps live WebGL2 screenshots across Title, Exploration, Combat HUD, Store/Mastery, Magic Rune Canvas, Throne Room Raidriar, and Rebirth Chamber via `@coordinator`'s `browser` subagent; one-command `./scripts/play_on_mac_and_iphone.sh` verified serving offline-capable fullscreen landscape iPhone PWA (`manifest.webmanifest` + `sw.js`).
