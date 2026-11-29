# Cycle 01 Audit — Modular Gear, Socket Clearances, PBR Contrast & World Props (`iter_01_modular_gear_and_items.md`)

**Auditor**: `@items-magic`  
**Scope**: Read-only programmatic audit across all **`9`** Siris modular armors (`siris_arm_01..09.glb`), **`41`** helmets (`hlm_01..31.glb` + `hlm_09_a..j.glb`), **`57`** weapons (`wpn_01..54.glb` + `wpn_giant_{club,trunk,pillar}.glb`), **`29`** shields (`shd_01..29.glb`), **`23`** magic rings (`rng_01..23.glb`), and **`5`** world props (`prop_chest_wooden`, `prop_chest_ornate`, `prop_gold_bag`, `prop_potion_vial`, `prop_obelisk`) = **`164` `.glb` assets** & **`1,116` cross-equipment socket pairings** (`369` armor×helm + `486` armor×weapon + `261` armor×shield).  
**Disk Guardrail Check**: `159 GiB` free on `/System/Volumes/Data` (`>= 60 GB` floor satisfied).

---

## 1. Executive Summary of Quantitative Findings

| Matrix / Asset Group | Total Count / Pairings | Passing Baseline | Outliers Identified | Highest-Priority Issue Found |
| :--- | :---: | :---: | :---: | :--- |
| **Siris Modular Armors (`siris_arm_01..09`)** | `9` GLBs | `9/9` headless + socketed | `2` systemic | `arm_05..09` share identical `armored_paladin` silhouette (`21,729` tris) with tint-only variance; Exploration back-stow (`main.js`) clips `1.0–3.7 cm` into dorsal back plate |
| **Armor × Helmet Matrix (`9 × 41`)** | `369` pairings | `342/369` flush (`0` gap) | `3` helms (`27` pairings) | `hlm_23` (*Helio*) `yMin = -0.040m` sinks `3.6 cm` below `neck_01` & grazes front gorget; `hlm_09_h` (*Hallow*) `yMin = +0.0174m` sits `1.5 cm` high; `hlm_22` (*Oroku*) `baseR = 0.156m` shikoro grazes pauldrons |
| **Armor × Weapon Matrix (`9 × 54` + `3` Giant)** | `486` pairings + `3` | `0` blade-in-forearm | Systemic `+0.092m` offset + `6` mesh outliers | `WeaponMountR` (`fist_center + 0.092m`) places closed fist at weapon `y ∈ [-0.135, -0.049]`, leaving `12.5 cm` bare grip below crossguard (`y = +0.076m`); `wpn_20/26` knuckle loop offset; `wpn_giant_pillar` missing grip rings |
| **Armor × Shield Matrix (`9 × 29`)** | `261` pairings | `243/261` flush (`W<=0.53, H<=0.675`) | `2` shields (`18` pairings) | Deep-domed `shd_14` (*The Wall*, `curv=0.32`, `strapZ=+0.0003m`) & `shd_18` (*Patriot*, `strapZ=-0.0054m`) pull interior straps forward of `Z=0`, leaving a `1.6–2.1 cm` forearm air gap |
| **Magic Rings (`rng_01..23`)** | `23` GLBs | `22/23` high-detail (`~5k` tris) | `1` low-poly + PBR span | `rng_21` (*The Cog*) has only `584` tris (`9x` lower than peers); all 23 rings have narrow `rSpan = 0.16` (`Band 0.22` vs `Bezel 0.24`) |
| **World Props (`prop_*.glb`)** | `5` GLBs (+ missing Key) | `5/5` valid GLBs | `3` prop bugs + `1` missing | `prop_potion_vial` `crystal_glass` has `metallic = 0.88` (opaque chrome instead of dielectric glass); `prop_gold_bag` sinks `-1.36 cm` below `y=0`; `prop_chest_wooden` has `rSpan = 0.00` (`1` material) |

---

## 2. Detailed Socket & Clearance Audit (`9 × 41 × 54 × 29`)

### 2.1 Siris Socket Reference Table (`siris_arm_01..09.glb`)

| Armor IDs | Base `TRELLIS.2` Archetype | Tris | `neck_01.y` | `HeadMount` `(x, y, z)` |Armor `topY` | Front Gorget `relZ` | Dorsal Back `minZ` (`relChestZ`) | `WeaponMountR` `(x, y, z)` | `ShieldMountL` `(x, y, z)` |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `siris_arm_01, 03, 04` | `ashen_knight` | `22,701` | `1.5350` | `[+0.0021, 1.5388, -0.0444]` | `1.5850` | `+0.1377m` | `-0.2347m` (`-0.1905m`) | `[-0.5159, 1.0290, +0.1979]` | `[+0.5793, 1.1097, +0.0810]` |
| `siris_arm_02` | `skeletal_warrior` | `22,696` | `1.5261` | `[+0.0087, 1.5302, +0.0107]` | `1.5761` | `+0.0778m` | `-0.1614m` (`-0.1665m`) | `[-0.5673, 0.9319, +0.1265]` | `[+0.5599, 1.0287, +0.0100]` |
| `siris_arm_05..09` | `armored_paladin` | `21,729` | `1.5341` | `[-0.0039, 1.5379, +0.0052]` | `1.5841` | `+0.1288m` | `-0.2018m` (`-0.2174m`) | `[-0.5414, 0.8833, +0.1305]` | `[+0.5888, 1.0176, +0.0175]` |

### 2.2 Critical Finding A — Exploration `ChestMount` Back-Stow Clipping (`main.js:1029–1054`)
- **Measured Geometry**:
  - `ChestMount` sits at `[0, 1.3600, -0.0442]` on `arm_01/03/04` (`dorsalBackMinZ = -0.2347`, i.e. **`-0.1905m`** behind `ChestMount`) and `[0, 1.3404, +0.0156]` on `arm_05..09` (`dorsalBackMinZ = -0.2018`, i.e. **`-0.2174m`** behind `ChestMount`).
  - In `public/js/main.js` (`_setKnightGearStowedOnBack`):
    - **Weapon** is stowed at `localTranslations = [-0.14, 0.28, -0.18]` (`-0.1800m` behind `ChestMount`), which is **`1.05 cm` inside** `ashen_knight`'s spinal armor and **`3.74 cm` inside** `armored_paladin`'s spinal ridge!
    - **Shield** is stowed at `localTranslations = [0.02, 0.12, -0.23]` with `rotY(π)` (so interior straps reach `-0.23 + 0.024 = -0.206m`), clipping **`1.14 cm` inside** `armored_paladin`'s back plate!
- **Exact Fix Spec**:
  - Place stowed **Weapon** at `[-0.12, 0.26, -0.232]` (flush behind spinal plate, diagonal hilt above right shoulder at `-2.52 rad`) and stowed **Shield** at `[0.02, 0.11, -0.272]` (layered `4.0 cm` behind the stowed blade so the sword rests cleanly between Siris's back plate and his stowed shield, matching `step_356_shot_2_ib1_courtyard_337s.png` with `0.0 mm` interpenetration across all 9 armors!).

### 2.3 Critical Finding B — `WeaponMountR` Fist-to-Crossguard Offset (`12.5 cm` Choke Gap) & Weapon Outliers
- **Measured Geometry**:
  - `build_characters.py:1123` computes `orig_wpn = fist_center_r + y_wpn * 0.092`, placing Siris's closed `8.5 cm` fist around weapon-local **`y ∈ [-0.135m, -0.049m]`**.
  - Meanwhile, `build_weapons.py` (`build_sculpted_hilt`) places the 18-rib leather grip across `y ∈ [-0.168m, +0.074m]` and the **crossguard base at `y = +0.076m`** (`wpn_43` keyhole ring bottom at `y = +0.051m`).
  - Result: Siris grips every sword near the pommel, leaving **`12.5 cm` (`y = -0.049m .. +0.076m`) of empty handle** between his index finger and the crossguard!
  - Furthermore, on **`wpn_20` (*Needle*)** and **`wpn_26` (*Sabre*)**, the basket/finger-loop guard (`xMax = +0.111m` at `y = +0.022m`) floats above Siris's fist instead of enclosing his knuckles.
- **Weapon Mesh & PBR Outliers**:
  1. **`wpn_giant_pillar.glb`**: `gripR = [0.000, 0.000]` in `y ∈ [-0.06, +0.05]` because the `0.38m` handle cylinder has vertices only at `y = -0.29m` and `y = +0.09m`; add segmented iron shackle rings & leather grip wraps across `y ∈ [-0.24, +0.08]`.
  2. **`wpn_giant_trunk.glb`**: Single material (`TreeTrunkBark`, `rSpan = 0.00`, `mSpan = 0.00`); add rusted iron chain bindings & fractured pale heartwood splinter planes (`rSpan >= 0.45`).
  3. **`wpn_30.glb` (*Balloon of War*)**: `rSpan = 0.01`, `BalloonLatexMagenta` untextured; add translucent specular latex sheen contrast + tied rubber nozzle highlight.
  4. **`wpn_35.glb` (*Touch of Death*)**: `GodFingerStoneFlesh` & `GodFingerNail` untextured (`tex_set=None`); bind `env_vault_plaster` subtle micro-pore normal (`normal_scale = 0.14`) + ornate golden Deathless knuckle signet ring on the giant index finger.
- **Exact Fix Spec**:
  - Standardize weapon grip seating so crossguard base sits `2.0–2.8 cm` above Siris's index knuckle across all 54 weapons (either shifting `orig_wpn` in `build_characters.py` from `+0.092m` -> `+0.018m` OR shifting hilt/blade origin `-0.068m` along `-Y` in `build_weapons.py` while keeping `getWeaponBladeSegmentWorld` `[0.08, 0.08+len]` aligned — shifting `orig_wpn` to `fist_center_r + y_wpn * 0.018` in `build_characters.py` centers `fist_center_r` at weapon `y = -0.018m`, placing Siris's `8.5 cm` fist across `y ∈ [-0.060m, +0.025m]` right inside the 18-rib leather grip and right inside `wpn_20`/`wpn_26`'s knuckle-bow!).

### 2.4 Critical Finding C — `9 × 41` Helmet Gorget & Chin Clearance Outliers
- **Baseline**: `38 / 41` helmets have `yMin = +0.0020m`, `baseR ∈ [0.012m, 0.110m]`, `chinZ ∈ [0.111m, 0.124m]`, yielding **`+3.99 cm` to `+4.88 cm` dark-maille neck-plug overlap** (`0` floating neck gaps across all 9 armors!).
- **3 Specific Helmet Outliers**:
  1. **`hlm_23.glb` (*Helio Helm*)**: `yMin = -0.0400m` (`extY = 0.4405m`), sinking **`3.62 cm` below `neck_01`** (`y = 1.4988m` on `arm_01`), where its sharp V-chin (`z = +0.1173m`) grazes `ashen_knight`'s high front gorget (`relZ = +0.1377m`) on downward head pitch. **Fix**: Trim neck column base to `yMin = -0.004m` and raise chin apex to `y = +0.006m`.
  2. **`hlm_09_h.glb` (*Hallow* Jack-o'-Lantern)**: `yMin = +0.0174m` (`1.54 cm` higher than standard `+0.0020m`, reducing neck-plug margin to `2.45 cm` on `arm_02`). **Fix**: Add a scalloped iron/vine collar ring extending down to `y = +0.0020m`.
  3. **`hlm_22.glb` (*Oroku* Kabuto)**: `baseR_max = 0.1560m` at `y = +0.009m` (lowest shikoro neck-skirt lame grazes `arm_05..09` high pauldron/gorget rims during `±48°` combat head counter-yaw). **Fix**: Raise outer shikoro skirt sweep by `+0.014m` (`y = +0.023m` at outer edge) while keeping inner neck collar at `y = +0.0020m`.

### 2.5 Critical Finding D — `9 × 29` Shield Enarme Strap Contact Plane (`shd_14` & `shd_18`)
- **Baseline**: All `29 / 29` shields satisfy forearm silhouette bounds (`W ∈ [0.428m, 0.530m]`, `H ∈ [0.500m, 0.675m]`, `rSpan ∈ [0.58, 0.80]`).
- **2 Specific Shield Outliers**:
  1. **`shd_14.glb` (*The Wall*, `curvature = 0.32`)**: High dome curvature pulls `z_center_back` forward so the leather forearm straps end at **`strapZ = +0.0003m`** (leaving a `2.1 cm` air gap above the `Z = 0` vambrace contact plane).
  2. **`shd_18.glb` (*The Patriot*, `curvature = 0.24`)**: `strapZ = -0.0054m` (`1.6 cm` shallower than the `-0.022m` baseline).
- **Exact Fix Spec**:
  - In `build_shields_helms_rings.py` (`add_shield_interior_rig`), anchor the forearm cushion pad and both leather `enarme` straps directly to **`z_contact = 0.000m`** (`strap arch z ∈ [-0.028m, +0.002m]`) and extend the riveted iron strap-brackets forward in `+Z` to meet `z_center_back`, guaranteeing flush forearm strap contact regardless of shield dome depth!

---

## 3. Magic Rings (`23`) & World Props (`5` + Dungeon Key) Craft Audit

1. **`rng_21.glb` (*The Cog*)**: Currently `584` tris (box teeth on simple cylinder) vs `4,872–5,212` tris across the other 22 rings. **Fix**: Sculpt via FreeCAD OpenCASCADE B-Rep (`Part.makeCylinder` + boolean-cut inner bore, chamfered bevels, and 12 filleted involute gear teeth + recessed collet bezel -> `~4,200` tris).
2. **Ring Material Contrast (`rng_01..23.glb`)**: Currently `rSpan = 0.16` (`Band rough = 0.22` vs `Bezel rough = 0.24`). **Fix**: Split recessed band rune/filigree channels into darkened antique patina (`metallic = 0.65, roughness = 0.58`), keep outer signet shoulders mirror-burnished (`metallic = 0.96, roughness = 0.12`), and set brilliant-cut gemstones to crisp dielectric crystal (`metallic = 0.04, roughness = 0.04`), boosting `rSpan` from `0.16` -> **`0.54`**.
3. **World Props (`public/assets/models/props/` — owned by `@world-story` in `build_arenas.py`, documented here for cross-team handoff)**:
   - **`prop_potion_vial.glb`**: Change `crystal_glass` from `metallic = 0.88` -> `metallic = 0.04, roughness = 0.05` so the flask reads as dielectric glass over glowing ruby elixir (`potion_ruby_elixir`).
   - **`prop_gold_bag.glb`**: Translate vertices `+0.0136m` in `+Y` so `bmin.y = 0.0000m` (`0` floor clipping).
   - **`prop_chest_wooden.glb`**: Split iron bands, corner brackets, rivets, and lock hasp onto `forged_dark_iron` (`metallic = 0.88, roughness = 0.34`) vs weathered oak planks (`metallic = 0.05, roughness = 0.82`) so `rSpan` rises from `0.00` -> `0.77`.
   - **Optional 3D Key Prop (`prop_bone_key.glb` / `prop_aegis_key.glb`)**: Add sculpted Deathless key prop if needed for Dungeon Soul Cell / chest unlock cutscenes.

---

## 4. Prioritized Implementation Checklist for Phase 1B / Cycles 09–12

1. **`tools/mesh_builders/build_shields_helms_rings.py` (`@items-magic`)**:
   - Anchor all 29 shields' leather forearm straps to `z_contact = 0.000m` with variable-depth iron riser brackets (`fixes shd_14 & shd_18` forearm gap).
   - Normalize `hlm_23` (`yMin -> -0.004m`), `hlm_09_h` (`yMin -> +0.002m` collar), and `hlm_22` (`shikoro` outer skirt clearance).
   - Upgrade `rng_21` (*The Cog*) to FreeCAD B-Rep involute gear (`~4.2k` tris) and widen PBR `rSpan` across `rng_01..23` to `0.54`.
2. **`tools/mesh_builders/build_weapons.py` (`@items-magic`)**:
   - Enrich `wpn_giant_pillar` (segmented iron shackles + grip wrap rings), `wpn_giant_trunk` (iron chains + heartwood splinters, `rSpan >= 0.45`), `wpn_35` (*Touch of Death* subtle stone pore normal + Deathless finger ring), and `wpn_30` (*Balloon of War* specular sheen contrast).
3. **Cross-Agent Socket Sync (`@enemies-bosses` & `@combat-spec`)**:
   - `@enemies-bosses` (`build_characters.py`): Shift `WeaponMountR` / `OffhandMountL` palm offset from `+0.092m` -> `+0.018m` so Siris's closed fist chokes cleanly up behind the crossguard (`y ∈ [-0.060, +0.025]`), and differentiate `siris_arm_05..09` silhouettes with distinct 3D pauldron/crest attachments.
   - `@combat-spec` (`main.js:1029, 1053`): Update Exploration `ChestMount` stow offsets from `z = -0.18 / -0.23` -> `z = -0.232` (weapon) and `z = -0.272` (shield) to eliminate the `1.0–3.7 cm` dorsal back-plate clip.
   - `@world-story` (`build_arenas.py`): Fix `prop_potion_vial` `crystal_glass` (`metallic = 0.04`), `prop_gold_bag` (`yMin = 0.0`), and `prop_chest_wooden` iron-vs-wood PBR split.

---

## 5. Direct Side-by-Side Visual Comparison: `final_scene_04_store_portrait.png` vs `gold_03_modular_armor_socket_craft.jpg`

Inspecting `docs/reference_standards/gold_03_modular_armor_socket_craft.jpg` directly against `build/previews/final_scene_04_store_portrait.png` revealed **4 high-impact craft upgrades** for Phase 1B (`build_weapons.py` & `build_shields_helms_rings.py`):

1. **Segmented Etched Aegis Rune Glyphs vs Solid Neon Fuller Strip (`build_weapons.py`)**:
   - *Current (`final_scene_04` / `wpn_*`)*: Elemental swords place a single continuous rectangular emissive box (`vein`) down the fuller.
   - *`gold_03` Standard*: Recessed dark gunmetal fuller (`roughness = 0.38`) contrasted against satin-polished outer razor bevels (`roughness = 0.15`), inlaid with **10–14 discrete angular Pangean/Aegis rune glyph strokes** (`#00E5FF` / elemental emissive) + sculpted winged bronze crossguard (`roughness = 0.26`) + fluted plummet/wheel pommel!
2. **`hlm_23` (*Helio Helm*) Grid-Line Elimination & Gothic Fleur-de-Lis Coronets (`build_shields_helms_rings.py`)**:
   - *Current (`final_scene_04`)*: `hlm_23` (*Helio Helm*) picks up faint horizontal brick/plate grid seams from `mat_forged_steel_normal.webp` across its smooth faceless mask; crowned helmets (`hlm_03`, `hlm_08`, `hlm_16`, `hlm_25`, `hlm_26`) use simple 5-sided `cone` spires.
   - *`gold_03` Standard*: Smooth brushed champagne-gold clearcoat on `hlm_23` (`normal_scale = 0.05`, zero horizontal grid lines, `yMin = -0.004m`), and **riveted golden circlet bands topped with sculpted 3-lobed Gothic fleur-de-lis / trefoil crown finials** + raised bronze cruciform visor trim on `hlm_08` / `hlm_26`!
3. **Gauntlet Choke-Up Behind Crossguard (`WeaponMountR` `+0.092m -> +0.018m`)**:
   - *Current (`final_scene_04`)*: Siris's right hand grips near the bottom of *The Infinity Blade*'s handle.
   - *`gold_03` Standard*: Gauntleted index knuckle seats **flush (`1.8 cm`) behind the crossguard**, with the full 18-rib cord-wrapped leather grip and fluted pommel extending cleanly below the pinky!
4. **Spiked Central Umbo & Flush `Z = 0` Dual Enarme Forearm Straps (`build_shields_helms_rings.py`)**:
   - *Current (`final_scene_04`)*: Orange-rimmed spiked shield shows noisy normal-map grain on its smooth boss dome, and `shd_14`/`shd_18` have `1.6–2.1 cm` strap recess.
   - *`gold_03` Standard*: Crisp forged steel/bronze perimeter rim + central spiked umbo boss (`central spike + 6 radial boss spikes` on war shields) + `0.0 mm` flush `Z = 0` dual riveted leather forearm straps & hand grip!
