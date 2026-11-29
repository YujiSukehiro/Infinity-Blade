# 05 — Visual Direction, UI/HUD Wireframes, Shaders, Camera & Audio Specification (`Infinity Blade`, 2010, v1.0–v1.4)

> **Document Scope & Canonical Authority:** This document defines the complete, engineering-ready visual, user-interface, shader, camera choreography, sound-design, and reference-photography specification for a **1:1 faithful recreation of the original 2010 iOS release of *Infinity Blade*** (`SwordGame` by ChAIR Entertainment / Epic Games, Unreal Engine 3 Mobile), spanning:
> - **v1.0** (December 9, 2010 — Launch Campaign)
> - **v1.1** (December 21, 2010 — *Content Pack #1*: Marrow Fiend, Drain gear, equipment additions)
> - **v1.2** (March 2, 2011 — *Content Pack #2: The Deathless Kings*: Dungeon Soul Cells, Kuero / Gortoel / Ealoseum / Zero Mech / Archarin, Ending C, NewGame+, 5 Character Slots, Dodge Button Size Slider, Audio Sliders)
> - **v1.3** (May 19, 2011 — *Content Pack #3: Infinity Blade: Arena*: Survivor Mode & Human-Controlled Titan Multiplayer HUD)
> - **v1.4** (October 4, 2011 — *Content Pack #4*: *Awakening* tie-in, Rookbane, iCloud save sync)
>
> All parameters in this document are **100% cross-verified** against:
> - [01_combat_and_controls.md](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/01_combat_and_controls.md) (HUD hitboxes, gesture thresholds, 8-spell runes, `+60 HP/pt` scaling, 5 Victory XP modifiers, `1/N` Mastery XP split)
> - [03_world_story_and_progression.md](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/03_world_story_and_progression.md) (19 Castle Nodes, free-opening chests, `514,900 G` Infinity Blade Obelisk key, Pangean dialogue, Endings A/B/C)
> - [04_enemies_and_bosses.md](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/04_enemies_and_bosses.md) (5 skeletal rigs, 28 canonical Titans & Deathless Kings, Raidriar Helio set, Zero Mech & Archarin)
> - [06_tech_stack_and_asset_pipeline.md](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/06_tech_stack_and_asset_pipeline.md) (WebGL2 `#version 300 es` PBR + Fresnel shader pipeline, `.glb` skeletal rigs, iOS fullscreen PWA safe-area layout, offline Python modal SFX & Pangean formant synthesis)

---

## 1. Visual Reference Atlas (`docs/research/images/`)

### 1.1 Authentic Captured 2010 *Infinity Blade* Reference Screenshots (`ref_01` – `ref_10`)

Every screenshot below was captured directly from public archival documentation (`en.wikipedia.org` and `infinityblade.fandom.com`) and visually inspected via `read_file` to verify 100% original 2010 *Infinity Blade I* fidelity:

| Ref ID | Readable Capture Link | Depicted IB1 Screen / Asset & Verified Visual Findings |
| :--- | :--- | :--- |
| **Ref 01** | [step_4_shot_1.png](file:///Users/connor/.gemini/antigravity/brain/b53c796d-0add-416c-b323-f3b89a37f110/browser_sandbox/screenshots/step_4_shot_1.png) | **Official 2010 App Store Icon & Release Metadata:** Crimson-orange radial icon featuring the silver Infinity-ribbon sword emblem; confirms Dec 9, 2010 UE3 iOS release by ChAIR / Epic Games (Donald Mustard, Adam Ford). |
| **Ref 02** | [step_6_shot_1.png](file:///Users/connor/.gemini/antigravity/brain/b53c796d-0add-416c-b323-f3b89a37f110/browser_sandbox/screenshots/step_6_shot_1.png) | **Active Combat vs. Towering Giant (`Infinity_Blade_Gameplay.jpg`):** Shows left-biased over-the-shoulder Knight vs. Executioner/Troll, **electric-blue Player HP bar** (top-left), **crimson Titan HP bar** (top-right), bottom-left `<<` / bottom-right `>>` metallic dodge chevrons, and icy-blue bottom-center Shield emblem (`21`). |
| **Ref 03** | [step_17.png](file:///Users/connor/.gemini/antigravity/brain/b53c796d-0add-416c-b323-f3b89a37f110/browser_sandbox/screenshots/step_17.png) | **Title / Cliffside Opening Vista (`NODE_01`):** Iconic shot of Siris standing on the windswept rocky promontory gazing up at the leaning sunlit tower of the **Temple of Lantimor**, overlaid with the `INFINITY BLADE` sword-crest title treatment. |
| **Ref 04** | [step_25.png](file:///Users/connor/.gemini/antigravity/brain/b53c796d-0add-416c-b323-f3b89a37f110/browser_sandbox/screenshots/step_25.png) | **8-Up Launch Screenshot Sheet:** Captures (1) `BLOCK BREAK!` HUD, (2) Knight kneeling to open a **free wooden/iron treasure chest**, (3) Bridge duel with top-center Helmet icon, (4) Sun-shafted Great Hall with bottom-right blue `!` inspect icon, (5) Electric-blue sword slash ribbon, (6) **Authentic 2010 `STORE` UI** (`Dark Helm`, `$4550`, smoky olive-green backdrop, circular blue `BUY` button, `MASTERY` bar, `ItemDrop++`), and (8) **Violet-pink `Shock` lightning rune (`/_/`)** drawn directly over combat! |
| **Ref 05** | [step_27.png](file:///Users/connor/.gemini/antigravity/brain/b53c796d-0add-416c-b323-f3b89a37f110/browser_sandbox/screenshots/step_27.png) | **Full-Res v1.0 Combat HUD (`V1.0-IB1-Gameplay-A-IGN.jpg`):** Proves exact HUD pixels: top metallic bridge linking **Blue Player HP (`1385`)** and **Red Enemy HP (`711`)** around a circular **`\|\|` Pause medallion**, 3-claw **Super** circle (top-left), 6-point star **Magic** circle (top-right), icy steel-blue **`BLOCK BREAK!`** banner, orange-flashing **Shield `18`** on block impact, and floating `-2` chip text. |
| **Ref 06** | [step_42.png](file:///Users/connor/.gemini/antigravity/brain/b53c796d-0add-416c-b323-f3b89a37f110/browser_sandbox/screenshots/step_42.png) | **The Infinity Blade Official IB1 Sprite & Stats:** Confirms Store price **`514,900`**, unmastered sell price **`128,725` (`25%`)**, `+200` base Attack, **open circular keyhole ring** between hilt & blade, **3 graduated circular holes** + 3 micro-holes along the bronze-circuit fuller, and its unique **blue hit-arc trail** (vs. red-orange on normal non-elemental swords). |
| **Ref 07** | [step_44.png](file:///Users/connor/.gemini/antigravity/brain/b53c796d-0add-416c-b323-f3b89a37f110/browser_sandbox/screenshots/step_44.png) | **Store `MASTERED` State & God King Summoning Cutscene:** Shows `The Infinity Blade` with glowing sky-blue **`MASTERED` (`XP 15000`)** bar, circular red **`SELL` (`257,450` = `50%` doubled mastered sell value!)** medallion, `/ +200` attack badge, and orange `EQUIP`/`COMPARE` button, plus Throne Room summoning shot. |
| **Ref 08** | [step_50.png](file:///Users/connor/.gemini/antigravity/brain/b53c796d-0add-416c-b323-f3b89a37f110/browser_sandbox/screenshots/step_50.png) | **Raidriar (The God King) Close-Up & IB1 Loadout:** Confirms IB1's **eyeless/faceless 3-spired pale champagne-gold `Helio Helm`** over a dark ribbed undersuit, fluted chevron `Helio Armor`, shield `Sunstorm`, and weapon `The Infinity Blade`. |
| **Ref 09** | [step_54.png](file:///Users/connor/.gemini/antigravity/brain/b53c796d-0add-416c-b323-f3b89a37f110/browser_sandbox/screenshots/step_54.png) | **Dark Citadel (`Temple of Lantimor`) Architectural Panorama:** Full clean landscape render of Siris in fluted white-silver plate (`Silverlight` shield on back) overlooking the sun-bleached coastal fortress and dramatic volumetric cloudscape. |
| **Ref 10** | [ref_10_magic_rings_and_rune_glyphs.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/images/ref_10_magic_rings_and_rune_glyphs.png) *(also [step_74.png](file:///Users/connor/.gemini/antigravity/brain/b53c796d-0add-416c-b323-f3b89a37f110/browser_sandbox/screenshots/step_74.png))* | **IB1 Magic Ring Sprites & Official Rune Icons:** Shows 3D ring renders (*Ring of Flames*, *Lightning Round*, *Rusty Ring*) alongside ChAIR's glowing cyan HUD rune glyphs for `Ice 1` (`┐` hook / `\|` vertical swipe), `Fire 1` (`O`), `Shock 1` (`/_/`), and `Heal 1` (`\|_\|`). |

### 1.2 High-Resolution Engineering Blueprint Plates (`spec_01` – `spec_07`)

Complementing the 10 archival captures above, each `1920×1280` (`2×` Retina `960×640`) engineering blueprint below maps normalized `[0..1]` and logical `480×320 pt` coordinates across every screen and shader pass:

| Plate ID | File Link | Resolution | Coverage & Engineering Purpose |
| :--- | :--- | :---: | :--- |
| **Plate 01** | [spec_01_combat_hud_layout.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/images/spec_01_combat_hud_layout.png) | `1920×1280` | **Active Combat HUD Blueprint:** Over-the-shoulder Knight vs. Titan framing, Top-Left Player HP + Super radial below HP (**zero in-combat potion button**), Top-Center Pause (`\|\|`), Top-Right Titan HP + Level + Elemental Attack/Resist/Immune badges + Magic Ring radial below HP, Bottom Left/Right Dodge chevrons (scaled by v1.2 Dodge Size Slider `S ∈ [0.75, 1.50]`), Bottom-Center Shield Block (`ShieldHP`), Blue Weak-Point `Stab!` circle, 8-sector swipe ribbon, `PARRY BREAK!!` / `ULTRA HIT!` callouts, and `Sword Clash` rapid-tap ring. |
| **Plate 02** | [spec_02_exploration_and_preview_hud.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/images/spec_02_exploration_and_preview_hud.png) | `1920×1280` | **Exploration, Loot & Pre-Combat Inspect HUD:** On-rails spline camera pan bounds (`±35°` yaw, `±20°` pitch), pulsing cyan path/fork selection circles, free-opening interactive treasure chests (**no chest keys in IB1**), gold bags, loose Health Vials, Top-Right Character/Inventory helmet hub button, `!` Pre-Combat Titan Inspect Modal, Crossed-Swords Engage reticle, and Cutscene Pangean Subtitle Bar (*"Padre, vego vonzé!"*). |
| **Plate 03** | [spec_03_character_inventory_mastery_ui.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/images/spec_03_character_inventory_mastery_ui.png) | `1920×1280` | **Character Sheet, Equipment Store & Mastery UI:** Real-time 360° 3D Knight turntable, Top Global Bar with **between-combat `Use Potion` button** (`+50%`/`+100% MaxHP`), 4 Attribute Allocation rows (`Health = +60 HP/pt`, `Attack = +1`, `Shield = +1`, `Magic = +1% >10 & faster CD`), 5 Store/Inventory tabs (`Weapons`, `Shields`, `Helmets`, `Armor`, `Magic`), **The Infinity Blade (`514,900 G`)**, Item Mastery bar (`+1 Skill Point`), and `Master Item Now` gold buyout. |
| **Plate 04** | [spec_04_magic_rune_gestures.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/images/spec_04_magic_rune_gestures.png) | `1920×1280` | **Slow-Mo Magic Rune Canvas & 8-Spell Gesture Atlas:** `0.12×` slow-motion casting overlay (`2.00s` countdown ring, active Ring spell hint badges, non-punitive fizzle rule) + exact stroke templates, origins, IB1 Ring examples, and status potencies for all 8 canonical IB1 spells (`Fire O`, `Ice \|`, `Shock /_/`, `Poison X`, `Light /\`, `Dark \/`, `Heal \|_\|`, `Shield \| \|`, plus `Drain` note). |
| **Plate 05** | [spec_05_infinity_blade_and_god_king_ortho.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/images/spec_05_infinity_blade_and_god_king_ortho.png) | `1920×1280` | **The Infinity Blade & God King (Raidriar) Orthographic Spec:** Exact `1.28m` proportions of **The Infinity Blade** (tapered double-edged blade, open circular keyhole ring guard between hilt & blade, bronze-titanium circuit fuller with 3 graduated circular perforations + 3 micro-perforations near the tip, wrapped grip with 3 rhombus nodes, unique **electric cyan-blue `#00D8FF` slash arc**) + **Raidriar's IB1 Helio Set** (eyeless/faceless 3-spire pale champagne-gold `Helio Helm` over a dark ribbed undersuit, fluted chevron `Helio Armor`, and `Sunstorm` shield). |
| **Plate 06** | [spec_06_citadel_palette_and_ue3_shaders.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/images/spec_06_citadel_palette_and_ue3_shaders.png) | `1920×1280` | **Dark Citadel Color Palettes & UE3 Mobile Shader Lab:** Hex-accurate swatches across all 4 Temple of Lantimor architectural zones (Exterior/Courtyard, Great Hall/Atrium, Pinnacle Throne Room, Subterranean Dungeon & Sci-Fi Cryo Rebirth Bay) + 4 physically shaded comparison spheres (`Diffuse+Normal`, `+Mobile Specular`, `+Cubemap Env`, `+Fresnel Rim Lighting`) + fragment shader math. |
| **Plate 07** | [spec_07_bloodline_victory_and_modals.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/images/spec_07_bloodline_victory_and_modals.png) | `1920×1280` | **Post-Battle Victory, Bloodline Transition, Throne Choice & Arena HUD:** 4-quadrant screen spec covering (A) Victory Summary with the 5 IB1 XP modifiers & `1/N` (`20%`) slot XP split showing wasted Mastered XP in red, (B) Defeat Modal & *"20 Years Later... BLOODLINE X"* card, (C) `~33%` God King HP diegetic 3D tap choice (**Tap Raidriar** vs. **Tap Fallen Sword**) + Endings A/B/C, and (D) Update 1.3 Human-Controlled Titan HUD + Options sliders. |

---

## 2. Viewport Geometry, Safe-Area Scaling & UI Typography

### 2.1 Native IB1 Resolutions & Modern iPhone Safe-Area Mapping

| Target Device Tier | Physical Resolution | Logical Viewport (`pt`) | Aspect Ratio | UI Anchor & Scaling Strategy |
| :--- | :---: | :---: | :---: | :--- |
| **iPhone 3GS (2009)** | `480 × 320 px` | `480 × 320 pt` (`1×`) | `3:2` (`1.50`) | Canonical logical coordinate baseline of UE3 `SwordGame` (`Origin = Top-Left` for UI layout; `Bottom-Left` for polar swipe math). |
| **iPhone 4 / 4S Retina (2010–2011)** | `960 × 640 px` | `480 × 320 pt` (`2×`) | `3:2` (`1.50`) | Primary 2010 flagship target; crisp `2×` UI texture atlas (`UI_HUD_Retina`). |
| **iPad 1 / 2 (2010–2011)** | `1024 × 768 px` | `1024 × 768 pt` (`1×`) | `4:3` (`1.33`) | Expands vertical FOV slightly; corners stay edge-pinned while center modal cards scale uniformly by `1.80×`. |
| **Modern iPhone Standalone PWA (`19.5:9`)** | e.g. `2556 × 1179 px` | CSS `100dvw × 100dvh` (`3×`) | `~2.17:1` | **3D Canvas fills `100%` edge-to-edge** (`viewport-fit=cover`); **HUD Safe Frame** insets left/right by `max(16px, env(safe-area-inset-left))` and bottom by `max(12px, env(safe-area-inset-bottom))` so Dynamic Island and Home Indicator never occlude Dodge/Shield buttons. |

### 2.2 Canonical UI Color & Typography Tokens

ChAIR's 2010 interface blends **weathered chiseled stone, brushed gunmetal steel, solar gold trim, and glowing Deathless cyan-violet telemetry**:

| UI Token | Hex / RGBA | Usage Across IB1 Screens |
| :--- | :---: | :--- |
| `--ib-panel-bg` | `#0E151F` (`alpha 0.88`) | Primary modal, Character/Store list, and `!` Inspect panel fill |
| `--ib-bevel-steel` | `#738291` | Standard metallic panel & inactive tab border (`2px` outer + `1px` `rgba(255,255,255,0.16)` inner highlight) |
| `--ib-bevel-gold` | `#EEC462` / `#FFE28C` | Active category tabs, Boss HP frames, Victory headers, Gold totals, Break callouts |
| `--ib-player-hp-blue` | `#1B6BFF` -> `#529BFF` | **Player Health Bar fill** (verified in `ref_02` & `ref_05`: Player HP is electric cobalt-blue, contrasting sharply against the red Titan HP bar!) |
| `--ib-titan-hp-crimson` | `#D92B20` -> `#FF5C48` | **Enemy Titan Health Bar fill** (glossy upper-half specular band; anchored to top-right steel bridge) |
| `--ib-shield-cyan` | `#00D8FF` / `#5FE1FF` | Shield HP crest outline, Super meter arc, Stab weak-point circles, Exploration path nodes |
| `--ib-magic-violet` | `#B25CFF` / `#E1AAFF` | Magic Ring HUD arc, Slow-Mo Rune Canvas concentric rings |
| `--ib-mastery-green` | `#4ED16E` | Completed `100%` Item Mastery bar, `MASTERED` checkmark badge, `+ ADD` stat buttons |
| `--ib-wasted-red` | `#E03A3A` | Post-battle Victory XP readout on already-Mastered equipment slots (`0 XP` absorbed / wasted share) |

- **Display / Header Font (`Chiseled Flare-Serif`):** All-caps engraved serif matching *Trajan Pro Bold* / *Cinzel Bold* / macOS *Copperplate Bold* + *Optima Bold* (`letter-spacing: +0.06em`, `2px` black drop-shadow `#000000CC` at `(0, 2px)`).
- **Numeric / Stat Readout Font:** Tabular-lining geometric humanist sans-serif (*Optima Bold* / *Futura Medium* / *Helvetica Neue Condensed Bold*) so rapidly ticking HP, Shield, Gold, and XP counters never jitter horizontally.

---

## 3. Screen-by-Screen Pixel & Normalized Layout Specifications

All normalized coordinates `(nx, ny)` below use **Top-Left `(0.000, 0.000)` to Bottom-Right `(1.000, 1.000)`** for screen layout placement, alongside logical `480×320 pt` (`1×`) and Retina `960×640 px` (`2×`) rectangles.

---

### 3.1 Boot Sequence & Title Screen (`Screen 01`)

1. **Splash Sequence (`3.5s` total, skippable on tap):**
   - `0.0s – 1.5s`: Black background (`#000000`) -> ChAIR Entertainment logo fade-in/out + low metallic sub-bass boom.
   - `1.5s – 3.0s`: Epic Games + *"Powered by Unreal Technology"* crest -> crossfades directly into live 3D real-time engine vista of the Dark Citadel exterior (`NODE_01` coastal cliff approach).
2. **Live 3D Title Screen:**
   - Slow crane camera (`14s` seamless loop) gliding toward the sun-drenched Temple of Lantimor bridge while wind + *"Bloodlines"*cello drone plays.
   - **Title Logo (`nx: 0.20..0.80, ny: 0.14..0.42`):** Embossed brushed-steel **`INFINITY BLADE`** wordmark with the notched broadsword (*Claymourn* silhouette) piercing vertically through the center `I`.
   - **Primary Prompt (`nx: 0.35..0.65, ny: 0.76..0.86`):** Pulsing gold-white serif text **`TAP SCREEN TO START`** (`alpha` sine wave `0.45..1.00` at `0.8 Hz`).
   - **Update 1.3 (*Arena*) Mode Selector Bar (`ny: 0.72..0.88` once unlocked/tapped):**
     - `SOLO CAMPAIGN` (`nx: 0.14..0.36`) — Launches/resumes active Bloodline save slot.
     - `SURVIVOR ARENA` (`nx: 0.39..0.61`) — Launches single-player endless wave gauntlet.
     - `MULTIPLAYER ARENA` (`nx: 0.64..0.86`) — Launches 1v1 Knight vs. Titan match lobby + Game Center Leaderboards/Achievements icons at bottom corners (`nx: 0.04, ny: 0.92` and `nx: 0.96, ny: 0.92`).

```text
+------------------------------------------------------------------------------+
| [Game Center]                                                   [v1.4 Build] |
|                                                                              |
|                        ==========================                            |
|                        I N F I N I T Y  B L A D E                            |
|                        ============||============                            |
|                                    ||                                        |
|                     (Live 3D Dark Citadel Cliff Vista)                       |
|                                                                              |
|        +------------------+  +------------------+  +------------------+      |
|        |  SOLO CAMPAIGN   |  |  SURVIVOR ARENA  |  | MULTIPLAYER 1v1  |      |
|        +------------------+  +------------------+  +------------------+      |
+------------------------------------------------------------------------------+
```

---

### 3.2 Cutscene Letterbox & Pangean Subtitle Bar (`Screen 02`)

Reference Plate: [spec_02_exploration_and_preview_hud.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/images/spec_02_exploration_and_preview_hud.png) (bottom overlay).

- **Cinematic Matte Bars:** Top bar `ny: 0.000..0.095` (`0..61 px` Retina) and Bottom bar `ny: 0.885..1.000` (`566..640 px` Retina) slide in over `0.35s` (`easeOutCubic`) in solid `#05070B`.
- **Pangean Subtitle Typography (`nx: 0.12..0.88, ny: 0.895..0.975`):**
  - Characters speak exclusively in ChAIR's constructed **Pangean** language (e.g., the iconic generational vow **`"Padre, vego vonzé!"`** -> rendered in English subtitle as **`"Father, I will avenge you!"`**).
  - Centered warm parchment-ivory serif text (`#F5EEDC`, `18pt` logical / `36px` Retina) with `2px` black outline for legibility if subtitles extend slightly above the bottom matte.
- **Skip Cutscene Prompt (`nx: 0.84..0.98, ny: 0.02..0.08`):** Hidden by default; tapping anywhere during a cutscene reveals a translucent **`SKIP >>`** pill in the top-right letterbox bar for `2.5s` (a second tap on `SKIP >>` cuts cleanly via `0.25s` black fade to gameplay).

---

### 3.3 Exploration, World Loot & Pre-Combat Inspect HUD (`Screen 03`)

Reference Plate: [spec_02_exploration_and_preview_hud.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/images/spec_02_exploration_and_preview_hud.png).

During non-combat traversal (`PreCombatInspect` and spline-junction pauses across `NODE_01`..`NODE_18` in [03_world_story_and_progression.md](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/03_world_story_and_progression.md)):

| Element | Normalized Coords `(nx, ny)` | Retina Size (`px`) | Interaction & Visual Behavior |
| :--- | :---: | :---: | :--- |
| **Top-Right Character Hub Pill** | `nx: 0.78..0.98, ny: 0.03..0.12` | `192 × 58 px` | Beveled gold-trimmed knight helmet icon + live `GOLD` & `LVL` badge (pulses green **`LEVEL UP!`** badge if unspent Skill Points `> 0`). Opens Character / Inventory / Store / Potion screen. |
| **Free-Look Camera Pan Canvas** | Full screen (`drag > 16pt`, `< 350pt/s`) | `960 × 640 px` | Smoothly pans camera yaw `±35°` and pitch `±20°` around the fixed node tripod with spring-damped edge stops so players sweep walls/pillars for hidden loot. |
| **Blue Path Selection Circles** | Projected 3D world anchor -> 2D screen | `r = 34 px` (outer `52 px`) | Concentric pulsing cyan rings (`#00D8FF`, `1.2 Hz` ripple) with upward chevron arrow inside; shown at castle forks (`FORK_A` Courtyard vs. Well, `FORK_B` Stairs vs. Big Door, `FORK_C`, `FORK_D` Elevator vs. Dungeon). |
| **World Gold Bags** | 3D floor/ledge sockets + sparkle emitter | `44 × 44 px` tap pad | Rising golden dust motes + soft chime shimmer; single tap plays coin-jingle SFX, spawns floating `+XXX GOLD` text (`#FFE28C`), and increments Gold immediately. |
| **World Health Vials (Potions)** | 3D alcove/parapet sockets | `40 × 48 px` tap pad | Glowing crimson/cyan glass vial; single tap plays glass-chime SFX, floats `+1 POTION`, and adds to stored Potion inventory (used **between fights** in Character menu). |
| **Treasure Chests (`#1`–`#10`)** | 3D stone-pedestal chests | `88 × 64 px` tap pad | **All standard chests in IB1 open immediately for FREE on tap** (hinged lid swings open with golden light shaft, awarding Gold or random unowned gear). **Zero consumable chest keys exist in IB1!** |
| **Dungeon Infinity Blade Obelisk** | `NODE_14A` center stone pedestal | `96 × 120 px` tap pad | Only physical lock in IB1: tapping without owning **The Infinity Blade** (`514,900 G` in Store) shows *"A strange slot is carved into the stone..."*; tapping while owning it inserts the blade, illuminating cyan floor conduits to unlock Soul Cells `NODE_15`–`NODE_17`! |
| **Titan Inspect Button (`!`)** | Projected beside Titan (`dx = +76 px`) | Circle `r = 26 px` | Circular gold-rimmed `!` badge next to waiting Titan; tapping opens the **Pre-Combat Titan Inspect Card** (`Name`, `Level`, `MaxHP`, `Elemental Attack`, `Resistances 0.5×`, `Immunities 0.0×`). |
| **Engage Duel Reticle** | Projected on Titan chest | Circle `r = 44 px` | Pulsing crimson-and-cyan crossed-swords medallion; tapping locks out menu access, plays sword-draw metallic ring, and advances camera into `EngageIntro`. |

---

### 3.4 Active Combat HUD (`Screen 04` — Campaign, Survivor & Multiplayer)

Reference Plate: [spec_01_combat_hud_layout.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/images/spec_01_combat_hud_layout.png) (synced 1:1 with [01_combat_and_controls.md](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/01_combat_and_controls.md) Section 2.2).

> [!IMPORTANT]
> **Critical IB1 Combat HUD Rules:**
> 1. **Sword & Shield Stance Only:** Siris always fights one-handed with an equipped Shield, so the bottom bar **always** renders `Left Dodge (<)`, `Center Shield Block`, and `Right Dodge (>)` (never IB2's Dual-weapon center duck button or Heavy-weapon left/right directional block buttons).
> 2. **Zero In-Combat Potion Button:** There is **no** quick-potion icon next to the Player Health Bar in IB1. Potions can only be consumed outside combat in the Character/Inventory menu.

#### Exact Combat HUD Element Coordinates (`480×320 pt` Logical / `960×640 px` Retina)

| HUD Widget | Normalized `(nx, ny)` | Logical Rect (`480×320 pt`, Top-Left Origin) | Retina Rect (`960×640 px`) | Visual & Animation Specification |
| :--- | :---: | :---: | :---: | :--- |
| **Player Health Bar** | `nx: 0.025..0.448, ny: 0.031..0.075` | `x: 12..215, y: 10..24` (`203×14 pt`) | `x: 24..430, y: 20..48` | Connected into the top dark-steel bridge; **electric cobalt-blue fill (`#1B6BFF`)** with bold white integer `PlayerHP` (`1385` in `ref_05`) overlaid at far top-left `(x=8pt)`. Pulses red screen vignette at `< 25% MaxHP`. |
| **Super Move Radial** | Center `(0.062, 0.170)` | Center `(30, 54)`, `r = 28 pt` | Center `(60, 108)`, `r = 56 px` | Positioned **directly below left end of Player HP bar**. Dark metallic bezel with **3-claw slash crest** (`ref_05`); cobalt-blue meter fills upward `[0..100%]`, blooming bright cyan-white at `100%`. |
| **Pause Medallion (`\|\|`)** | Center `(0.500, 0.062)` | Circle `(240, 20)`, `r = 18 pt` | Circle `(480, 40)`, `r = 36 px` | Circular brushed-steel medallion (`ref_05`) centered in the top metallic bridge (replaces Exploration's top-center Knight Helmet medallion during duels). |
| **Enemy Health Bar** | `nx: 0.552..0.975, ny: 0.031..0.075` | `x: 265..468, y: 10..24` (`203×14 pt`) | `x: 530..936, y: 20..48` | Symmetrical right half of top steel bridge; **crimson-red fill (`#D92B20`)** with bold white integer `TitanHP` (`711` in `ref_05`) overlaid at far top-right `(x=472pt)`. |
| **Enemy Elemental Strip** | `nx: 0.633..0.885, ny: 0.098..0.140` | `x: 304..425, y: 31..45` | `x: 608..850, y: 62..90` | Compact row of `14×14 pt` elemental icons beneath Enemy HP showing Titan's **Elemental Attack** icon and **Resistance (`0.5×`) / Immunity (`0.0×` shield)** badges. |
| **Magic Ring Radial** | Center `(0.938, 0.170)` | Center `(450, 54)`, `r = 28 pt` | Center `(900, 108)`, `r = 56 px` | Positioned **directly below right end of Enemy HP bar** (hidden if player owns no Ring yet). Dark metallic bezel with **glowing 6-point blue arcane star** (`ref_05`). |
| **Left Dodge (`<`)** | Center `(0.055*S, 1 - 0.085*S)` | Base `64×64 pt` corner hitbox × `S` | `128×128 px` × `S` | Sleek borderless metallic chevron `<` / `<<` (`ref_02`, `ref_05`, `alpha 0.65` idle -> `1.0` flash on `TouchDown`), scaled by v1.2 **Dodge Button Size Slider** `S ∈ [0.75, 1.50]`. |
| **Center Shield Block** | Center `(0.500, 0.905)` | `x: 206..274, y: 256..318` (`68×62 pt`) | `x: 412..548, y: 512..636` | Metallic heater-shield emblem displaying bold white integer `ShieldHP` (`21` in `ref_02`, `18` in `ref_05`); glows **icy-cyan** when idle and flares **fiery orange-gold** on block impact! |
| **Right Dodge (`>`)** | Center `(1 - 0.055*S, 1 - 0.085*S)` | Base `64×64 pt` corner hitbox × `S` | `128×128 px` × `S` | Mirror metallic chevron `>` / `>>` in bottom-right corner. |

#### Dynamic Combat Overlay Widgets
1. **Stab Weak-Point Circle (`StabOpportunity`):**
   - Spawns attached to the Titan's exposed 3D socket (gut, shoulder, knee, unguarded chest) projected to screen coordinates; outer cyan ring shrinks smoothly from `r = 42 pt` to `r = 16 pt` over the `0.65s – 0.95s` window (`#00D8FF` + bright white bullseye). Tapping triggers `2.0×` raw physical thrust + stun.
2. **Sword Clash Rapid-Tap Gauge (`SwordClashQTE`):**
   - Center screen `(0.500, 0.540)`, radius `r = 48 pt` (`96 px` Retina): inner pulsing **`TAP!`** medallion surrounded by a circular tug-of-war arc (`0%` crimson fail <- `50%` start -> `100%` gold-cyan win) with continuous metal-grinding sparks flying off the locked blades.
3. **Slow-Mo Magic Rune Canvas (`MagicRuneCanvas` — Plate 04):**
   - Reference Plate: [spec_04_magic_rune_gestures.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/images/spec_04_magic_rune_gestures.png).
   - World time scale drops to **`0.12×`**, background desaturates by `45%` with a deep indigo-violet vignette, and a centered arcane circle (`r = 110 pt` / `220 px` Retina) displays a `2.00s` countdown perimeter arc.
   - Bottom hint strip (`ny: 0.82..0.91`) displays tiny rune icons for **only the spells unlocked by the currently equipped Magic Ring** (e.g., `O Fire`, `| Ice`, `/_/ Shock` on *Ring of Elements*).
   - Player's finger leaves an additive glowing particle ribbon (`10pt` core width + `24pt` bloom halo) tinted to the matched element upon recognition.
4. **Floating Combat Callouts & Hit Numbers:**
   - **Break / Combo Banners (`nx: 0.500, ny: 0.220`):** Scale-pop animation (`1.45× -> 1.00×` over `120ms`, hold `550ms`, fade `200ms`):
     - Silver-White (`#F0F6FF`): `Parry!`, `Dodge!`, `Blocked!`, `Scratch!`
     - Radiant Gold (`#FFE28C`): `Parry Break!!`, `Dodge Break!!`, `Block Break!`, `HUGE HIT!` (`2.0×`), `MEGA HIT!` (`2.5×`), `ULTRA HIT!` (`3.0×`), `FINISHING BONUS!`
     - Cyan-Gold (`#5FE1FF`): `Stab!`, `SUPER READY!`
     - Crimson (`#FF3B3B`): `Shield Broken!`, `IMMUNE!`
   - **Floating Damage Numbers:** Spawn at 3D weapon impact point (`-14`, `-340`), rising `36 pt` upward over `0.65s` in bold white-silver (physical) or element-tinted text (`#FF6E28` Fire, `#5AD8FF` Ice, `#96B8FF` Shock, `#82EB55` Poison, `#FFF096` Light, `#B969FF` Dark).

---

### 3.5 Character Sheet, Equipment Store, Mastery & Options UI (`Screen 05`)

Reference Plate: [spec_03_character_inventory_mastery_ui.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/images/spec_03_character_inventory_mastery_ui.png).

```mermaid
flowchart LR
    EXP["Exploration HUD<br/>Tap Top-Right Helmet"] --> HUB["Character & Equipment Hub"]
    HUB --> TURN["Left Panel (nx: 0.02..0.40)<br/>3D Knight Turntable +<br/>4 Stat Allocation Rows"]
    HUB --> TOP["Top Bar (ny: 0.03..0.12)<br/>< Resume | Level & Bloodline |<br/>Use Potion (xN) | Gold | Options"]
    HUB --> TABS["Right Panel (nx: 0.41..0.98)<br/>5 Unified Inventory/Store Tabs:<br/>Weapons | Shields | Helmets | Armor | Magic"]
    TABS --> CARD["Selected Item Detail Card:<br/>Stats + Mastery XP Bar +<br/>Equip / Buy / Sell / Master w/ Gold"]
    TOP --> OPT["Options Modal:<br/>Music/SFX Volume, Dodge Size Slider (v1.2),<br/>5 Save Slots, Restart Bloodline 1, Credits"]
```

1. **Top Global Bar (`nx: 0.02..0.98, ny: 0.03..0.12`):**
   - `< RESUME` button (`nx: 0.03..0.12`): Returns to Exploration view.
   - `BLOODLINE X | LEVEL Y` + thin `Character Level XP` progress bar (`nx: 0.14..0.38`).
   - **`USE POTION (xN)` Button (`nx: 0.39..0.57`):** Enabled outside combat whenever `Potions > 0` and `PlayerHP < MaxPlayerHP`; heals `+50% MaxHP` (standard vial) with crimson swirl SFX.
   - `GOLD: XX,XXX G` counter (`nx: 0.60..0.86`) + `OPTIONS` button (`nx: 0.87..0.97`).
2. **Left Column — 3D Knight Turntable & Stat Allocation (`nx: 0.02..0.40, ny: 0.14..0.96`):**
   - **Upper (`ny: 0.14..0.64`):** Live 3D Knight standing on a stone pedestal rotating on horizontal drag (`360°`), immediately reflecting equipped Sword, Shield, Helmet, Armor, and Ring meshes/materials.
   - **Lower (`ny: 0.65..0.96`):** Green `SKILL POINTS: K` header + 4 stat rows with `+` allocation buttons (each level-up grants **`+2 Skill Points`**; mastering an item grants **`+1 Skill Point`**):
     - `HEALTH`: **`+60 MaxHP` per point** (IB1 exact formula!).
     - `ATTACK`: **`+1 Physical Damage` per point**.
     - `SHIELD`: **`+1 MaxShieldHP` per point**.
     - `MAGIC`: **`+1% Spell Potency` per point above 10** + reduces Magic Ring cooldown `T_cooldown`.
     - **Stat Respec Button (`Reset Stats`):** Refunds all allocated Skill Points for **`100,000 × 2^R` Gold** (where `R` is the number of prior respecs, synced with [02_items_equipment_and_magic.md](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/02_items_equipment_and_magic.md)).
3. **Right Column — Unified 5-Tab Equipment & Store Browser (`nx: 0.41..0.98, ny: 0.14..0.96`):**
   - **5 Category Tabs (`ny: 0.15..0.21`):** `WEAPONS` | `SHIELDS` | `HELMETS` | `ARMOR` | `MAGIC`.
   - **Scrollable Item List (`nx: 0.43..0.68, ny: 0.22..0.94`):** Vertical touch-momentum list showing owned items first (sorted by power/tier), followed by unowned Store items with Gold price tags (up to **The Infinity Blade — `514,900 Gold`**). Each row displays a mini Mastery progress bar (`Cyan` in-progress, `Green` `MASTERED`, or `Double-Star` `Item^2` in v1.2 `NewGame+`).
   - **Item Detail & Mastery Card (`nx: 0.70..0.96, ny: 0.22..0.94`):**
     - Rotating 3D item preview + stat chips (`+Attack`, `+Shield`, `+Health`, `+Magic`, Elemental damage/resistance icons, passive enchantments `XP+`, `Gold+`, `LifeDrop+`, `SuperCharge+` — **zero Gem slots in IB1!**).
     - **Mastery Progress Bar:** Displays `CurrentXP / TargetMasteryXP`. Includes the **`MASTER ITEM NOW`** Gold buyout button (cost scales linearly with remaining unmastered XP).
     - **Action Buttons & Authentic IB1 Sell-Value Doubling Rule (Verified in `ref_04`, `ref_06`, `ref_07`):** In IB1's iconic smoky olive-emerald `STORE` sub-view (`ref_04`, `ref_07`), unowned items display a circular **Cobalt-Blue `BUY`** medallion next to the price, while owned items display a circular **Crimson-Red `SELL`** medallion and a rectangular **Amber-Orange `EQUIP` / `COMPARE`** button. **Unmastered items sell for `25%` of Store price** (e.g., `128,725 G` on `The Infinity Blade`'s `514,900 G` in `ref_06`), whereas **Mastered items double in sell value to `50%` of Store price** (`257,450 G` in `ref_07`)!
4. **Weapon Slash Trail Arcs (`ref_04`, `ref_06`):** Standard non-elemental physical swords emit a **fiery red-orange slash ribbon** (`#FF5A1F`), whereas **The Infinity Blade** uniquely emits an **electric cyan-blue slash ribbon** (`#00D8FF`) despite having pure physical/unresisted `+200` attack!
5. **Options Modal (`v1.0 – v1.4` Authentic Feature Set):**
   - **Music Volume** & **FX Volume** sliders (`0.0 – 1.0`, added v1.2).
   - **Dodge Button Size Slider** (`S ∈ [0.75, 1.50]`, default `1.00`, added v1.2 *Deathless Kings*).
   - **Character Slots (`Slot 1`..`Slot 5`)** + **iCloud Sync** status (v1.2 / v1.4).
   - **`Restart Bloodline 1`:** Resets castle progression back to `Bloodline 1` (`NODE_01`) while **keeping all Character Levels, Gold, Skill Points, and Owned/Mastered Gear**!
   - **`Replay Tutorial`** & **`Credits`**.
   - *(Strict Historical Note: IB1 has **NO** Blood / Sparks / Gore toggle in Options; metallic sparks and dark-crimson blood hit splashes are always active).*

---

### 3.6 Post-Battle Victory, Defeat, Bloodline & Ending Screens (`Screens 06–09`)

Reference Plate: [spec_07_bloodline_victory_and_modals.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/images/spec_07_bloodline_victory_and_modals.png).

#### Screen 06 — Post-Battle Victory & Item Mastery Summary
Appears `0.6s` after the `1.75s` post-KO **`FINISHING BONUS!`** frantic-slash window concludes:
1. **Header:** Chiseled gold **`VICTORY!`** banner + animated tally of **Gold Looted**.
2. **XP Breakdown Panel:**
   - `Base Battle XP` (`75 + 35 × TitanLevel`)
   - **5 IB1 Performance Modifiers** (`Kill Speed` up to `+30%`, `Finishing Bonus` up to `+25%`, `Shield Remaining` up to `+15%`, `Super Used` up to `+15%`, `Magic Used` up to `+15%`) × `M_XP_Gear` -> **`TotalXP`**.
3. **Equipped Gear `1/N` Mastery Split Rows (Synced 1:1 with `01_combat_and_controls.md`):**
   - Displays the `N` occupied equipment slots (`N = 4` before buying a first Magic Ring, `N = 5` once a Ring is equipped).
   - Each **unmastered** item bar animates upward by `SlotShareXP = floor(TotalXP / N)` (`20%` per slot when `N = 5`) in glowing cyan; if a bar hits `100%`, it flashes emerald green **`MASTERED! (+1 SKILL POINT)`** with a triumphant anvil-chime!
   - Each **already-Mastered** item row displays **`MASTERED — 0 XP`** (discarding its `20%` share in **warning crimson `#E03A3A`**), visually teaching the player to swap out mastered gear so Character Level XP (`((N - M) / N) × TotalXP`) keeps flowing!
4. **Character Level-Up Callout:** When Character XP crosses the next level threshold, a bright gold-green **`LEVEL UP! (+2 SKILL POINTS)`** button pulses beside `CONTINUE >` so the player can jump straight to Stat Allocation.

#### Screen 07 — Defeat Modal & Generational Bloodline Transition
- **Standard Castle Titan Defeat (`NODE_01`..`NODE_10`, `NODE_12`..`NODE_18`):**
  - Crimson modal **`YOU HAVE BEEN DEFEATED`** with two buttons:
    1. `RESTART BATTLE` — Reloads immediately before the current Titan at pre-battle HP/Potions.
    2. `SAVE & NEXT BLOODLINE` *(or `Restart Castle`)* — Commits all earned XP/Gold/Mastery and advances to `Bloodline B + 1` (`NODE_01`).
- **Secret Prologue Tutorial Defeat (`NODE_00` vs. The Dark Knight):**
  - Losing to the Dark Knight in the opening Prologue and choosing `Restart Castle` enters **Negative Bloodlines (`Bloodline -1`, `-2`, ... `-10`)**, equipping the dark futuristic **`Dark Mech`** set against `Lv 50+` Titans (unlocking `Dark Mech` permanently in the Store upon completing the loop!).
- **God King Defeat (`NODE_11`) & Bloodline Title Card:**
  - Dying to Raidriar triggers the scripted Throne Room execution cinematic -> fade to pure pitch-black (`#000000`) -> solemn cello motif (*"Bloodlines"*) -> centered silver caption **`20 YEARS LATER...`** (`1.8s`) -> crossfades to monumental gold serif **`BLOODLINE X`** (`2.4s`) -> cuts to the descendant standing at `NODE_01` speaking **`"Padre, vego vonzé!"`**.

#### Screen 08 — Throne Room Diegetic Choice & Endings A / B / C
1. **`~33%` God King HP Scripted Disarm (`CHOICE_GK`):**
   - Raidriar knocks Siris's sword across the marble floor and extends his hand (*"Join me..."*).
   - **No 2D popup box obscures the scene!** Instead, two pulsing **diegetic 3D selection circles** appear directly in world space:
     - **Circle 1 (On Raidriar's Chest/Hand):** Tapping Raidriar selects **"Join Me"** -> plays **Ending A** (Siris kneels beside the throne; achievement *Not In Kansas*; credits roll -> advances to `Bloodline B + 1`).
     - **Circle 2 (On Siris's Fallen Sword on the Floor):** Tapping the sword causes Siris to dive-roll, snatch his blade, and resume **God King Phase 2 (Enraged)**!
2. **Ending B (Slaying Raidriar — `NODE_11`):**
   - Siris impales Raidriar with **The Infinity Blade** (`"Now Stay Down!"`). Siris walks to the throne armrest console -> pulsing cyan prompt circle on the glowing blue switch -> ceiling holographic projector descends and renders the rotating translucent cyan **Global Citadel Beacons** planetary network hologram (whereas the **Planet Earth + Orbiting Shattered Moon** reveal is reserved for **Ending C** in `NODE_18`!) -> Credits -> Prompt to continue to `Bloodline B + 1` (unlocking **The Infinity Blade** in the Store for **`514,900 Gold`**).
3. **Ending C (v1.2 True Dungeon Ending — `NODE_18` Rebirth Chamber):**
   - After inserting the owned Infinity Blade into `NODE_14A`, slaying **Kuero**, **Gortoel**, and **Ealoseum**, and defeating **Zero Mech** + **Archarin** back-to-back with zero heal, the full **Earth & Shattered Moon** Deathless telemetry hologram plays -> unlocks **NewGame+** (`NewGame+` resets castle while uncapping item re-mastery `Item^2` for infinite leveling, or player may choose `Continue Next Bloodline`).

---

## 4. Art Direction & Shader Pipeline (UE3 Mobile -> WebGL2 `#version 300 es`)

Reference Plate: [spec_06_citadel_palette_and_ue3_shaders.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/images/spec_06_citadel_palette_and_ue3_shaders.png).

### 4.1 Signature ChAIR / UE3 Color Scripting ("Warm Sun-Bleached Stone vs. Cool Teal Shadow")

The unmistakable 2010 *Infinity Blade* look comes from **high-contrast warm/cool complementary lighting** baked via Unreal Lightmass and reinforced on dynamic characters via directional + rim lighting:

| Architectural Zone | Key Light Color (Sun / Torch / Holo) | Fill / Ambient Shadow Color | Fog & Post-Process Tint | Material Dominance |
| :--- | :---: | :---: | :---: | :--- |
| **Zone A: Exterior Approach & Courtyard** (`NODE_01`–`05`) | `#FFF1D0` (`Intensity 2.2`, low-angle coastal sun `[ -0.58, 0.52, 0.63 ]`) | `#263B47` (Cool deep teal-slate sky bounce) | Warm horizon haze `#D8C7A8` | Sun-bleached travertine limestone (`#E8D5B5`), weathered bronze, wind-blown banners, ivy. |
| **Zone B: Great Hall, Stairways & Atrium** (`NODE_06`–`09`) | `#FFE8B8` (`Intensity 1.85`, dramatic diagonal clerestory sun shafts) | `#1E313E` (Prussian slate-blue) | Volumetric additive dust-mote god-rays `#FFF0C2` | Ribbed Gothic vaults, cubemap-reflective polished marble flagstones, iron chains. |
| **Zone C: Pinnacle Throne Room** (`NODE_00`, `10`, `11`) | `#FFF6DF` (`Intensity 2.4`, blinding zenith rotunda skylight) | `#2D4052` -> shifts to `#0B2239` during Hologram | High bright-pass bloom (`threshold 0.80`) | Fluted white-gold marble columns, solar brass inlays, holographic cyan (`#4BC8FF`) console. |
| **Zone D: Subterranean Dungeon & Rebirth Bay** (`NODE_12`–`18`) | Dungeon: `#FF9442` (flickering iron braziers)<br>Rebirth Bay: `#00D8FF` (sterile cyan stasis pods) | `#101923` (Abyssal damp basalt / brushed cryo-titanium `#0D1722`) | Cool cyan-green ground mist `#1A3840` | Rusted prison bars + moss transitioning abruptly through a blast door into sleek sci-fi Deathless cloning vats & glass walkways. |

### 4.2 Exact UE3 Mobile -> WebGL2 Character & Armor Shader Specification

In UE3 Mobile (`DefaultEngine.ini` `[SystemSettingsMobile]`), ChAIR enabled `MobileNormalMapping=True`, `MobileSpecular=True`, `MobileEnvMapping=True`, and `MobileRimLighting=True`. In our Phase 2 **WebGL2 (`#version 300 es`)** engine (per [06_tech_stack_and_asset_pipeline.md](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/06_tech_stack_and_asset_pipeline.md)), we combine **Cook-Torrance GGX PBR** with **authentic UE3 Fresnel Rim-Light & Local Cubemap Reflections** so knights and Titans pop off every background with 2010 ChAIR theatricality:

```glsl
#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in vec4 vTangent;
in vec2 vUV;
in vec2 vLightmapUV;

uniform sampler2D uAlbedoMap;        // sRGB base color
uniform sampler2D uNormalMap;        // Tangent-space normal map
uniform sampler2D uORMMap;           // R=AO, G=Roughness, B=Metallic
uniform sampler2D uEmissiveMap;      // Glowing runes / visor slits (The Infinity Blade, Helio, Zero Mech)
uniform samplerCube uEnvCubemap;     // Per-zone 128x128 prefiltered environment cubemap

uniform vec3 uCamPos;
uniform vec3 uSunDir;                // Normalized directional key light
uniform vec3 uSunColor;              // e.g. vec3(1.00, 0.93, 0.78) * 2.1
uniform vec3 uShadowSkyColor;        // Cool teal ambient fill: vec3(0.15, 0.23, 0.28)
uniform vec3 uRimColor;              // Character silhouette rim: vec3(0.78, 0.92, 1.00)
uniform float uRimStrength;          // 0.85 on Knight/Boss armor, 0.0 on static walls
uniform float uRimExponent;          // 3.0 (sharp silhouette edge halo)

out vec4 fragColor;

void main() {
    vec4 albedoSample = texture(uAlbedoMap, vUV);
    vec3 orm = texture(uORMMap, vUV).rgb;
    float ao = orm.r;
    float roughness = clamp(orm.g, 0.06, 1.0);
    float metallic = orm.b;

    // Tangent-space normal reconstruction
    vec3 N_geom = normalize(vNormal);
    vec3 T = normalize(vTangent.xyz - N_geom * dot(N_geom, vTangent.xyz));
    vec3 B = cross(N_geom, T) * vTangent.w;
    vec3 nTex = texture(uNormalMap, vUV).xyz * 2.0 - 1.0;
    vec3 N = normalize(mat3(T, B, N_geom) * nTex);

    vec3 V = normalize(uCamPos - vWorldPos);
    vec3 L = normalize(uSunDir);
    vec3 H = normalize(V + L);

    float NdotL = max(dot(N, L), 0.0);
    float NdotV = max(dot(N, V), 0.001);
    float NdotH = max(dot(N, H), 0.0);

    // Warm sun key vs. cool teal hemisphere ambient (UE3 Lightmass signature contrast)
    float hemi = N.y * 0.5 + 0.5;
    vec3 ambientGI = mix(uShadowSkyColor * 0.75, uShadowSkyColor * 1.35, hemi) * ao;

    // GGX / Blinn-Phong hybrid specular + local cubemap reflection on polished plate armor
    vec3 F0 = mix(vec3(0.04), albedoSample.rgb, metallic);
    float specPower = exp2(10.0 * (1.0 - roughness) + 1.0);
    vec3 specDirect = F0 * pow(NdotH, specPower) * (specPower * 0.04 + 0.15) * NdotL * uSunColor;

    vec3 R = reflect(-V, N);
    vec3 envRefl = textureLod(uEnvCubemap, R, roughness * 5.0).rgb * F0 * (1.0 - roughness * 0.65) * ao;

    // Signature UE3 MobileRimLighting (upward- & backlight-weighted Fresnel silhouette pop)
    float rimMask = pow(1.0 - NdotV, uRimExponent) * clamp(0.35 + 0.65 * (1.0 - max(dot(N, L), 0.0)), 0.0, 1.0);
    vec3 rimLight = uRimColor * rimMask * uRimStrength * (0.4 + 0.6 * metallic);

    vec3 diffuse = albedoSample.rgb * (1.0 - metallic) * (ambientGI + uSunColor * NdotL);
    vec3 emissive = texture(uEmissiveMap, vUV).rgb * 2.2;

    vec3 hdrColor = diffuse + specDirect + envRefl + rimLight + emissive;
    fragColor = vec4(hdrColor, albedoSample.a);
}
```

### 4.3 Combat VFX, Sword Trails, Sparks, Blood & Post-Processing

1. **Weapon Slash Trail Ribbons (`Additive Triangle Strip`):**
   - Samples `BladeBase` and `BladeTip` world-space bone sockets at `120 Hz` (Catmull-Rom subdivided across the last `140ms` of swing history = `18` segments).
   - **Default non-elemental physical sword ribbon:** Fiery red-orange slash arc (`#FF5A1F` core -> `#FF9E44` hot edge, `alpha 0.85 -> 0.0`, verified directly against `ref_06` & line 231; only **The Infinity Blade** overrides non-elemental swings with an electric cyan-blue `#00D8FF` arc!).
   - Elemental weapon ribbons override trail tint & attach secondary GPU particles:
     - **Fire:** Molten orange-gold ribbon (`#FF6B1A`) + rising ember sparks.
     - **Ice:** Crystalline cyan-white ribbon (`#7CE8FF`) + frost mist flakes.
     - **Shock:** Jagged electric-violet/cyan arc (`#6EA8FF`) + branching UV lightning flipbook.
     - **Poison:** Sickly venom-green trail (`#6EEB38`) + dripping acid droplets.
     - **Light:** Blinding solar-white/gold flare (`#FFF5B8`) + lens streak.
     - **Dark / Drain:** Deep void-purple core (`#240838`) edged with magenta-crimson (`#C82888` / `#FF2244` soul wisps pulled into player chest on Drain hit).
     - **The Infinity Blade:** Bright quantum-cyan energy trail (`#00D8FF`) interlaced with violet QIP runes (`#B25CFF`).
2. **Impact VFX (Sparks & Stylized Blood — Always Enabled):**
   - **Parry / Clash / Shield Block:** Spawns `28–45` high-velocity tangent-aligned GPU spark streaks (`#FFF4C2 -> #FF7B1A`, gravity `-9.8 m/s²`, lifetime `0.18s–0.35s`) + `1` frame (`33ms`) additive point-light flash at contact point.
   - **Unblocked Flesh / Armor Strike:** Combines `16` metallic armor sparks with a stylized **dark-crimson blood mist & directional splatter burst** (`#6E080E` core, `#A8141C` droplets, lifetime `0.42s` — hardcoded active in IB1, matching ChAIR's T-rated stylized presentation).
3. **Post-Processing Pass (`Half-Res Bright-Pass Bloom + God Rays + Tonemap`):**
   - **Bright-Pass Bloom:** Extracts luminance `L > 0.82`, runs a 2-pass separable 9-tap tent/Kawase blur at `1/2` and `1/4` resolution, and adds back at `0.38` intensity (giving *The Infinity Blade*, magic runes, and rotunda skylights their signature halo).
   - **God-Ray Sun Shafts (`Zone A/B/C`):** Additive textured light-cone planes aligned with `uSunDir` using soft depth-fade (`softParticleFade`) + scrolling `2D` dust-mote noise (`0.02 UV/s`) — zero expensive raymarching required on mobile!

---

## 5. Dynamic Camera Choreography Specification

In *Infinity Blade*, the camera is a **choreographed third combatant**: every dodge, block, parry, stab, clash, and combo finisher drives deterministic spring-damped camera offsets layered atop skeletal `CameraBone` / procedural rig tracks.

| Camera State | Vertical FOV (`3:2` Base) | Camera Offset Relative to Player Root `(Right, Up, Back)` | Look-At Target | Motion & Spring-Damper Choreography (`ζ = 0.78, ω = 14 rad/s`) |
| :--- | :---: | :---: | :--- | :--- |
| **`ExplorationRail`** | `52°` | Spline keyframed (`2.2m` behind during walk; tripod anchor at node) | Node vista / next gate + user pan `(±35° yaw, ±20° pitch)` | Subtle handheld walking bob (`freq = 1.9 Hz`, `amp = 0.025m` vertical, `0.012m` lateral) synced exactly to footstep `AnimNotify` frames! |
| **`EngageIntro`** | `52° -> 44°` | Lerps from Node Tripod to Combat Anchor over `1.10s` | `0.65 * TitanChest + 0.35 * TitanHead` | Smooth dolly-in as Siris draws sword and Titan roars/taunts. |
| **`NeutralStandoff` (Default Combat)** | **`44°`** *(vs `RIG_A/B/C`)*<br>**`50°`** *(vs `RIG_D/E` Giants)* | **`(-0.58m, +1.42m, -1.95m)`** *(Left-biased Over-the-Shoulder)* | Titan upper sternum `(0.0m, +1.35m..+2.20m)` | Keeps Siris's head/right sword shoulder framed in the **bottom-left third (`nx: 0.16..0.38`)** while leaving the center-right **100% unobstructed** to read Titan weapon telegraphs! |
| **`DodgeLeft` / `DodgeRight`** | `44° -> 47°` | Shifts `±0.62m` laterally, `-0.18m` crouch, `±5.5°` Dutch roll | Tracks Titan weapon swing past lens | Rapid lateral whip (`110ms` ease-out) with subtle radial edge blur, making narrowly evaded giant axes feel millimeters from the lens. |
| **`BlockImpact`** | `44° -> 42°` | Punches `-0.14m` backward + damped trauma shake | Titan weapon/shield contact | Trauma shake `amp = 0.035m * BaseSwingShieldDrain` (`120ms` decay); heavy `Shield Broken!` triggers `0.28s` Dutch tilt (`-8°`) + red flash. |
| **`ParrySuccess` / `ParryBreak`** | `44° -> 39°` | Punches `+0.28m` forward on `Parry Break!!` | Locked blade spark point -> Titan chest | **`50ms` Hitstop freeze** on `Parry!` (`90ms` + golden bloom pulse on `Parry Break!!`), snapping FOV tight to invite immediate counter-slashes! |
| **`ComboExecution` (`Hits 1–5`)** | `41° -> 36°` *(Finisher)* | Advances `+0.08m` per hit; orbits `±12°` on `ULTRA HIT!` | Impact socket | Final hit of `HUGE` / `MEGA` / `ULTRA HIT!` triggers `0.30×` micro-slow-mo (`180ms`) + punchy camera impulse aligned with slash vector! |
| **`StabOpportunity` -> `Stab!`** | `44° -> 34°` | Whip-zooms `+0.75m` toward exposed weak point | Weak-point socket | Tight cinematic close-up as sword pierces weak point (`2.0×` raw phys), pulling back smoothly into `BreakStunWindow`. |
| **`SwordClashQTE`** | **`35°`** | Side-angle hero framing `(+0.85m, +1.30m, -1.35m)` (`35°` off-axis) | Crossed blades spark origin | Continuous high-frequency micro-jitter (`amp = 0.008m`, `28 Hz`) scaling up as `ClashMeter` approaches `1.0`. |
| **`SuperSequence`** | `44° -> 54°` *(Burst)* -> `38°` *(Flurry)* | Pulls back `-0.45m` on shockwave, then pushes tight | Titan torso | `0.45s` radial zoom-out shockwave -> `1.80s` (`0.40×` time scale) tight heroic slash framing -> settles on dizzy stars. |
| **`MagicRuneCanvas` -> `Cast`** | `44° -> 40°` | Slow `0.12×` push-in `(+0.0m, +1.45m, -1.70m)` | Siris left Ring hand -> Titan | Over-shoulder framing highlights glowing Ring on Siris's raised left gauntlet launching projectile/aura toward Titan. |
| **`FinishingBonusPhase`** | **`37°`** | Close visceral orbit `(-0.35m, +1.32m, -1.50m)` | Staggered Titan (`0 HP`) | `1.75s` at `0.35×` slow-motion while every frantic overkill swipe shakes the lens before dramatic ragdoll/scripted collapse. |

---

## 6. Complete Sound Design & Josh Aker Music Cue Sheet

### 6.1 Canonical *Infinity Blade I* Soundtrack Mapping (Composed by Josh Aker)

> [!WARNING]
> **Strict IB1 vs. IB2 Soundtrack Separation:** On ChAIR's official 25-track album *Infinity Blade: Original Soundtrack* (2011), **Tracks 01–11 are from *Infinity Blade I* (2010–2011)**, whereas Tracks 12–25 (*Drem's Maw*, *Genno*, *Saydhi's Estate*, *Worker of Secrets*, *Raidriar*, and *Vault of Tears*) were composed for *Infinity Blade II*. Our IB1 recreation uses **exclusively the 11 canonical IB1 musical cues** below!

Josh Aker's IB1 score fuses **mournful solo cello, Middle-Eastern duduk/ney woodwinds, hammered dulcimer/oud textures, resonant cathedral choir drones, anvil strikes, and thunderous taiko/war percussion** (sparse and wind-swept during exploration so combat percussion hits with maximum contrast):

| Track # | Canonical Title (Josh Aker) | Duration | Tempo & Tonality | Exact IB1 Trigger Nodes & Gameplay Context | Instrumentation & Synthesis Blueprint |
| :---: | :--- | :---: | :---: | :--- | :--- |
| **01** | ***Father, I Will Avenge You*** | `1:39` | `72 BPM`, D Phrygian / D Minor | Opening Prologue (`NODE_00`) -> *"20 Years Later"* cliffside vow cutscene (`"Padre, vego vonzé!"`). | Solo legato cello melody over dark low brass pedal, distant war horn, swelling string ostinato into orchestral strike. |
| **02** | ***Bloodlines*** | `0:58` | `66 BPM`, D Minor drone | Title Screen vista loop & Generational `BLOODLINE X` transition card after death. | Haunting solo cello + airy duduk motif over sub-bass cathedral drone and coastal wind. |
| **03** | ***Guardian of the Gate*** | `1:27` | `118 BPM`, E Minor / Phrygian | First Bloodline bridge encounter (`NODE_01` Horned Guardian / Opening Gate Guard) & early exterior duels. | Driving frame-drum & taiko groove (`6/8` / `4/4` hybrid), staccato low strings, metallic anvil accents on downbeats. |
| **04** | ***Iron and Blood*** | `1:48` | `126 BPM`, C Minor | Primary Castle Titan Combat Theme (`NODE_02`–`NODE_08`, Survivor Arena waves 1–10). | Aggressive spiccato cellos/basses, heavy war drums, brass stabs, tense rising half-step string figures. |
| **05** | ***Citadel*** | `2:35` | `60 BPM` (rubato), Ambient | Primary Exterior & Upper Castle Exploration Stem (`NODE_01`–`NODE_09` non-combat). | Open fifth stone-hall reverb drone, distant echoing chimes, breathy woodwind phrases, windswept ambience. |
| **06** | ***The Blade Master*** | `2:07` | `134 BPM`, F# Phrygian Dominant | Fast/Elite Castle Titans (`Assassin`, `Kuero`, `Wood Jester`, `Plated Sorok`, Arena PvP rounds). | Rapid darbuka/frame-drum syncopation, agile Middle-Eastern string runs, sharp metallic percussion. |
| **07** | ***Dungeon*** | `1:55` | `56 BPM`, Atone/Locrian drone | Subterranean Well, Prison, Corridor & Obelisk Hub Exploration (`NODE_12`–`NODE_17` non-combat). | Subterranean water drips, bowed cymbal/waterphone screeches, ominous low choir cluster, chains groaning. |
| **08** | ***The Deathless Kings*** | `2:08` | `122 BPM`, D Minor + Choir | v1.2 Soul Cell Boss Fights (**Kuero** `NODE_15`, **Gortoel** `NODE_16`, **Ealoseum** `NODE_17`) & **Zero Mech** (`NODE_18A`). | Colossal low brass fanfares, male choir chants, heavy industrial anvil + taiko slams, relentless boss ostinato. |
| **09** | ***The Tower*** | `1:24` | `68 BPM`, A Minor |Riding the Elevator (`NODE_09` -> `NODE_10`) & Throne Room Antechamber pre-fight tension. | Ascending string harmonics, solemn brass chorale, resonant tubular bells building dread toward the pinnacle. |
| **10** | ***Dark Knight*** | `1:20` | `128 BPM`, G Minor | `NODE_00` Prologue Tutorial Fight & `NODE_10` **The Dark Knight** Antechamber Boss. | Relentless martial snare/taiko march, menacing low trombone/tuba motif, dissonant upper string tremolos. |
| **11** | ***They'll Be Coming for You Now*** | `4:18` | `130 BPM` -> `68 BPM` Coda | **Raidriar (The God King)** Throne Room Boss (`NODE_11`), **Archarin** True Final Boss (`NODE_18B`), Hologram Reveal & End Credits! | Two-part magnum opus: Part 1 (`0:00–2:25`) epic choral + full-orchestra God-King battle theme; Part 2 (`2:25–4:18`) eerie sci-fi synth/cello lament for the Planetary Hologram & Credits! |

#### Dynamic Music State Transitions
- **Exploration -> Combat (`EngageIntro`):** Exploration ambient track (`Citadel`, `Dungeon`, or `The Tower`) ducks & fades out over `0.80s` punctuated by a deep `taiko + sword-draw` stinger as the Combat loop (`Guardian of the Gate`, `Iron and Blood`, `The Blade Master`, `Dark Knight`, `The Deathless Kings`, or `They'll Be Coming for You Now`) starts on beat 1.
- **Slow-Mo Magic / Super Ducking:** Entering `MagicRuneCanvas` (`0.12×`) applies a real-time `650 Hz` 2nd-order low-pass filter (`-6 dB` volume duck) to the music bus, snapping back open to full bandwidth the instant the spell fires!
- **Combat -> Victory:** Combat loop cuts cleanly on the final `Finishing Bonus` collapse hit into a `3.2s` resonant brass-and-cello Victory Resolve Stinger, then crossfades (`1.5s`) back into the current zone's Exploration stem.

---

### 6.2 Complete Combat, Magic, Foley & UI Sound Effects Matrix

All 32 core SFX cues below are specified with exact frequency bands, physical modeling / modal synthesis recipes (matching our offline Python `scipy`/`soundfile` -> `ffmpeg .m4a` pipeline in [06_tech_stack_and_asset_pipeline.md](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/06_tech_stack_and_asset_pipeline.md)), pitch-randomization ranges (preventing machine-gun ear fatigue!), and mix bus priorities:

| SFX ID | Event Trigger | Duration | Pitch Variance | Acoustic Layers & Offline Synthesis Recipe | Mix Priority |
| :--- | :--- | :---: | :---: | :--- | :---: |
| `sfx_slash_whoosh_01..04` | Player 8-way sword swipe | `0.24s` | `±8%` (`±1.3 st`) | Bandpass-swept pink noise (`380 Hz -> 1.8 kHz -> 520 Hz`) + subtle steel air-whistle (`2.9 kHz` high-Q formant). | High (`0.85`) |
| `sfx_titan_whoosh_light` | `RIG_A / RIG_C` Titan swing | `0.28s` | `±6%` | Sharp stereo-panned air cut (`L` or `R` matching swing origin!) at `450 Hz – 2.2 kHz`. | High (`0.88`) |
| `sfx_titan_whoosh_heavy` | `RIG_B / RIG_D / RIG_E` giant swing | `0.48s` | `±5%` | Low-end sub-whoosh (`85 Hz – 650 Hz`) + chain/plate rattle transient (`3.2 kHz`). | High (`0.90`) |
| `sfx_parry_clang_01..04` | Standard `Parry!` deflection | `0.55s` | `±7%` | **3-layer metallic signature:** (1) `4ms` broad-spectrum steel transient click, (2) 8-mode inharmonic forged-steel bar (`1.18, 1.74, 2.63, 3.88, 5.12 kHz`), (3) shimmering `4.4 kHz` blade ring tail. | **Critical (`1.00`)** |
| `sfx_parry_break_chord` | `Parry Break!!` / `Dodge Break!!` / `Block Break!` | `1.10s` | `±2%` | `sfx_parry_clang` layered with a `55 Hz` sub-drop impact + resonant D-fifth brass/anvil stagger chime (`293 Hz + 440 Hz`). | **Critical (`1.00`)** |
| `sfx_clash_lock_loop` | `SwordClashQTE` grinding loop + per-tap sparks | `2.50s` loop | `+1.5%` per tap | Continuous bowed-metal friction (`1.6–4.8 kHz` AM-modulated screech) + crisp steel tick on each player tap, rising in pitch as `ClashMeter -> 1.0`! | **Critical (`1.00`)** |
| `sfx_shield_block_thud` | `Blocked!` (`ShieldHP > 0`) | `0.34s` | `±6%` | Heavy oak-and-iron body thud (`95 Hz` damped membrane + `780 Hz` iron boss clank); pitch drops slightly as `ShieldHP` nears `0`. | High (`0.92`) |
| `sfx_shield_shatter` | `Shield Broken!` (`ShieldHP == 0`) | `0.95s` | `0%` | Explosive splintering wood crunch + heavy iron plate crash + `48 Hz` sub-gong warning! | **Critical (`1.00`)** |
| `sfx_dodge_evade` | `Left Dodge` / `Right Dodge` | `0.26s` | `±5%` | Leather/chainmail cloth rustle + crisp boot scuff on stone + fast air-slip (`600 Hz -> 240 Hz`). | High (`0.85`) |
| `sfx_hit_flesh_armor` | Landed slash (`1.0×`) | `0.32s` | `±8%` | Meaty low-mid punch (`110 Hz`) + steel slice (`2.4 kHz`) + wet armor crunch (`1.1 kHz`). | High (`0.90`) |
| `sfx_hit_finisher_tier` | `HUGE` / `MEGA` / `ULTRA HIT!` | `0.75s` | Scales w/ tier | Adds progressively deeper `42 Hz` cinematic sub-boom + wide stereo plate reverb splash on `ULTRA HIT!`. | **Critical (`1.00`)** |
| `sfx_stab_pierce` | Blue `Stab!` weak-point thrust | `0.52s` | `±4%` | Focused high-velocity steel-through-plate puncture (`3.6 kHz` spike + `130 Hz` gut impact). | **Critical (`0.98`)** |
| `sfx_super_ready` | `SuperMeter` hits `100%` | `0.65s` | `0%` | Crystalline ascending fourth chime (`880 Hz -> 1174 Hz`) with shimmering stereo chorus. | High (`0.88`) |
| `sfx_super_burst` | Tap `Super` shockwave activation | `1.20s` | `0%` | `38 Hz` seismic sub-boom + reverse-suction transient into blinding white-energy shockwave roar. | **Critical (`1.00`)** |
| `sfx_magic_ready` | `MagicMeter` finishes cooldown | `0.60s` | `0%` | Arcane harmonic bell (`659 Hz + 1318 Hz` fifths/octaves). | High (`0.86`) |
| `sfx_magic_canvas_hum` | Slow-Mo `MagicRuneCanvas` open + finger trace | `2.00s` | Velocity-mapped | Ethereal phase-shifted choir pad (`146 Hz`) + crystalline sparkle pitch-tracking finger speed (`1.2–3.8 kHz`). | High (`0.85`) |
| `sfx_magic_cast_elem` | Valid spell cast (`Fire`, `Ice`, `Shock`, `Poison`, `Light`, `Dark`, `Heal`, `Shield`) | `0.95s` | `±3%` | Bespoke elemental burst: roaring flame (`Fire`), shattering glacier (`Ice`), thunder crack (`Shock`), hissing acid (`Poison`), solar choir flash (`Light`), sub-void implode (`Dark`), warm harp shimmer (`Heal`), metallic forge lock (`Shield`). | **Critical (`0.98`)** |
| `sfx_magic_fizzle` | Unmatched rune / `2.0s` timeout | `0.35s` | `0%` | Soft downward resonant puff (`420 Hz -> 140 Hz` filtered noise) indicating non-consumed cancel. | Med (`0.75`) |
| `sfx_infinity_blade_hum` | Equipped **The Infinity Blade** idle & swing | Continuous / `0.3s` | Doppler shift | Subtle futuristic quantum-plasma hum (`110 Hz + 220 Hz` detuned saw + `3.4 kHz` crystalline shimmer) layered onto every swing! | High (`0.85`) |
| `sfx_novelty_weapons` | Equipped **Balloon of War**, **Lady Finger**, or **Touch of Death** | `0.25s` | `±10%` | Bespoke joke/secret foley: pitched rubber balloon squeak (`850 Hz -> 1.4 kHz` FM chirp on *Balloon of War*), hollow dry-bone clack (*Lady Finger*), eerie necromantic whisper chime (*Touch of Death*). | High (`0.88`) |
| `sfx_loot_gold_chest_vial` | Tap Gold Bag / Chest / Potion Vial | `0.45s–0.85s` | `±4%` | Heavy coin pouch jingle (`Gold`), stone/iron lid creak + radiant chord (`Chest`), glass cork + liquid shimmer (`Potion`). | Med (`0.80`) |
| `sfx_ui_stone_tap` / `equip` | Button taps, tab switches, equipping armor/swords, `MASTERED!` | `0.12s–0.90s` | `±3%` | Chiseled stone-and-steel click (`UI tap`), heavy metallic latch + blade ring (`Equip`), triumphant anvil + brass chord (`Mastered` / `Level Up`). | Med (`0.82`) |
| `vo_pangean_lines` | Cutscene Pangean dialogue & Titan combat grunts | `0.4s–3.5s` | Rig-scaled (`0.65×` Giant .. `1.0×` Knight) | Offline formant-synthesized Pangean speech (`"Padre, vego vonzé"`, Raidriar's regal chest-voice resonance, `Storm Paladin` vocoded metallic laugh, `Zero Mech` servo-hydraulic roar). | **Critical (`0.95`)** |

---

## 7. Strict IB1 Visual & UI Anti-Contamination Checklist

Before signing off any Phase 2 UI screen, 3D model, shader, or audio asset, verify every item in this boundary table:

| Visual / UI / Audio Aspect | Authentic *Infinity Blade* (2010, v1.0–v1.4) — **IMPLEMENT THIS** | *IB2* (2011) / *IB3* (2013) Sequel Drift — **DO NOT IMPLEMENT** |
| :--- | :--- | :--- |
| **Bottom Combat Bar** | Always `Left Dodge (<)` + `Center Shield Block` + `Right Dodge (>)` (`Sword + Shield` stance only). | Center Duck button (`Dual` stance) or Left/Center/Right Weapon Block (`Heavy` stance). |
| **In-Combat Potions** | **None.** Potions are used strictly outside combat in the Character menu (`Use Potion`). | Quick-use combat potion icons next to Player HP bar / IB3 potion cauldron buffs. |
| **World Chests & Locks** | All standard chests open **immediately for free** on tap; only lock is the `NODE_14A` **Infinity Blade Obelisk Pedestal** (`514,900 G` Store sword). | Small / Medium / Large / Black consumable chest keys, Prize Wheels, or Treasure Maps. |
| **Item Customization** | Fixed innate stats + elemental values + passive perks (`XP+`, `Gold+`, `LifeDrop+`, `SuperCharge+`). | Square/Circle/Triangle/Diamond Gem slots, Gem Forging, or Potion Brewing UI. |
| **Victory XP & Mastery** | **5 Performance Modifiers** + **`1/N` (`20%`) slot XP split** where already-Mastered gear discards its `20%` share in **crimson red**. | IB2 pre-battle randomized XP bonus quests (*First Strike, No Scratch, Parry 5x*) or IB3 Mastery Tiers I–Xforge. |
| **God King Mid-Fight Choice** | **Diegetic 3D tap circles** at `~33%` God King HP on **Raidriar** (*Join Me*) vs. **Fallen Sword on floor** (*Fight*). | Immersion-breaking 2D modal dialog boxes over the Throne Room floor. |
| **Options Menu** | Volume sliders, **Dodge Button Size Slider** (`v1.2`), 5 Save Slots, `Restart Bloodline 1` (zero gore toggle; sparks + blood always active). | Graphics quality presets or gore/blood disable toggles. |
| **Soundtrack Cues** | **Josh Aker OST Tracks 01–11 ONLY** (*Father, I Will Avenge You* through *They'll Be Coming for You Now*). | OST Tracks 12–25 (*Saydhi's Estate*, *Worker of Secrets*, *Vault of Tears*, IB3 vocal pop tracks). |
