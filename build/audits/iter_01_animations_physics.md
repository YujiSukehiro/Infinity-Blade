# Cycle 01 Deep Audit — Character & Wrecker Biomechanical Animation Physics, Root Weight Transfer & Big-Move Pizzazz

**Author:** `@enemies-bosses`  
**Phase:** Cycle 01 — Phase 1A (Read-Only Quantitative Audit & Phase 1B Engineering Specification)  
**Free Disk Verified (`df -h .`):** `159 GiB` available (`99 GiB` above the `60 GiB` floor)  
**Target Files for Phase 1B:** `tools/mesh_builders/build_characters.py`, `public/assets/models/characters/forge_shared_clips.glb`, `public/assets/models/equipment/siris_arm_01..09.glb`, `public/assets/models/characters/titan_01..28.glb`

---

## 1. Local Motion-Generation Models & Motion Bank Inventory (Read-Only Audit)

### 1.1 Cached HuggingFace Motion & Body Priors (`~/.cache/huggingface/hub`)
| Model / Repository | Cache Status | Key Artifacts Present | Role in Cycle 01–04 Pipeline |
| :--- | :--- | :--- | :--- |
| **`nvidia/Kimodo-SOMA-SEED-v1.1`** | **Cached & Ready** | `model.safetensors`, `config.yaml` (`TwostageDenoiser`, `30 fps`, `SOMASkeleton30`, `latent_dim=1024`, `16` layers), `stats/motion/` | Primary 30 fps kinematic motion prior; 84 shared clips + 102 Sovereign boss clips already retargeted in `build/forge_raw/`, plus `stats/motion/` velocity/acceleration distributions usable for biomechanical clamping. |
| **`nvidia/SOMA-X`** | **Cached & Ready** | `SOMA_neutral.npz`, `SOMA_procedural_transforms.json`, `correctives_model.pt`, `SOMAHand.npz`, `SMPLX`, `MHR` | Provides exact anatomical joint limits & procedural corrective transforms for shoulder/hip/wrist high-torque poses. |
| **`kehong/MoCapAnythingV2-weights`** | **Cached & Ready** | `video2pos2rot_epoch60.pt` | Video-to-3D joint rotation prior if custom reference clips are extracted in Cycles 02–04. |
| **`jasongzy/Make-It-Animatable`** | **Cached & Ready** | `output/` (`humanoid_ue5` 59-bone rigs) | Canonical `humanoid_ue5` joint hierarchy across all 37 `1024³ TRELLIS.2` characters. |
| **`tencent/HY-Motion-1.0`** | **Empty Snapshot Dir** | `snapshots/` empty (`0` weight files cached) | Do **not** download multi-GB weights unless needed on an isolated branch after checking the `60 GiB` storage floor; `Kimodo-SOMA-SEED-v1.1` + our Analytic Planted-Foot Full-Body IK + Non-Linear Phase Warper covers 100% of Cycle 01–02 goals at `$0` and `0 GiB` extra disk cost. |

### 1.2 Unused High-Spectacle Clips Discovered in `build/forge_raw/shared_clips/`
Scanning all 84 raw `Kimodo` clips revealed **major high-energy acrobatic & heavy-torque animations** that are **currently unused or under-mapped** in `get_clip_mapping_for_rig`:
- **`sns_roll_attack`** (`1.80s`): **`Pel_dY = 93.0 cm`** (`-71.1 cm` combat roll/coil -> `+21.9 cm` airborne leap cleave!) + **`38.3°` spine twist** — ideal donor for **`Combo_Finish_Mega`**!
- **`sab_roll_attack`** (`1.40s`): **`52.7°` spinning torso torque** + `-23.3 cm` deep crouch drive — ideal donor for **`Slash_DR2UL` / spinning counter-cleave**!
- **`skill_rising_uppercut`** (`1.80s`): **`-42.4 cm` deep knee-drop coil** -> explosive rising skyward slash — ideal lead-in for **`Combo_Finish_Ultra`** (`rising launch -> airborne gs_jump_slam skybreaker`)!
- **`hlb_heavy`** (`2.40s`): **`43.4°` full-body axial torque** (`-13.7 cm` crouch) — ideal donor for **`Combo_Finish_Huge`** two-handed torque cleave!
- **`hit_knockback_heavy`** (`1.80s`): **`14.0 cm` pelvis drop + `25.7°` torso reel + `-14.2 cm` knockback** — 10x more visceral than `guard_break_stagger` (`0.6 cm`) for **`Shield_Break_Stagger`**!
- **`clv_roll_attack`** (`1.60s`): **`-20.3 cm` drop + `24.8°` twist** — ideal upgrade for static `Slash_UR2DL`!

---

## 2. Quantitative Biomechanical Audit of Current 46 Embedded Character Clips

Measured directly from `public/assets/models/equipment/siris_arm_01.glb` (`WeaponMountR` blade tip at `+0.95m`) and `titan_07.glb` / `titan_22.glb` / `titan_28.glb`:

| Clip Name | Dur (s) | Pelvis ΔY | Pelvis ΔX | Pelvis ΔZ | Spine Twist | Spine Lean | Max Knee Δ | Tip Arc | Peak Tip Speed | Audit Verdict |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `Idle_Exploration` / `Store` | 2.17 | **0.1 cm** | 0.0 cm | 0.0 cm | **0.6°** | **0.6°** | **0.9°** | 0.48 m | 0.6 m/s | **TOO FROZEN** — needs subtle breathing & weight sway |
| `Intro_Taunt` (Non-Sov) | 1.13 | **0.3 cm** | 0.0 cm | 0.0 cm | **0.8°** | **2.2°** | **2.2°** | 1.85 m | 4.6 m/s | **WEAK** (`talk_emphatic` polite gesture, no war-cry!) |
| `Slash_L2R` (`gs_light_1`) | 1.60 | 23.6 cm | 0.0 cm | **0.0 cm** | 13.4° | 42.9° | 60.9° | 6.83 m | 19.4 m/s | Good knees; needs `+14cm` hip surge & whip-snap warp |
| `Slash_R2L` (`attack_swing`) | 2.50 | 20.3 cm | 0.0 cm | **0.0 cm** | 13.5° | 20.9° | 70.2° | 25.36 m | 23.3 m/s | Too long (`2.50s`); trim/phase-warp to crisp `1.35s` |
| `Slash_U2D` (`wh_light_3`) | 2.40 | 55.3 cm | 0.0 cm | **0.0 cm** | 13.5° | 56.4° | 106.7° | 9.55 m | 12.3 m/s | Strong drop; phase-warp `2.40s -> 1.45s` for snappy slam |
| `Slash_D2U` (`riposte_strike`) | 1.40 | 12.8 cm | 0.0 cm | **0.0 cm** | 10.2° | 13.8° | 38.1° | 4.78 m | 8.0 m/s | Needs deeper `-18cm` coil & faster upward whip (`16+ m/s`) |
| `Slash_UR2DL` (`sns_heavy`) | 2.40 | **1.2 cm** | 0.0 cm | **0.0 cm** | 26.7° | 12.2° | **9.3°** | 12.69 m | 16.0 m/s | **WOODEN LEGS** (`1.2cm` pelvis, `9.3°` knee!) |
| `Slash_DR2UL` (`clv_light_2`) | 1.20 | **0.2 cm** | 0.0 cm | **0.0 cm** | **7.9°** | **0.8°** | **2.6°** | 2.12 m | 6.3 m/s | **ARM-ONLY WAVE** (`0.2cm` pelvis, `2.6°` knee!) |
| `Combo_Finish_Heavy` | 2.40 | **1.2 cm** | 0.0 cm | **0.0 cm** | 26.7° | 12.2° | **9.3°** | 12.69 m | 16.0 m/s | **CRITICAL LACK OF PIZZAZZ** — identical to `Slash_UR2DL`! |
| `Stab_Thrust` (`sab_light_3`) | 1.20 | 13.1 cm | 0.0 cm | **0.0 cm** | 18.4° | 32.0° | 66.1° | 3.35 m | **6.4 m/s** | Zero `+Z` hip lunge (`raw +134cm` was zeroed!) & slow tip |
| `Dodge_Left` / `Dodge_Right` | 0.90 | **3.0–4.2 cm** | 45.5 cm | 0.0 cm | 7–11° | 3–5° | 25–30° | 0.98 m | 2.0 m/s | **TOO UPRIGHT** — needs `-16cm` ducking slip + torso roll! |
| `Block_Impact` / `_Light` | 0.90–1.30 | **0.6–8.9 cm** | 0.0 cm | **0.0 cm** | 3–14° | 5–34° | **6.0–44°** | 1.21 m | 3.0 m/s | `Block_Impact_Light` has `0.6cm` drop & `0cm` `-Z` slide! |
| `Parry_Deflect` / `L` / `R` | 0.90 | **0.8–5.2 cm** | 0.0 cm | **0.0 cm** | **5.5–8.5°** | 5.8–16° | **7.4–26°** | 1.06–4.4m | **2.8–16m/s**| `Parry_Left` (`2.8 m/s`!) lacks explosive counter-torque! |
| `Shield_Break_Stagger` | 2.00 | **0.6 cm** | 0.0 cm | **0.0 cm** | **3.2°** | 10.4° | **4.3°** | 2.69 m | 4.2 m/s | **STATIC STATUE** — needs heavy reel & `-18cm` knee buckle! |
| `Dizzy_Stun_Open` (Non-Sov) | 2.00 | **0.6 cm** | 0.0 cm | **0.0 cm** | **3.2°** | 10.4° | **4.3°** | 2.69 m | 4.2 m/s | **STATIC** (`titan_22` Troll `1.0cm` vs the Keeper `60.3cm`!) |
| `Super_Activation` | 3.20 | **3.4 cm** | 0.0 cm | **0.0 cm** | 19.9° | 52.3° | **22.5°** | 7.91 m | 10.3 m/s | **LACKS HEROIC SPECTACLE** — `3.4cm` hip motion over `3.2s`! |
| `Magic_Cast_Rune` | 2.00 | 21.5 cm | 0.0 cm | **0.0 cm** | 25.5° | 33.3° | 71.4° | 12.21 m | 22.0 m/s | Needs left-hand arcane palm projection + recoil blast! |
| `Attack_Punch_Backhand` | 1.20 | **0.2 cm** | 0.0 cm | **0.0 cm** | **7.9°** | **0.8°** | **2.6°** | 2.12 m | 6.3 m/s | **STATIC** — needs full hip/shoulder whip! |

### Additional Sovereign Boss Findings (`titan_07` the Keeper, `titan_22` Troll, `titan_28` Bellman)
- **`titan_07.glb` (`the Keeper`)**: `Dizzy_Stun_Open` (`60.3 cm` kneel) and `Death_Collapse` (`71.0 cm`) have great drop, **but `Slash_L2R` (`0.7 cm`), `Combo_Finish_Heavy` (`2.6 cm`), and `Attack_Shield_Bash` (`1.3 cm`) have nearly frozen pelvis height**! Adding grounded lower-body knee-drive + forward hip surge makes the Keeper's strikes feel terrifyingly heavy.
- **`titan_28.glb` (`Bellman`)**: `Combo_Finish_Heavy` (`1.2 cm`) and `Super_Activation` (`2.8 cm`) lack heavy hydraulic mech stomp/crouch weight transfer.
- **`titan_22.glb` (`Troll` / Non-Sovereign Giants & Knights)**: `Dizzy_Stun_Open` (`1.0 cm`) and `Intro_Taunt` (`0.5 cm`) use generic upright clips instead of deep staggered exhaustion (`-28 cm` slumped sway) and roaring chest-beating intimidation!

---

## 3. Root Causes Identified

1. **Blanket `dp[:, 0] = 0.0` & `dp[:, 2] = 0.0` Clamping Suppressed Bounded In-Place Weight Transfer**:
   - Zeroing `X/Z` prevented `hlb_heavy` (`+7.9m`) from running off-screen, **but also erased the `10–26 cm` elastic forward hip lunge on `Slash_*`/`Stab_Thrust` and `-12 cm` backward shock absorption on `Block_Impact` / `Hit_React` / `Shield_Break_Stagger`**.
   - Worse, clips whose raw mocap lacked knee bend (`sns_heavy`, `clv_light_2`, `guard_break_stagger`, `talk_emphatic`) left the lower body completely rigid ("floating upper-body syndrome").
2. **Linear Mocap Playback (`dt = const`) Dilutes Impact**:
   - AAA melee combat (*Dead Reckoning*, *God of War*) uses **non-linear phase warping**: deliberate readable windup coil (`0.75x` speed) -> **whip-fast `2.1x` strike apex** across the target -> heavy damped overshoot & recovery (`0.70x` speed).
3. **Single Shared `Combo_Finish_Heavy` for `HUGE`, `MEGA`, and `ULTRA` Combos + No Dedicated `Super_Strike`**:
   - Right now 3-hit `HUGE`, 4-hit `MEGA`, and 5-hit `ULTRA` combos all trigger the same flat `sns_heavy` (`1.2 cm` pelvis drop), and `Super` has no dedicated multi-beat cinematic strike (`Super_Strike`).

---

## 4. Exact Cycle 01 Phase 1B Implementation Spec (`tools/mesh_builders/build_characters.py`)

### 4.1 Planted-Foot Analytic Lower-Body IK & Bounded Elastic Hip-Surge Solver (`apply_grounded_combat_physics`)
- **Bounded Zero-Net-Drift Pelvis Surge (`ΔX, ΔY, ΔZ`)**:
  - Extract high-pass / window-enveloped pelvis impulse `w(t) = sin²(π * t / T)` so **every clip starts (`t=0`) and ends (`t=T`) at exact `[0, y_bind, 0]` (`0.000 mm` cumulative drift!)**, while peaking mid-action with authentic weight transfer:
    - **Forward Attacks (`Slash_*`, `Combo_Finish_*`)**: `+14 to +24 cm` `+Z` hip drive + `-10 to -22 cm` `ΔY` combat drop.
    - **`Stab_Thrust`**: **`+28 cm` committed fencing lunge `+Z`** + `-18 cm` `ΔY` drop + `26°` shoulder-lead extension (`peak tip speed > 16 m/s`).
    - **`Dodge_Left` / `Dodge_Right`**: **`-16 cm` `ΔY` ducking evasive crouch** + `±45 cm` `ΔX` slip + `18°` evasive torso roll/lean away from center!
    - **`Block_Impact` / `Block_Impact_Light` / `Hit_React`**: **`-10 to -16 cm` `-Z` knockback brace** + **`-8 to -14 cm` `ΔY` shock-absorption knee bend**!
    - **`Parry_Deflect` / `Parry_Left` / `Parry_Right`**: **`-9 cm` `ΔY` grounded parry plant** + **`24°–32°` explosive axial spine counter-torque** (`peak tip speed >= 14 m/s` on all 3 parries!).
    - **`Shield_Break_Stagger`**: Replace `guard_break_stagger` with `hit_knockback_heavy` + **`-22 cm` `ΔY` knee-buckle stagger** & `-18 cm` `-Z` reel!
    - **`Dizzy_Stun_Open` (Non-Sovereign Wreckers & Player)**: Synthesize a true **exhausted knee-slump sway** (`-24 cm` `ΔY` drop, `32°` forward torso hunch, heavy breathing head/weapon dangle) so dizzy enemies visibly slump open for combo punishment!
- **Planted-Foot 2-Bone Leg IK (`thigh_l/r`, `calf_l/r`, `foot_l/r`)**:
  - Whenever our physics enhancer lowers/shifts `pelvis` on a static-leg clip (`raw Pel_dY < 8 cm`), solve **exact 2-bone leg IK (`hip -> knee -> ankle`)** keeping `foot_l` and `foot_r` planted on `y = 0` (`knees flexing outward-forward 20°–55°`), guaranteeing **zero foot-sliding and zero floor penetration**!

### 4.2 Non-Linear Whip-Snap Phase Warping (`warp_strike_timing`)
- Apply a monotonic C² time-warp `t_warped = warp_strike_timing(t, anticipation_end, apex_center, whip_gain=2.1)` to all offensive slashes & Wrecker heavies:
  - Compresses sluggish `2.40s–2.50s` raw clips (`Slash_R2L`, `Slash_U2D`, `Slash_UR2DL`) to crisp, punchy **`1.25s–1.45s`** durations while **preserving 100% of windup readability** in the first `45%` of the clip and doubling blade whip velocity (`22–32 m/s`) through impact!
- Replace weak `Slash_DR2UL` (`clv_light_2`, `0.2cm` drop) with full-torque **`sab_roll_attack`** / rising diagonal cleave (`> 18 cm` drop, `> 35°` torso twist), and replace `Slash_UR2DL` (`1.2cm` drop) with **`clv_roll_attack`** (`20.3 cm` drop, `24.8°` twist)!

### 4.3 Big-Move Spectacle & Pizzazz Suite (New + Upgraded Heroic Clips in `siris_arm_01..09.glb`, `titan_01..28.glb` & `forge_shared_clips.glb`)
1. **`Combo_Finish_Huge` (`1.25s`, also aliased to `Combo_Finish_Heavy`)**: Deep `-20 cm` torque-loaded two-handed windup coil (`hlb_heavy` + spine counter-twist `-32° -> +42°`) -> whip-fast horizontal/diagonal executioner cleave + heavy blade overshoot settle!
2. **`Combo_Finish_Mega` (`1.35s`)**: Full **360° spinning tornado cleave** (`sns_roll_attack` / `sab_roll_attack` core + `-24 cm` crouch -> `+18 cm` hop-spin -> crushing cross-slash) with `> 50°` axial torque!
3. **`Combo_Finish_Ultra` (`1.55s`)**: **2010 Ebbsworn Signature Airborne Skybreaker Slam** (`-26 cm` deep coil -> `+34 cm` heroic vertical leap with overhead two-handed raise -> whip-fast downward meteor cleave into `-28 cm` crater landing crouch)!
4. **`Super_Activation` (`1.60s` charge roar) + New `Super_Strike` (`1.85s` multi-beat cinematic ultimate)**:
   - `Super_Activation`: Deep `-18 cm` power-stance gather -> chest-open skyward Dead Reckoning ignition roar (`+22°` arch)!
   - `Super_Strike`: Rapid windup flurry (`L2R -> R2L`) -> airborne spinning skybreaker finisher (`+36 cm` leap -> `-30 cm` impact slam)!
5. **`Magic_Cast_Rune` (`1.25s` arcane projection)**: Renn plants back (`-14 cm` drop, `-10 cm` brace), channels arcane energy to chest with left hand, and **thrusts open left palm forward (`+Z`) with crisp chest recoil** while right hand guards with the blade!
6. **`Intro_Taunt` (`1.65s` menacing warrior salute & Wrecker war-cry)**: Replaces polite `talk_emphatic` (`0.3 cm`) across non-Sovereign Wreckers & Renn with a grounded `-12 cm` combat stance plant, wide chest roar, and menacing diagonal blade challengeflourish!
7. **Breathing Life on `Idle_Exploration` & `Idle_Store_Portrait`**: Adds subtle `1.2 cm` sinusoidal/harmonic ribcage breathing + `2.2°` shoulder/clavicle poise micro-motion (`0.000` loop seam!) while keeping `pelvis` X/Z strictly `0.0` and all V5 socket clearances `100%` green.

### 4.4 Phase 1B Verification Contract
- **Socket & Clipping Invariants**: Preserve `twist_w = 0.0`, `max_transfer_err < 0.02m` (`Draw_Unsheathe` / `Sheathe_Stow`), `min_blade_arm > 0.15m`, `min_shd_shoulder > 0.20m`, `min_dot(z_shd, out) > 0.55`, and **`min_foot_y >= -0.015m`** (zero floor sinking!) across all `37` `.glb`s.
- **Quantitative Physics Gate**: Assert `Pel_dY >= 12 cm` and `TorsoTw >= 24°` on every `Slash_*`, `Combo_Finish_*`, `Super_Strike`, `Stab_Thrust`, `Shield_Break_Stagger`, and `Dizzy_Stun_Open` clip, render multi-frame showcase sheets (`build/previews/iter01_big_moves_sheet.png` & `iter01_weight_shift_sheet.png`), inspect via `read_file`, and pass `100%` of `node --test tests/*.mjs`.

---

## 5. Side-by-Side Visual Audit vs Gold Reference Plates (`gold_01` & `gold_03`)

### 5.1 `gold_01_combat_finisher_flourish.jpg` vs Current `Slash_*` / `Combo_Finish_Heavy` (`v4_slash_poses_sheet.png`)
| Visual / Physical Attribute | `gold_01` Gold Standard | Current Build (`v=52`) | Exact Phase 1B Upgrade |
| :--- | :--- | :--- | :--- |
| **Lower-Body Split Stance** | Wide `0.80m` front-to-back split lunge; lead left knee flexed `~65°`, rear right leg driving straight back, pelvis dropped **`-24 cm`** & surged **`+22 cm`** forward. | `Combo_Finish_Heavy` (`sns_heavy`) has **`1.2 cm` pelvis drop** and **`9.3°` knee delta** (feet narrow, legs nearly vertical!). | Synthesize/augment `Combo_Finish_Huge`, `Combo_Finish_Mega`, `Combo_Finish_Ultra`, `Super_Strike`, and heavy slashes with **planted split-leg lunge IK** (`lead foot forward-left, rear leg braced back-right, pelvis ΔY = -22..-28 cm, ΔZ = +22 cm`). |
| **Torso Lean & Axial Torque** | **`+28°` committed forward chest lean** + **`+48°` hip-to-shoulder axial whip** into full right-arm extension (`210°` horizontal/diagonal cleave arc!). | `Combo_Finish_Heavy` leans only `12.2°` and twists `26.7°`; `Slash_DR2UL` leans `0.8°` and twists `7.9°`. | Drive progressive kinetic-chain spine coil (`-34°` anticipation -> `+48°` follow-through extension) + full `200°+` wide follow-through arm extension (`arm held 0.18s` at apex overshoot so dual white-gold/cyan ribbon sweeps the full `gold_01` arc!). |
| **Wrecker Hit / Stance Grounding** | Horned Shingle Reeve planted in wide, low center-of-gravity stance (`knees bent 22°`), torso snapping back from impact sparks. | `Hit_React` (`9.2 cm`) / `Block_Impact_Light` (`0.6 cm`) / `Dizzy_Stun_Open` (`0.6 cm` on non-Sovereign) stay too upright. | Upgrade `Hit_React`, `Block_Impact*`, `Shield_Break_Stagger`, and `Dizzy_Stun_Open` with `-14..-26 cm` grounded recoil & staggered knee slump. |

### 5.2 `gold_03_modular_armor_socket_craft.jpg` vs Current `final_scene_04_store_portrait.png` (`Idle_Store_Portrait`)
| Visual / Craft Attribute | `gold_03` Gold Standard | Current `final_scene_04_store_portrait.png` | Exact Phase 1B Upgrade |
| :--- | :--- | :--- | :--- |
| **Store Portrait Hero Pose (`Idle_Store_Portrait`)** | **Iconic Heroic Diagonal Blade-Across-Chest Pose**: Right gauntlet held at front-right hip (`elbow bent ~72°`), lifting the glowing rune blade **`+42°` diagonally UP-AND-ACROSS the breastplate** (`tip upper-right`), while left forearm holds the shield cleanly along the left flank! | `idle_relaxed` hangs right arm straight down at the side, pointing the Dead Reckoning **downward toward the floor (`-45°`)** partially cropped at bottom! | Build a dedicated 30 fps **`Idle_Store_Portrait`** pose matching `gold_03` (`elbow bent ~70°`, closed gauntlet at front-right waist, blade angled **`+38°..+42°` diagonally up-and-across the chest** with subtle `1.2 cm` breathing life & `0.0` X/Z drift) — framing 100% of every weapon, shield, armor, and helm in Store & Shop Icons! |
| **Chainmail Gorget Mantle & Hauberk Micro-Relief** | Flared **woven chainmail coif/gorget collar** (`r_bot ≈ 0.115m -> r_top ≈ 0.064m`) with crisp interlocking iron-ring normal-map texture seating the crowned helm (`hlm_18`) seamlessly into the breastplate neckline + chainmail groin hauberk! | Smooth solid-color `[128,128,255]` flat normal cylinder (`r = 0.062m`) on the neck plug & under-tasset swatch. | Upgrade the `[0.050, 0.980]` UV swatch into a **64x64 procedural interlocking chainmail ring albedo + tangent-space normal + metallic/roughness tile**, and flare the Renn neck plug base (`r_bot = 0.108m * sf -> r_top = 0.056m * sf`) into a true medieval chainmail gorget mantle! |
