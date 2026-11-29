# 01 — Combat & Controls Engineering Specification (`Infinity Blade`, 2010, v1.0–v1.4)

> **Scope & Canonical Baseline:** This specification defines the complete, 1:1 combat engine, touch input pipeline, gesture recognition math, combo state machine, defensive triad, special combat states, damage/status formulas, and Arena/Survival combat rules of the original **2010 iOS release of *Infinity Blade*** by ChAIR Entertainment / Epic Games (Unreal Engine 3 `SwordGame`), encompassing:
> - **v1.0** (December 9, 2010 — Base Campaign)
> - **v1.1** (December 20, 2010 — Content Pack #1)
> - **v1.2** (March 3, 2011 — Content Pack #2: *The Deathless Kings* — Dungeons, NewGame+, Dodge Button Size Slider)
> - **v1.3** (May 19, 2011 — Content Pack #3: *Infinity Blade: Arena* — Multiplayer Knight vs. Titan Controls & Survival Mode)
> - **v1.4** (October 4, 2011 — Content Pack #4: *Awakening* tie-in)
>
> All mechanics introduced exclusively in *Infinity Blade II* (2011) or *Infinity Blade III* (2013) are explicitly segregated in **Section 9** so engineers never conflate sequel systems with the original game.

---

## 1. IB1 Core Combat Loop & High-Level State Machine

Combat in *Infinity Blade* (IB1) is a deterministic, rhythm-and-telegraph **1v1 duel** running at a target simulation tick of **60 Hz** (`dt = 16.67 ms`) — originally rendered at 30 FPS on A4 devices (iPhone 4 / iPad 1) with 60 Hz touch polling, and 60 FPS on modern iOS hardware.

Unlike free-roaming hack-and-slash games, the player has **zero manual locomotion** during combat. Camera framing, footwork, and distance are driven entirely by synchronized root-motion animations between two actors:
1. **The Knight** (Siris / Arrin / Descendant, always equipped with a **One-Handed Sword + Shield** + **Helmet** + **Armor** + **Magic Ring**).
2. **The Titan** (Humanoid Small/Agile, Medium Knight, Large Brute/Ogre, Dual-Wield Assassin/Jester, Deathless King, Zero Mech, or God-King Raidriar).

### 1.1 Fundamental Combat Asymmetry ("Guard First, Punish Openings")
- **Neutral Slashes Do Not Penetrate Guard:** Swiping to slash while a Titan is in `NeutralIdle` causes the Titan to effortlessly block or parry Siris's sword (`0` damage) and immediately counterattack with an offensive combo chain.
- **Three Paths to Damage:**
  1. **Break Windows (Primary):** Survive or interrupt a Titan's attack chain via **Parry**, **Dodge**, or **Shield Block** to force the Titan into a stunned `Break` state (`Parry Break!!`, `Dodge Break!!`, `Block Break!`), or win a **Sword Clash** / land a **Stab**, then execute 3-, 4-, or 5-hit directional combos for `2.0x`–`3.0x` finisher damage.
  2. **Active Specials (Interrupts):** Trigger a fully charged **Super Move** or cast an equipped **Magic Ring** spell to interrupt the Titan mid-animation.
  3. **Scratch Hits (Micro-Chip):** Land a fast slash during the early wind-up (`Anticipation`) frames of a slow Titan attack to deal `20%` physical chip damage + full weapon elemental proc before immediately dodging, blocking, or parrying the incoming blow.

### 1.2 Master Duel State Machine

```mermaid
stateDiagram-v2
    [*] --> PreCombatInspect: Camera Rail Arrives at Arena
    PreCombatInspect --> EngageIntro: Tap Pulsing Sword Reticle on Titan
    EngageIntro --> NeutralStandoff: Intro Taunt Complete

    NeutralStandoff --> TitanWindup: AI Decision Timer Expires (0.35s - 0.90s)
    NeutralStandoff --> TitanGuardDeflect: Player Swipes Prematurely (0 Damage)
    TitanGuardDeflect --> TitanWindup: Immediate Titan Counter Chain

    TitanWindup --> ScratchHit: Player Swipes in Early Windup Window
    ScratchHit --> TitanActiveSwing: 0.20x Chip Damage Applied, Swing Continues

    TitanWindup --> TitanActiveSwing: Windup AnimNotify_ActiveWindow
    TitanActiveSwing --> ParrySuccess: Valid Parry Swipe in Parry Window
    TitanActiveSwing --> SwordClashQTE: Heavy Strike Parry Roll Triggers Clash
    TitanActiveSwing --> DodgeEvade: Valid Left/Right Dodge Active
    TitanActiveSwing --> BlockImpact: Shield Held & ShieldHP > 0 & Blockable
    TitanActiveSwing --> PlayerHitStagger: Unprotected / Wrong Defense

    ParrySuccess --> TitanWindup: Chain Pips Remaining (Parry!)
    ParrySuccess --> BreakStunWindow: Final Chain Pip Broken (Parry Break!!)

    DodgeEvade --> TitanWindup: Chain Pips Remaining (Dodge!)
    DodgeEvade --> BreakStunWindow: Final Chain Pip Evaded (Dodge Break!!)
    DodgeEvade --> StabOpportunity: Post-Fury / Heavy Whiff AnimNotify_Stab

    BlockImpact --> ShieldShattered: ShieldHP Reaches 0 (Shield Broken!)
    BlockImpact --> TitanWindup: Chain Pips Remaining (Blocked!)
    BlockImpact --> BreakStunWindow: Final Chain Pip Absorbed (Block Break!)
    ShieldShattered --> PlayerHitStagger: Guard Crush Bleed Damage

    PlayerHitStagger --> PlayerDefeat: PlayerHP <= 0
    PlayerHitStagger --> TitanWindup: Chain Pips Remaining
    PlayerHitStagger --> NeutralStandoff: Titan Chain Complete

    SwordClashQTE --> BreakStunWindow: Clash Meter >= 1.0 (Clash Win!)
    SwordClashQTE --> PlayerHitStagger: Clash Meter <= 0.0 or Timeout (Clash Loss)

    StabOpportunity --> BreakStunWindow: Tap Blue Reticle (2.0x Raw Stab + Stun)
    StabOpportunity --> NeutralStandoff: Reticle Expires Untapped

    BreakStunWindow --> ComboExecution: Player Directional Swipes
    ComboExecution --> BreakStunWindow: BreakTimer > 0 (Continue / Next Combo)
    ComboExecution --> NeutralStandoff: BreakTimer Expired or Max Hits Reached
    BreakStunWindow --> NeutralStandoff: BreakTimer Expired

    NeutralStandoff --> SuperSequence: Tap Full Super Icon
    TitanWindup --> SuperSequence: Tap Full Super Icon (Interrupt!)
    BreakStunWindow --> SuperSequence: Tap Full Super Icon (Extend!)
    SuperSequence --> BreakStunWindow: Super Slashes Complete, Enter Dizzy Stars

    NeutralStandoff --> MagicRuneCanvas: Tap Ready Magic Icon
    TitanWindup --> MagicRuneCanvas: Tap Ready Magic Icon (Slow-Mo)
    BreakStunWindow --> MagicRuneCanvas: Tap Ready Magic Icon
    MagicRuneCanvas --> MagicCastEffect: Valid Rune Drawn Within 2.0s
    MagicRuneCanvas --> TitanWindup: Invalid Rune / Timeout (Fizzle, Ring Kept)
    MagicCastEffect --> NeutralStandoff: Spell Resolves & Interrupts Titan

    ComboExecution --> FinishingBonusPhase: TitanHP <= 0
    ScratchHit --> FinishingBonusPhase: TitanHP <= 0
    StabOpportunity --> FinishingBonusPhase: TitanHP <= 0
    MagicCastEffect --> FinishingBonusPhase: TitanHP <= 0
    SuperSequence --> FinishingBonusPhase: TitanHP <= 0

    FinishingBonusPhase --> VictorySummary: 1.75s Frantic Overkill Window Ends
    VictorySummary --> [*]
    PlayerDefeat --> [*]
```

---

## 2. Touch Input, HUD Layout & Gesture Recognition

### 2.1 Landscape Viewport & Coordinate Convention
IB1 runs strictly in **Landscape** orientation (`480x320 pt` logical coordinate system on 3:2 iPhone, `1024x768 pt` on 4:3 iPad, and aspect-safe anchored UI margins on modern `19.5:9` iPhones).
- Origin `(0, 0)` = **Bottom-Left** of viewport for vector angle math (`+X` = Screen Right, `+Y` = Screen Up), so standard polar angles `atan2(dy, dx)` map cleanly:
  - `0°` = Right (`E`), `90°` = Up (`N`), `180° / -180°` = Left (`W`), `-90°` = Down (`S`).

### 2.2 Complete Combat HUD Layout & Touch Regions (IB1 Campaign)

| HUD Element | Screen Anchor | Hitbox Size (Logical pt) | Input Gesture | Active Condition & Behavior |
| :--- | :--- | :--- | :--- | :--- |
| **Player Health Bar** | Top-Left `(16, H - 24)` | Display only (`160 x 16 pt`) | None | Displays live integer `PlayerHP` + **electric cobalt-blue fill bar (`#1B6BFF`)**; pulses crimson warning glow below `25% MaxHP`. |
| **Super Move Button** | Top-Left below HP `(36, H - 64)` | Circle `r = 28 pt` | Single Tap | Circular sword crest; fills clockwise `[0..100%]`. Pulses white-gold + plays chime at `100%`. Tap triggers Super Move. |
| **Enemy Health Bar** | Top-Right `(W - 176, H - 24)` | Display only (`160 x 16 pt`) | None | Displays Titan name, Level, live integer `TitanHP` + **crimson-red fill bar**, elemental attack icon, and elemental defense/immunity badges. |
| **Magic Ring Button** | Top-Right below HP `(W - 36, H - 64)` | Circle `r = 28 pt` | Single Tap | Equipped only if player owns & equips a Magic Ring. Fills clockwise during cooldown; glows cyan/violet at `100%`. Tap opens Slow-Mo Rune Canvas. |
| **Pause / Menu Button** | Top-Center `(W/2, H - 22)` | `40 x 32 pt` | Single Tap | Opens Pause overlay (Volume sliders, Dodge Button Size slider added in v1.2, Restart/Menu options; **inventory gear swapping and potion drinking are locked during active combat**). |
| **Left Dodge Button** | Bottom-Left `(44 * S, 44 * S)` | Base `72 x 72 pt` scaled by `S` | Tap or Hold | Semi-transparent left chevron `<`. `S` is the **v1.2 Dodge Button Size Slider** (`[0.75, 1.50]`, default `1.00`). Triggers Left Dodge on `TouchDown` (instant response, never `TouchUp`!). |
| **Center Shield Block** | Bottom-Center `(W/2, 42)` | `84 x 76 pt` | Press & Hold | Shield emblem displaying live integer `ShieldHP`. Enters `Blocking` immediately on `TouchDown` and maintains guard while finger stays held inside padded bounds (`110 x 96 pt`) and `ShieldHP > 0`. |
| **Right Dodge Button** | Bottom-Right `(W - 44 * S, 44 * S)` | Base `72 x 72 pt` scaled by `S` | Tap or Hold | Semi-transparent right chevron `>`. Triggers Right Dodge immediately on `TouchDown`; holding extends dodge pose. |
| **Center Combat Canvas** | Full Viewport minus HUD Buttons | Remaining screen area | 8-Way Swipe / Tap | Processes 8-directional sword slashes, Stab reticle taps, and Sword Clash rapid taps. |

> [!IMPORTANT]
> **Potions / Health Vials in IB1:** Unlike *Infinity Blade II* and *III* (which added brewed potions with special combat effects), **IB1 has NO in-combat potion quick-use button.** In IB1:
> 1. Glowing blue/red **Health Vials** appear physically in the 3D castle environment during non-combat camera transitions; tapping them picks them up into your inventory count.
> 2. Outside of combat (between fights, in the Character/Inventory screen), tapping **Use Potion** restores **50% of MaxHP** (small/standard vial) or **100% of MaxHP** (large vial).
> 3. **Once a duel starts, the ONLY ways to restore HP mid-fight are casting a `Heal` Ring spell (`|_|`) or landing strikes with a `Drain` life-steal weapon.**

### 2.3 Pre-Combat Exploration HUD Touch Inputs
Before tapping to engage a Titan, the player is in the `PreCombatInspect` state:
- **Camera Look-Around Drag:** Single-finger pan (`< 350 pt/s`) rotates camera yaw (`±35°`) and pitch (`±20°`) to spot hidden gold bags, treasure chests, keys, and health vials.
- **Environment Pickups:** Single tap (`d < 16 pt`, `dt < 250 ms`) on gold sacks, potions, chests, or swords in stone collects/interacts with them.
- **Titan Info Button (`!`):** Circular icon beside the Titan; tapping displays a modal card showing the Titan's **Name**, **Level**, **HP**, **Elemental Attack Type**, and **Elemental Resistances / Immunities**.
- **Engage Combat Reticle:** Pulsing circular crossed-swords icon centered on the Titan's torso; tapping initiates the walk-up camera track and starts the duel.

### 2.4 8-Directional Swipe Slash Recognition Engine

Every touch that **begins outside** the active hitboxes of HUD buttons (`LeftDodge`, `RightDodge`, `CenterBlock`, `Super`, `Magic`, `Pause`) is tracked by the `SlashGestureRecognizer`.

#### Touch Qualification & Early-Fire Thresholds
To ensure crisp, zero-lag parries at 60 Hz, IB1 **does NOT wait for `TouchUp`** before firing a slash! Instead, a swipe fires **mid-stroke** the instant it satisfies both displacement and velocity thresholds:

| Parameter | Symbol | Exact Value | Purpose |
| :--- | :--- | :--- | :--- |
| **Minimum Swipe Distance** | `D_min` | `42 pt` (`~8.75%` of 480pt width, or `0.09 * min(W, H)`) | Prevents jittery taps on Stab circles or Clash QTEs from registering as accidental slashes. |
| **Early-Fire Distance** | `D_early` | `64 pt` (`0.14 * min(W, H)`) | Fires the slash immediately while the finger is still down once `D >= D_early` and `V >= V_min`. |
| **Minimum Swipe Velocity** | `V_min` | `320 pt/s` | Distinguishes deliberate slashes from slow finger drifts. |
| **Maximum Gesture Duration** | `T_max` | `280 ms` | If `t - t_down > 280 ms` without crossing `D_min`, reset origin `P_start = P_current` so a player resting a thumb then flicking still registers cleanly. |
| **Post-Fire Refractory Lock** | `T_lock` | Until `TouchUp` | One continuous finger contact produces **at most 1 slash** (no continuous scribbling on a single touch ID). A new `TouchDown` is required for the next slash. |
| **Curvature Straightness Check** | `R_straight` | `chord_len / path_len >= 0.78` | Ensures arcs/loops stay valid slashes unless inside the Magic Rune Canvas. |

#### 8-Sector Directional Quantization (`45°` Buckets)
Given start point `P0 = (x0, y0)` and trigger point `P1 = (x1, y1)`:
$$\Delta x = x_1 - x_0, \quad \Delta y = y_1 - y_0, \quad \theta = \text{atan2}(\Delta y, \Delta x) \in (-180^\circ, +180^\circ]$$

| Direction Enum | Cardinal / Diagonal | Angle Interval `θ` | Unit Vector `(ux, uy)` | Opposite Direction `-D` | Knight Slash Animation |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `DIR_R` (`0`) | Cardinal Right (`E`) | `[-22.5°, +22.5°)` | `(+1.000, 0.000)` | `DIR_L` (`4`) | Backhand horizontal left-to-right cut |
| `DIR_UR` (`1`) | Diagonal Up-Right (`NE`) | `[+22.5°, +67.5°)` | `(+0.707, +0.707)` | `DIR_DL` (`5`) | Low-left to high-right rising slash |
| `DIR_U` (`2`) | Cardinal Up (`N`) | `[+67.5°, +112.5°)` | `(0.000, +1.000)` | `DIR_D` (`6`) | Vertical upward rising cut |
| `DIR_UL` (`3`) | Diagonal Up-Left (`NW`) | `[+112.5°, +157.5°)` | `(-0.707, +0.707)` | `DIR_DR` (`7`) | Low-right to high-left rising slash |
| `DIR_L` (`4`) | Cardinal Left (`W`) | `[+157.5°, 180°] ∪ (-180°, -157.5°)` | `(-1.000, 0.000)` | `DIR_R` (`0`) | Forehand horizontal right-to-left cut |
| `DIR_DL` (`5`) | Diagonal Down-Left (`SW`) | `[-157.5°, -112.5°)` | `(-0.707, -0.707)` | `DIR_UR` (`1`) | High-right to low-left downward slash |
| `DIR_D` (`6`) | Cardinal Down (`S`) | `[-112.5°, -67.5°)` | `(0.000, -1.000)` | `DIR_U` (`2`) | Overhead vertical downward chop |
| `DIR_DR` (`7`) | Diagonal Down-Right (`SE`) | `[-67.5°, -22.5°)` | `(+0.707, -0.707)` | `DIR_UL` (`3`) | High-left to low-right downward slash |

Note the clean modular arithmetic on `dir ∈ {0..7}`:
- **Exact Opposite (`180°`):** `Opposite(D) = (D + 4) mod 8`
- **Fuzzy Opposite (`180° ± 45°`, 1-sector tolerance):** `AngleSteps(D2, Opposite(D1)) <= 1`, used so slight human thumb slant during rapid horizontal/vertical combos still matches cleanly (detailed in Section 3.2).

#### Input Buffering (`1-Slot Late-Cancel Queue`)
- **Active Slash Duration:** Standard Knight slash takes `0.38s` (`23 frames @ 60 Hz`), with hit impact at `0.16s` (`frame 10`) and cancelable recovery starting at `0.24s` (`frame 15`).
- **Input Buffer Window (`[0.18s, 0.38s]` of current swing):**
  - Any swipe performed **before `0.18s`** of the current swing is **ignored** (prevents frantic double-swiping from corrupting combo directions).
  - Any swipe performed **between `0.18s` and `0.38s`** is stored in `BufferedSwipe` (1-slot overwrite: latest swipe wins) and automatically dispatched at `0.24s` (or immediately if `t >= 0.24s`), blending seamlessly into the next combo swing.
  - **Defensive Cancel Priority:** During a Scratch swing or neutral recovery (`t >= 0.16s` post-impact), `Dodge` and `Block` inputs cancel recovery **4 frames earlier** (`0.20s`) than offensive follow-up swings so skilled players can Scratch -> Dodge/Block/Parry.

### 2.5 Tap Inputs (Stab Circles & Rapid-Tap QTEs)
- **Stab Weak-Point Reticle (`Tap`):**
  - Visual: Concentric pulsing cyan-blue rings (`outer_r = 34 pt` shrinking toward `inner_r = 14 pt`) anchored in screen space to a 3D bone socket on the Titan (`head`, `neck`, `chest`, `left_shoulder`, `right_rib`, `stomach`, `left_knee`).
  - Hitbox Radius: Generous `44 pt` (`88 pt` diameter) centered on the projected socket coordinate.
  - Lifetime: `0.75s` default (`0.60s` on fast/high-Bloodline bosses, `0.90s` in Bloodline 1).
  - Trigger priority: If a `TouchDown` lands inside an active Stab reticle's `44 pt` radius and lifts within `200 ms` with displacement `< 42 pt` (or immediately on `TouchDown` when no clash is active and touch is within `28 pt` bullseye), **Stab** fires immediately, overriding slash tracking.
  - Multi-Stab Chains: Post-Sword-Clash wins or specific boss staggers can spawn **1 to 3 sequential Stab reticles** (`0.55s` each); landing each deals `2.0x` raw physical damage and chains into the next socket before transitioning to `BreakStunWindow`.

---

## 3. Combo System: Exact Sequences, Prefix-Free Grammar & Multipliers

### 3.1 Combo Eligibility & Timing Rules
Combos can ONLY be executed while the Titan is in an **open/vulnerable state** (`BreakStunWindow` from Parry Break, Dodge Break, Block Break, Stab Stun, Sword Clash Win, or Super Move Dizzy).
- **Inter-Hit Combo Timeout (`ComboChainTimeout`):** Once a slash connects at `t_hit`, the next slash must begin before `t_hit + 0.55s` (`33 frames @ 60 Hz`). If `0.55s` elapses without a buffered or active swipe, the combo counter resets to `0` (and if `BreakTimer` is low, the Titan recovers early).
- **IB1 Combo Tiers:** IB1 features **three named combo finishers** (informally referred to in early 2010 previews as Big/Mega/Ultra, with canonical in-game HUD callout banners **`HUGE HIT!`**, **`MEGA HIT!`**, and **`ULTRA HIT!`**):

| Combo Tier | Hit Count | Hit 1..N-1 Multipliers | Final Hit Multiplier | Total Physical Damage (Across All Hits) | Camera & Animation Presentation |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Single / Non-Combo Slash** | 1–2 (or repeated same dir) | `1.0x` | `1.0x` | `1.0x` per hit | Standard camera, quick slash |
| **`HUGE HIT!`** *(3-Hit Combo)* | **3 Hits** | Hit 1: `1.0x`<br>Hit 2: `1.0x` | **Hit 3: `2.0x` (`200%`)** | **`4.0x` Base Physical** (+ `3x` Elem) | Slight camera push-in + `0.5x` brief slow-mo impact flash + heavy spin/cleave |
| **`MEGA HIT!`** *(4-Hit Combo)* | **4 Hits** | Hit 1: `1.0x`<br>Hit 2: `1.0x`<br>Hit 3: `1.0x` | **Hit 4: `2.5x` (`250%`)** | **`5.5x` Base Physical** (+ `4x` Elem) | Dynamic side-angle camera + `0.4x` slow-mo heavy two-handed cleave |
| **`ULTRA HIT!`** *(5-Hit Combo)* | **5 Hits** | Hit 1: `1.0x`<br>Hit 2: `1.0x`<br>Hit 3: `1.0x`<br>Hit 4: `1.0x` | **Hit 5: `3.0x` (`300%`)** | **`7.0x` Base Physical** (+ `5x` Elem) | Dramatic low-angle zoom + `0.3x` slow-mo jumping/spinning heavy finisher + massive screen shake |

> [!NOTE]
> **Weapon Elemental Damage on Combo Finishers:** In IB1, the `2.0x` / `2.5x` / `3.0x` combo multiplier multiplies **Physical Weapon + Attack Stat damage**; flat elemental damage on the equipped sword applies at `1.0x` per landed swing (modified by Enemy Elemental Weakness `2.0x`, Neutral `1.0x`, Resistance `0.5x`, or Immunity `0.0x`).

### 3.2 Exact Prefix-Free Directional Grammar
Why doesn't a 5-hit `Ultra Hit` accidentally terminate on Hit 3 as a `Huge Hit`? Because IB1's combo evaluator uses a **strictly prefix-free directional grammar**!

Let each swipe `S_i` be mapped to **4 Canonical Axes** OR **8 Exact Directions**:
- Specifically, IB1 groups directions by **Opposing Pair** `Opp(D) = (D + 4) mod 8` (allowing `±1` 45° sector tolerance ONLY when snapping an imprecise thumb flick to the established combo plane, while preserving full 8-way cardinal + diagonal symmetry):
  - **Horizontal Axis (`H`):** `Left (4) <-> Right (0)`
  - **Vertical Axis (`V`):** `Up (2) <-> Down (6)`
  - **Main Diagonal Axis (`D_A`):** `Up-Left (3) <-> Down-Right (7)`
  - **Anti-Diagonal Axis (`D_B`):** `Up-Right (1) <-> Down-Left (5)`

Let `SameDir(A, B)` be `AngleSteps(A, B) == 0`, `IsOpposite(A, B)` be `AngleSteps(A, Opposite(B)) <= 1` (exact opposite, or within 1 adjacent sector if not equal to `A`), and `OrthogonalOrNewAxis(C, A, B)` be `!SameDir(C, A) && !SameDir(C, B)`.

#### Complete Enumeration of All Valid IB1 Combo Patterns

##### Tier 1: `HUGE HIT!` — 3-Hit Alternating Pattern (`A → -A → A`)
Rule: **Swipe in direction `D1`, swipe in the opposite direction `D2 = -D1`, then return to `D1`.**

| Pattern ID | Plane / Axis | Swipe 1 (`1.0x`) | Swipe 2 (`1.0x`) | Swipe 3 (`2.0x HUGE HIT!`) |
| :--- | :--- | :---: | :---: | :---: |
| `HUGE_01` | Horizontal | `Left` | `Right` | `Left` |
| `HUGE_02` | Horizontal | `Right` | `Left` | `Right` |
| `HUGE_03` | Vertical | `Up` | `Down` | `Up` |
| `HUGE_04` | Vertical | `Down` | `Up` | `Down` |
| `HUGE_05` | Diagonal NW-SE | `Up-Left` | `Down-Right` | `Up-Left` |
| `HUGE_06` | Diagonal NW-SE | `Down-Right` | `Up-Left` | `Down-Right` |
| `HUGE_07` | Diagonal NE-SW | `Up-Right` | `Down-Left` | `Up-Right` |
| `HUGE_08` | Diagonal NE-SW | `Down-Left` | `Up-Right` | `Down-Left` |

##### Tier 2: `MEGA HIT!` — 4-Hit Double-Alternating Pattern (`A → A → -A → -A`)
Rule: **Swipe twice in direction `D1`, then swipe twice in the opposite direction `D2 = -D1`.**
*(Notice Hit 3 is `D1, D1, -D1`, which does NOT match `A, -A, A`, so Hit 3 stays `1.0x` and advances to Hit 4!)*

| Pattern ID | Plane / Axis | Swipe 1 (`1.0x`) | Swipe 2 (`1.0x`) | Swipe 3 (`1.0x`) | Swipe 4 (`2.5x MEGA HIT!`) |
| :--- | :--- | :---: | :---: | :---: | :---: |
| `MEGA_01` | Horizontal | `Left` | `Left` | `Right` | `Right` |
| `MEGA_02` | Horizontal | `Right` | `Right` | `Left` | `Left` |
| `MEGA_03` | Vertical | `Up` | `Up` | `Down` | `Down` |
| `MEGA_04` | Vertical | `Down` | `Down` | `Up` | `Up` |
| `MEGA_05` | Diagonal NW-SE | `Up-Left` | `Up-Left` | `Down-Right` | `Down-Right` |
| `MEGA_06` | Diagonal NW-SE | `Down-Right` | `Down-Right` | `Up-Left` | `Up-Left` |
| `MEGA_07` | Diagonal NE-SW | `Up-Right` | `Up-Right` | `Down-Left` | `Down-Left` |
| `MEGA_08` | Diagonal NE-SW | `Down-Left` | `Down-Left` | `Up-Right` | `Up-Right` |

##### Tier 3: `ULTRA HIT!` — 5-Hit Cross-Axis Pattern (`A → -A → B → -B → C` or 4-Unique + 5th)
Rule: **Hits 1–4 must traverse 4 distinct directions across two axes (`D1`, `D2 = -D1`, `D3 ∉ {D1, D2}`, `D4 = -D3`, OR any 4 mutually distinct directions `|{D1, D2, D3, D4}| == 4` where Hit 3 `D3 != D1` so `Huge Hit` does not fire on Hit 3), followed by Hit 5 in any direction `D5 != D4` (canonically `D1`, `-D1`, or `D3`, i.e., any non-repeat slash)!**

| Pattern ID | Axes Crossed | Swipe 1 (`1.0x`) | Swipe 2 (`1.0x`) | Swipe 3 (`1.0x`) | Swipe 4 (`1.0x`) | Swipe 5 (`3.0x ULTRA HIT!`) |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `ULTRA_01` *(Canonical)* | Horiz → Vert | `Left` | `Right` | `Up` | `Down` | `Left` *(or `Right` / `Up`)* |
| `ULTRA_02` | Horiz → Vert | `Left` | `Right` | `Down` | `Up` | `Left` *(or `Right` / `Down`)* |
| `ULTRA_03` | Horiz → Vert | `Right` | `Left` | `Up` | `Down` | `Right` *(or `Left` / `Up`)* |
| `ULTRA_04` | Horiz → Vert | `Right` | `Left` | `Down` | `Up` | `Right` *(or `Left` / `Down`)* |
| `ULTRA_05` | Vert → Horiz | `Up` | `Down` | `Left` | `Right` | `Up` *(or `Down` / `Left`)* |
| `ULTRA_06` | Vert → Horiz | `Up` | `Down` | `Right` | `Left` | `Up` *(or `Down` / `Right`)* |
| `ULTRA_07` | Vert → Horiz | `Down` | `Up` | `Left` | `Right` | `Down` *(or `Up` / `Left`)* |
| `ULTRA_08` | Vert → Horiz | `Down` | `Up` | `Right` | `Left` | `Down` *(or `Up` / `Right`)* |
| `ULTRA_09` *(Diagonal X)* | Diag A → Diag B | `Up-Left` | `Down-Right` | `Up-Right` | `Down-Left` | `Up-Left` *(or any `!= DL`)* |
| `ULTRA_10` *(Diagonal X)* | Diag A → Diag B | `Down-Right` | `Up-Left` | `Down-Left` | `Up-Right` | `Down-Right` *(or any `!= UR`)* |
| `ULTRA_11` *(Diagonal X)* | Diag B → Diag A | `Up-Right` | `Down-Left` | `Up-Left` | `Down-Right` | `Up-Right` *(or any `!= DR`)* |
| `ULTRA_12` *(Diagonal X)* | Diag B → Diag A | `Down-Left` | `Up-Right` | `Down-Right` | `Up-Left` | `Down-Left` *(or any `!= UL`)* |
| `ULTRA_13` *(Clock Cycle)* | 4-Distinct Cycle | `Up` | `Right` | `Down` | `Left` | `Up` *(or any `!= Left`)* |
| `ULTRA_14` *(CCW Cycle)* | 4-Distinct Cycle | `Up` | `Left` | `Down` | `Right` | `Up` *(or any `!= Right`)* |

#### Exact Deterministic Combo Evaluator State Machine

```mermaid
stateDiagram-v2
    [*] --> Empty: Enter BreakStunWindow / Reset After Finisher
    Empty --> Hit1: Any Dir D1 (1.0x)

    Hit1 --> Hit2_Same: D2 == D1 (1.0x)
    Hit1 --> Hit2_Opp: D2 == Opp(D1) (1.0x)
    Hit1 --> Hit2_Other: D2 != D1 & D2 != Opp(D1) (1.0x)

    %% Branch A: Double-Alternating to Mega Hit
    Hit2_Same --> Hit1: D3 == D1 (3rd Same Dir resets chain to Hit1, 1.0x)
    Hit2_Same --> MegaStep3: D3 == Opp(D1) (1.0x)
    Hit2_Same --> Hit2_Other: D3 Other Axis (Shift window D2..D3, 1.0x)
    MegaStep3 --> MEGA_FINISHER: D4 == Opp(D1) (2.5x MEGA HIT!)
    MegaStep3 --> Hit2_Opp: D4 == D1 (Shift window D3..D4, 1.0x)
    MegaStep3 --> Hit2_Other: D4 Other (1.0x)

    %% Branch B: Alternating to Huge Hit OR Cross-Axis to Ultra Hit
    Hit2_Opp --> HUGE_FINISHER: D3 == D1 (2.0x HUGE HIT!)
    Hit2_Opp --> Hit2_Same: D3 == D2 (Shift window D2..D3, 1.0x)
    Hit2_Opp --> UltraStep3: D3 != D1 and D3 != D2 (1.0x)

    %% Branch C: 4-Unique Cycle to Ultra Hit
    Hit2_Other --> UltraStep3: D3 not in D1..D2 (1.0x)
    Hit2_Other --> Hit2_Same: D3 == D2 (1.0x)
    Hit2_Other --> Hit2_Other: D3 == D1 (Shift window D2..D3, 1.0x)

    UltraStep3 --> UltraStep4: D4 distinct from D1, D2, D3 (4 Unique Dirs Reached, 1.0x)
    UltraStep3 --> Hit2_Same: D4 == D3 (Shift window D3..D4, 1.0x)
    UltraStep3 --> Hit2_Opp: D4 == Opp(D3) and D4 in D1..D2 (Shift window, 1.0x)
    UltraStep3 --> Hit2_Other: Other Repeat (Shift window, 1.0x)

    UltraStep4 --> ULTRA_FINISHER: D5 != D4 (3.0x ULTRA HIT!)
    UltraStep4 --> Hit2_Same: D5 == D4 (Double Same Dir shifts D4..D5, 1.0x)

    HUGE_FINISHER --> Empty: Combo Buffer Cleared (Continue if BreakTimer > 0)
    MEGA_FINISHER --> Empty: Combo Buffer Cleared (Continue if BreakTimer > 0)
    ULTRA_FINISHER --> Empty: Combo Buffer Cleared (Continue if BreakTimer > 0)
```

### 3.3 Counterattack Windows (`Break` Durations & Hit Budgets) & `Scratch!`

In IB1, every defensive success at the **end** of a Titan's attack chain (or mid-chain if a heavy single swing is parried) triggers a `Break` window. Unlike *IB2/IB3* (which display an explicit integer hit counter on the HUD modified by Combat Break Gems), **IB1 governs Break openings via a real-time `BreakStunTimer` combined with a `MaxBreakHits` cap**, modified by the Titan's speed tier:

| Opening Trigger | HUD Banner | Base Stun Duration (`BreakStunTimer`) | Guaranteed Combo Capacity (`MaxBreakHits`) | Notes & Scaling |
| :--- | :--- | :---: | :---: | :--- |
| **`Scratch` (Mid-Windup)** | `Scratch!` | `0.00s` (No stun!) | **1 Hit only** (`0.20x` Phys + `1.0x` Elem) | Must swipe during first `45%` of slow windups (`>= 0.70s` total windup). Titan's attack is **not** interrupted! |
| **`Block Break`** *(End of blocked chain)* | `Block Break!` | `1.35s` | **3 Hits** (`1x Huge Hit`) | Shortest break window; fast bosses (Assassins, Raidriar) often recover after 2–3 hits (`1.15s`). Some chains end without a Block Break at all! |
| **`Dodge Break`** *(End of dodged chain)* | `Dodge Break!!` | `1.85s` | **4 Hits** (`1x Mega Hit` or `1x Huge + 1`) | Triggered after dodging the final hit of a chain (typically 2–4 consecutive dodges). Heavy whiffed slams grant `2.15s` (5-hit `Ultra Hit`). |
| **`Parry Break`** *(Standard weapon parry break)* | `Parry Break!!` | `2.35s` | **5 Hits** (`1x Ultra Hit`) | Triggered when parrying a single-hit heavy swing or the final swing of a multi-hit combo. |
| **`Parry Break` (Heavy Boss / Overcommit)** | `Parry Break!!` | `2.95s` | **6–7 Hits** (`Ultra Hit` + 1–2 extra hits) | Triggered when parrying slow, massive two-handed or leaping boss finishers (Brutes, Gortoel, Raidriar's heavy lunges). |
| **`Stab` Weak-Point Hit** | `Stab!` | `2.40s` | **5 Hits** (`2.0x` Stab + `5-Hit Ultra`) | Tapping the blue reticle deals `2.0x` raw physical damage immediately AND resets `BreakStunTimer` to `2.40s`! |
| **`Sword Clash` QTE Win** | *(Clash Shove)* | `2.65s` | **5–6 Hits** (or `1–3 Stabs` → `Ultra Hit`) | Winning a Blade Lock either spawns 1–3 chained blue Stab circles OR drops straight into a `2.65s` dizzy stun. |
| **`Super Move` Post-Burst Dizzy** | *(Dizzy Stars)* | `1.80s` slow-mo (`~5–6` free slashes) + `2.50s` Dizzy | **10–11 Total Hits** (`Super` flurry + `Ultra Hit`) | Tapping Super blasts the Titan back, grants `1.80s` of rapid slow-mo slashes, AND leaves the Titan dizzy with stars around their head for a full `5-Hit Ultra Hit`! |

> [!TIP]
> **Authentic IB1 "Super Carryover" Tech:** In IB1, if the player activates **Super Move** on the exact impact frame (`±0.08s`) of an `Ultra Hit!` (`3.0x`) finisher, the `ComboBuffer` clears cleanly while resetting the Titan into the full Super sequence, maximizing burst DPS (`Ultra Hit` -> `Super Flurry` -> second `Ultra Hit` during post-Super dizzy stars!).

---

## 4. The Defensive Triad: Dodge, Shield Block & Parry

Every Titan attack montage carries explicit per-swing metadata defined by the combat designer:

```typescript
interface TitanSwingSpec {
  attackCategory: 'WEAPON_LIGHT' | 'WEAPON_HEAVY' | 'SHIELD_BASH' | 'BODY_KICK_STOMP' | 'BODY_PUNCH_SWEEP' | 'GRAB_BITE';
  swingOriginDir: Dir8;         // Where the blow originates in screen space (e.g. DIR_L -> travels Left-to-Right)
  swingTravelDir: Dir8;         // Screen-space motion vector of weapon/limb (= Opposite(swingOriginDir))
  windupDurationSec: number;    // 0.35s (fast) to 1.25s (heavy)
  scratchable: boolean;         // true if windupDurationSec >= 0.65s
  parryable: boolean;           // true ONLY for WEAPON_LIGHT and WEAPON_HEAVY
  clashChanceOnParry: number;   // 0.00 for light, 0.20 - 0.35 for heavy center/overhead strikes
  blockBehavior: 'BLOCKABLE' | 'GUARD_CRUSH_UNBLOCKABLE';
  shieldDrainPoints: number;    // Flat integer ShieldHP drained on block (1, 2, 3, or 4+)
  validDodges: ('LEFT' | 'RIGHT')[]; // [] = Undodgeable, ['LEFT'], ['RIGHT'], or ['LEFT', 'RIGHT']
  triggersBreakOnDefense: { parry: boolean; dodge: boolean; block: boolean };
  spawnsStabOnDodgeWhiff?: BoneSocketName; // Optional blue reticle socket after heavy whiff
}
```

### 4.1 Dodge Mechanics (Left Dodge vs. Right Dodge)

#### Timing & Hold Frames
- **Instant Activation (`Frame 0` on `TouchDown`):** Invulnerability frames (`i-frames` against attacks matching `validDodges`) start **2 frames (`33 ms`)** after `TouchDown` as Siris ducks/leans outward.
- **Tap Dodge Duration:** A quick tap holds active evade frames for **`0.42s`** (`25 frames`), followed by **`0.13s`** (`8 frames`) return-to-center recovery (`0.55s` total cycle).
- **Hold-to-Extend Dodge:** Keeping the finger pressed on `LeftDodge` or `RightDodge` holds Siris at maximum lean, extending active evade frames up to **`0.85s`** (`51 frames`) before automatically returning to center (`0.15s` recovery). Holding is specifically designed for delayed/feinted heavy swings (such as Wood Jester, Zero Mech, and God-King delayed horizontals).
- **IB1 Stamina Rule:** **IB1 has ZERO Dodge Stamina / Exhaustion.** Siris can dodge infinitely in IB1 without health penalties or slow "Exhausted" animations (Stamina & Armor Dodge Points were added in *IB2*). The only vulnerability is the **`0.13s`–`0.15s` return-to-center recovery** if the player dodges way too early or picks the wrong side.

#### Exact Directional Dodge Matrix (Screen-Space Rules)
In IB1, Siris dodges by leaning low and outward toward **Screen-Left** (`LeftDodge`) or **Screen-Right** (`RightDodge`). Therefore, **dodging TOWARD the origin side of a horizontal/diagonal swing ducks cleanly underneath the Titan's high shoulder/elbow wind-up**, whereas dodging AWAY moves Siris's head directly into the sweeping blade's follow-through arc!

| Enemy Attack Trajectory (Screen Space) | Visual Telegraph | `Left Dodge (<)` | `Right Dodge (>)` | Reason |
| :--- | :--- | :---: | :---: | :--- |
| **Horizontal Left → Right** (`Origin: Left`, Titan's Right-Hand Forehand) | Weapon raised on **left** side of screen, sweeps across to right | **EVADES** | **HIT (Clipped!)** | Left dodge ducks under the high starting shoulder; Right dodge leans into the blade's terminal arc. |
| **Horizontal Right → Left** (`Origin: Right`, Titan's Left-Hand / Backhand) | Weapon raised on **right** side of screen, sweeps across to left | **HIT (Clipped!)** | **EVADES** | Right dodge ducks under the origin; Left dodge leans into the terminal sweep. |
| **High-to-Low Diagonal Down-Right** (`UL → DR`, `Origin: Up-Left`) | Weapon raised high-left, chops down-right | **EVADES** | **HIT (Clipped!)** | Dodge toward origin side (`Left`). |
| **High-to-Low Diagonal Down-Left** (`UR → DL`, `Origin: Up-Right`) | Weapon raised high-right, chops down-left | **HIT (Clipped!)** | **EVADES** | Dodge toward origin side (`Right`). |
| **Low-to-High Rising Diagonal (`DL → UR`)** | Weapon dragged low-left, uppercuts high-right | **HIT (Clipped!)** | **EVADES** *(or Left on high-exit)* | Low-left scoop catches Left lean; leaning Right clears the rising blade. *(Designer note: keep rising diagonals visually exaggerated; `validDodges` defaults to side opposite the low scoop).* |
| **Low-to-High Rising Diagonal (`DR → UL`)** | Weapon dragged low-right, uppercuts high-left | **EVADES** | **HIT (Clipped!)** | Low-right scoop catches Right lean; leaning Left clears. |
| **Vertical Overhead Chop / Smash** (`U → D`) | Weapon raised straight overhead with both hands | **EVADES** | **EVADES** | Centered vertical plane misses both Left and Right leans. |
| **Vertical Rising Uppercut / Straight Thrust** (`D → U` or Center Lunge) | Blade thrust straight down-center | **EVADES** | **EVADES** | Centered thrust misses both Left and Right leans. |
| **Shield Bash / Face Kick / Jumping Stomp** | Titan pulls shield back, raises boot, or leaps | **EVADES** *(unless side-sweeping)* | **EVADES** *(unless side-sweeping)* | **Unblockable & Unparryable** — Dodge is mandatory! |
| **Ogre / Brute Straight Gut Punch or Double-Arm Wide Clap** | Massive fist chambered center-mass or wide 2-arm sweep | **HIT (Undodgeable!)** | **HIT (Undodgeable!)** | Tracks player dodge leans; **must be Shield Blocked**! |

---

### 4.2 Shield Block Mechanics

#### Shield HP Pool & Drain Formula
- **Maximum Shield HP:**
  $$\text{MaxShieldHP} = \text{PlayerShieldStat} + \text{EquippedShieldBonus}$$
  *(At Level 1 with Base Shield `10` + Wooden Shield `+9`, `MaxShieldHP = 19`, matching the integer displayed inside the bottom-center Shield icon).*
- **Activation & Release:**
  - `TouchDown` on Center Shield icon raises the shield in **2 frames (`33 ms`)**.
  - Releasing the button lowers the shield in **4 frames (`67 ms`)**.
- **Flat Shield Point Drain per Blocked Attack:**
  In IB1, blocked attacks subtract **flat integer Shield Points** (NOT raw enemy HP damage):
  $$\text{ShieldDrain} = \max\!\left(1,\; \left\lfloor \frac{\text{BaseSwingShieldDrain} + \lfloor \text{BloodlineIndex} / 4 \rfloor}{\text{HasBluntShieldMod} ? 2 : 1} \right\rfloor \right)$$
  where:
  - `BaseSwingShieldDrain = 1` for light/fast weapon slashes and jabs.
  - `BaseSwingShieldDrain = 2` for standard medium sword/axe strikes and Ogre/Brute punches.
  - `BaseSwingShieldDrain = 3` for heavy two-handed cleaves and mace slams (scaling up to `4–6` points per hit in high Bloodlines / NG+).
  - Shields with heavy/blunt reinforcement descriptions (e.g., *Iron Guard*) apply `HasBluntShieldMod = true` against heavy/blunt strikes.

#### Elemental Bleed-Through vs. Elemental Resistance Shields
When Siris successfully blocks an attack from a Titan whose weapon deals `PhysDmg` + `ElemDmg` of element `E`:
1. **Physical Damage:** `100%` absorbed by the shield (costs `ShieldDrain` points from `ShieldHP`; `0` physical damage to `PlayerHP`).
2. **Elemental Chip Damage (`Bleed-Through`):**
   - Check if `EquippedShield.Resistances` (or `EquippedArmor`/`Helmet` passive resist if any, though in IB1 elemental resistances live primarily on **Shields**) contains element `E`:
   - **If Shield resists `E`:** `ElemBleedDamage = 0` (`Blocked!` with elemental ward flash).
   - **If Shield does NOT resist `E`:** **`100%` of `TitanElemDmg` bypasses the shield and is subtracted directly from `PlayerHP`** (playing fire/ice/lightning/poison hit VFX on Siris even while blocking!).
   - *(Sequel Distinction: In IB1 there is NO "Perfect Block" timing mechanic to negate elemental bleed without a resistant shield—Perfect Block was added in IB2).*

#### Shield Break (`Shield Broken!`) & Between-Battle Regeneration
- **Shield Shatter Event:** If an incoming blocked blow reduces `ShieldHP` to `<= 0` (`ShieldHP_before > 0` and `ShieldHP_before - ShieldDrain <= 0`):
  1. `ShieldHP` clamps to `0`.
  2. Loud wood/metal shatter SFX + shard particle burst + **`Shield Broken!`** banner.
  3. If `OverflowRatio = max(0, ShieldDrain - ShieldHP_before) / ShieldDrain > 0`, Siris takes **`0.50 * OverflowRatio * TitanPhysDmg` + `100%` unresisted `TitanElemDmg`** and enters a brief `0.35s` guard-break stagger.
  4. For the remainder of the current duel, the Center Block button displays a **cracked red shield with `0`** and ignores hold inputs (forcing the player to rely purely on **Dodge**, **Parry**, **Super**, or **Shield Magic (`| |`)**!).
- **Shield Magic Restoration (`| |`):** Casting a `Shield` ring spell mid-battle restores `ShieldHP` (even un-breaking a shattered `0` shield back into active service!).
- **Between-Battle Regeneration:** At the start of every new battle (including both standard Castle Campaign AND Survival Mode), `ShieldHP` automatically resets to `MaxShieldHP` (`100%`).

#### Unblockable Attacks (`GUARD_CRUSH_UNBLOCKABLE`)
Attempting to hold Block against a **Shield Bash**, **Face Kick**, **Foot Stomp / Shockwave**, **Grab / Bite**, or **Colossal Overhead Guard-Crush** bypasses the shield completely:
- Deals **`100%` full `TitanPhysDmg + TitanElemDmg`** directly to `PlayerHP`, knocks Siris out of block stance into `PlayerHitStagger`, and deducts `2` durability points from `ShieldHP`.

---

### 4.3 Parry Mechanics

#### Active Parry Timing Window
Each parryable enemy swing (`parryable == true`) defines an active parry window anchored just prior to the impact frame `t_impact`:
- **Parry Window Start:** `t_impact - 0.24s` (`14 frames` before impact on standard swings; `0.20s` / `12 frames` on fast endgame bosses like Raidriar & Kuero).
- **Parry Window End:** `t_impact + 0.03s` (`2 frames` grace at contact).
- **Total Window Width:** `230 ms – 270 ms`.
- **Too Early (`t < t_impact - 0.24s`):** If still in early windup (`scratchable`), registers as `Scratch!`; if in late un-scratchable windup (`[t_impact - 0.42s, t_impact - 0.24s)`), Siris whiffs/commits to a premature swing and **gets hit cleanly** (`PlayerHitStagger`)!
- **Too Late (`t > t_impact + 0.03s`):** Titan's blow lands first (`PlayerHitStagger`).

#### Exact Vector Angle Math (Canonical Opposing Parry + IB1 Colinear Axis Behavior)
Let `U_enemy` be the normalized 2D screen-space travel vector of the Titan's incoming blade at impact (e.g., if the Titan swings from Screen-Left to Screen-Right, `U_enemy = (+1, 0)`), and let `U_player` be the normalized 2D swipe vector of the player's finger.

1. **Canonical Opposing Parry (`Normal Parry` — Taught by Tutorial):**
   The player swipes **directly into / against** the incoming blade (`U_player ≈ -U_enemy`, `dot(U_player, U_enemy) <= -cos(45°) = -0.7071`), crossing blades head-on (`180° ± 45°`):
   - Enemy swings `Left → Right`: Player swipes `Right → Left` (`DIR_L`).
   - Enemy swings `Right → Left`: Player swipes `Left → Right` (`DIR_R`).
   - Enemy chops `Up → Down` (overhead): Player swipes `Down → Up` (`DIR_U`).
   - Enemy uppercuts `Down → Up`: Player swipes `Up → Down` (`DIR_D`).
   - Enemy chops diagonally `Up-Left → Down-Right`: Player swipes `Down-Right → Up-Left` (`DIR_UL`).
   - Enemy chops diagonally `Up-Right → Down-Left`: Player swipes `Down-Left → Up-Right` (`DIR_UR`).

2. **Authentic IB1 Engine Axis-Intersection Check ("Freak" / Colinear Parry):**
   In `SwordGame` (IB1), the blade-plane intersection test checks whether the player's swing plane aligns colinearly with the incoming attack's swing plane rather than perpendicular (`90°`) to it:
   $$|\mathbf{U}_{\text{player}} \cdot \mathbf{U}_{\text{enemy}}| \ge \cos(45^\circ) \approx 0.7071$$
   - **Result:** Swiping along the **exact same axis** — either **opposing** (`180° ± 45°`, canonical) OR **same-direction** (`0° ± 45°`, community-dubbed "freak parry") — satisfies `|dot| >= 0.7071` and registers a valid `Parry!`, whereas swiping **perpendicular** (`90° ± 45°`, e.g., swiping `Left/Right` against an `Up/Down` overhead chop) yields `|dot| < 0.7071` and **FAILS** to parry!
   - **Engineering Implementation Rule:** Use `abs(dot(U_player, U_enemy)) >= 0.7071` as the default `1:1 Authentic IB1 Mode` parry check (and expose a boolean `strictOpposingParryOnly` debug flag that checks `dot(U_player, U_enemy) <= -0.7071`). Notice `cos(45°) = 0.7071` also explains why slightly slanted horizontal swipes naturally catch adjacent shallow diagonal swings!

#### IB1 Parry Grades & Multi-Parry Chains
- **Single Unified Parry Grade in IB1:** Unlike *IB2* and *IB3* (which added *Great Parry* and *Perfect Parry* tiers with `+1` stab/break points), **IB1 has only ONE parry grade (`Parry!`)**. Every valid parry inside `[t_impact - 0.24s, t_impact + 0.03s]` completely negates all physical AND elemental damage (`0` HP lost, `0` Shield lost) and adds **`+10%` Super Meter**.
- **Multi-Parry Enemy Chains (`Parry!` vs. `Parry Break!!`):**
  - Each Titan combo string consists of `N` chained strikes (`N = 1..3` in early Bloodlines; `N = 3..6` on Assassins, Deathless Kings, Zero Mech, and Raidriar).
  - Parrying strike `k < N` (unless that specific swing has `triggersBreakOnDefense.parry = true`) produces sparks, camera jolt, metallic ring SFX, and the **`Parry!`** popup, while the Titan smoothly redirects momentum into strike `k + 1`!
  - Parrying strike `N` (or any heavy swing flagged `triggersBreakOnDefense.parry = true`) knocks the Titan off-balance, displays **`Parry Break!!`**, and opens the `2.35s–2.95s` `BreakStunWindow`!

---

## 5. Special Combat States

### 5.1 Blade Clash / Sword Lock QTE (`TAP!`)

```mermaid
sequenceDiagram
    participant P as Player Input
    participant E as Combat Engine
    participant T as Titan AI / Camera

    P->>E: Valid Parry Swipe on Heavy Weapon Strike
    E->>E: Roll RNG < swing.clashChanceOnParry (25%) & ClashCooldown == 0
    E->>T: Lock Blades! Snap Camera to Side-Profile Close-Up
    E->>P: Show Pulsing "TAP!" Icon + Hidden Tug-of-War Value M = 0.50
    loop Every Frame (dt = 16.67ms, max 3.50s)
        T->>E: M -= PushDecayRate * dt
        opt Player Taps Anywhere on Screen
            P->>E: TouchDown Event (Multi-touch supported)
            E->>E: M += TapImpulse
        end
    end
    alt M >= 1.00 (Clash Victory!)
        E->>T: Shove Titan Back! Grant +25% Super Meter
        E->>P: Spawn 1-3 Chained Blue Stab Circles OR Enter 2.65s BreakStunWindow
    else M <= 0.00 or Timer >= 3.50s (Clash Defeat!)
        T->>P: Break Guard & Land Unavoidable Heavy Slash (1.25x TitanPhysDmg)
    end
```

- **Trigger Conditions:**
  1. Player executes a valid `Parry` against a `WEAPON_HEAVY` swing (or scripted boss clash trigger on Raidriar / Deathless Kings).
  2. `ClashCooldown == 0` (minimum `18.0s` cooldown between Sword Clashes so clashes don't trigger repeatedly every combo).
  3. Random roll `< clashChanceOnParry` (`0.25` default on heavy swings; `1.00` on scripted boss phase transitions).
- **Tug-of-War Meter Math:**
  - Normalized clash state `M ∈ [0.00, 1.00]`, initialized at **`M = 0.50`**.
  - Visual Feedback: The locked swords physically grind closer to Siris's face as `M → 0.0` or push toward the Titan's throat with bright sparks as `M → 1.0`, accompanied by a pulsing **`TAP!`** badge at bottom-center (`(W/2, 64)`). **Taps anywhere on the screen register** (including alternating two-finger drumming!).
  - **Titan Push Rate (`PushDecayRate`):** Scales with Bloodline / Titan Level:
    $$\text{PushDecayRate} = \text{ clamp}\!\left(0.32 + 0.004 \times \text{TitanLevel},\; 0.32,\; 0.68\right)\text{ per second}$$
  - **Player Tap Impulse (`TapImpulse`):** **`+0.085` per `TouchDown`** (capped at `14 taps/sec` input ceiling to prevent hardware touch-bounce exploits).
    - *Verification:* At Level 1 (`PushDecayRate = 0.32/s`), tapping at a casual `6 taps/s` yields net `+0.19/s`, winning in `~2.6s`; drumming at `10 taps/s` wins in **`~0.95s`**. Against Level 90+ Titans (`PushDecayRate = 0.68/s`), the player needs **`> 8 taps/s`** (`8 * 0.085 = 0.68/s`) to overpower the Titan, matching veteran multi-finger drumming in high Bloodlines!
  - **Timeout (`3.50s`):** If neither `0.00` nor `1.00` is reached within `3.50s`, resolve `M >= 0.50` as **Win** and `M < 0.50` as **Loss**.
- **Outcomes:**
  - **Win (`M >= 1.00`):** Siris kicks/shoves the Titan back (`0` damage taken), adds **`+25%` Super Meter**, and either spawns **1–3 sequential Blue Stab Reticles** (`50%` chance) or immediately opens a **`2.65s` `BreakStunWindow`**.
  - **Loss (`M <= 0.00`):** Titan overpowers Siris and lands an unavoidable heavy slash dealing **`1.25 * TitanPhysDmg + TitanElemDmg`**.

---

### 5.2 Super Move System

#### Super Meter Charging Formula (`SuperMeter ∈ [0.0, 100.0]`)
- Unlike Shield HP, **`SuperMeter` persists across battles within a Bloodline** (and resets to `0%` only upon using Super or starting a new Bloodline; in Arena Multiplayer it charges via combat & Sword Clash wins).
- **Base Charge Events** (multiplied by `SuperChargeMultiplier` from Helmet/Gear enchantments: `None = 1.0x`, `SuperCharge+ = 1.25x`, `SuperCharge++ = 1.50x`, `SuperCharge+++ = 1.75x`):

| Combat Action | Base Super Gain | Notes |
| :--- | :---: | :--- |
| **Landed Standard Slash / Combo Hit** | `+4.0%` | Combo finishers (`Huge`/`Mega`/`Ultra`) grant `+8% / +10% / +12%`. |
| **Landed `Scratch!` Hit** | `+2.5%` | Fast way to top off meter at `98%`. |
| **Landed `Stab!` Weak-Point Hit** | `+8.0%` | Applies per stab reticle hit. |
| **Successful `Parry!`** | `+10.0%` | Highest skill-based defensive charge source. |
| **Successful `Dodge!`** | `+4.0%` | Granted only when an enemy swing actually passes through dodge i-frames. |
| **Successful `Blocked!` Hit** | `+2.5%` | Granted on shield impact if shield does not shatter. |
| **Taking Direct HP Damage** | `+35.0% * (DmgTaken / MaxPlayerHP)` | Comeback mechanic (losing `50%` of MaxHP adds `+17.5%` Super). |
| **Winning a Sword Clash QTE** | `+25.0%` | *(In v1.3 Arena Multiplayer, winning a Clash grants `100%` instant Super!).* |

#### Activating & Resolving the IB1 Super Move
*(Important IB1 vs. IB2/IB3 Distinction: In IB2/IB3, Light weapons do multi-stabs, Heavy weapons do slashes, and Dual weapons do rapid cuts during Super. In **IB1**, there is only Sword & Shield, and Super Move always executes the iconic **Shockwave Stun → Slow-Mo Free Slash Flurry → Dizzy Stars** sequence!)*

1. **Activation & Interrupt Rules:**
   - Available whenever `SuperMeter >= 100.0` and Siris is NOT dead (`PlayerHP > 0`), NOT locked inside an active `SwordClashQTE`, and NOT mid-hit-stagger knockdown.
   - **Interrupt Power:** Tapping Super during `NeutralStandoff`, `TitanWindup`, OR early `TitanActiveSwing` **immediately cancels the Titan's attack** (granting Siris full invulnerability from frame 0 of activation!) and resets `SuperMeter = 0.0`.
2. **Phase 1 — Blinding Energy Burst (`0.45s`):**
   - Siris raises his sword and unleashes a radial blue-white shockwave flash + bass boom that blasts the Titan backward into a helpless reel.
3. **Phase 2 — Slow-Motion Free-Slash Window (`1.80s` real-time at `0.40x` world time scale):**
   - Screen desaturates slightly with glowing radial bloom; Siris's slash animations run accelerated relative to the slowed Titan, allowing **5 to 6 rapid directional slashes** (including a full `5-Hit Ultra Hit!` combo inside the Super flurry itself!).
4. **Phase 3 — Post-Super Dizzy State (`2.50s`):**
   - When slow-motion ends, the Titan slumps forward with **circling yellow/white Dizzy Stars** around their head for a full **`2.50s` `BreakStunWindow`**, guaranteeing a follow-up **`5-Hit Ultra Hit!`** before the Titan regains guard!

---

### 5.3 Magic Casting in Combat

#### Magic Ring Readiness & Cooldown Formula
- Equipping a Magic Ring enables the top-right **Magic Icon**, which begins each battle **fully charged (`100%`)**.
- After casting a spell, the Ring enters a real-time **Cooldown Timer (`T_cooldown`)** governed by the Ring's base cooldown tier (`BaseCooldownSec`, typically `25s – 45s`) and the player's total **`Magic` Stat**:
  $$T_{\text{cooldown}} = \max\!\left(1.5\text{s},\; \text{BaseCooldownSec} \times \left(1 - \frac{\text{MagicStat}}{185}\right)\right)$$
  - At starting `Magic = 10`: `~95%` of base cooldown (`~24s–43s`).
  - At `Magic = 90`: `~51%` of base cooldown (`~13s–23s`).
  - At `Magic >= 180`: Clamps to the **`1.5s` animation floor** (recharging almost immediately as the spell cast animation finishes — faithfully reproducing IB1's famous high-Magic "Insta-Cast" build!).

#### Step-by-Step Casting Pipeline
1. **Tap Magic Icon (`Ready`):**
   - Can be tapped during `NeutralStandoff`, `TitanWindup`, or `BreakStunWindow` (disabled during `SwordClashQTE` or `PlayerHitStagger`).
   - World simulation enters **`0.12x` deep slow-motion**, camera dollies in slightly, and a translucent glowing **Rune Drawing Canvas** (`2.00s` real-time countdown ring) overlays the screen.
2. **Trace Rune Symbol (`Single-Stroke or Multi-Stroke`):**
   - Player draws glowing cyan-white ink trails on the canvas.
   - Multi-stroke runes (`Shield | |`, `Poison X`, `Heal |_|` if lifted) wait **`0.32s` after `TouchUp`** before evaluating in case a second stroke is started, OR evaluate immediately as soon as the stroke matches an equipped spell on the active Ring with confidence `>= 0.80`!
   - **Fizzle Rule:** If the drawn shape matches none of the spells on the **currently equipped Ring** (you can ONLY cast spells granted by your equipped Ring, even if you know another Ring's symbol!) or the `2.00s` timer expires, the canvas closes with a fizzle sound **without consuming the Ring's charge** (`MagicMeter` remains `100%`, returning immediately to combat).
3. **Cast Animation & Guaranteed Interrupt (`0.90s`):**
   - On valid match, `MagicMeter` resets to `0%` (starting `T_cooldown`), Siris thrusts his Ring hand forward with elemental VFX, **interrupting any active Titan windup/combo**, applying the spell effect, and returning to `NeutralStandoff`. *(Note: Offensive magic interrupts the Titan's swing, resetting them to `NeutralStandoff` rather than opening a physical `BreakStunWindow`).*

#### Complete IB1 Magic Rune Gesture Table (`$1` / `$P` Recognizer Templates)

| Spell Element / Type | Visual Rune Symbol | Stroke Count | Canonical Drawing Path | Recognizer Acceptance Rule (Forgiving IB1 Match) | Combat Effect Category |
| :--- | :---: | :---: | :--- | :--- | :--- |
| **`Fire`** | **`O`** (Circle) | 1 | Closed loop (CW or CCW) | Closed loop (`start-to-end dist < 0.35 * bbox_diag`, total turning angle `270°–450°`) | Instant Fire Burst Damage |
| **`Ice`** | **`┐` / `\|`** (Hooked Corner or Vertical Line) | 1 | Official IB1 Ring UI hooked corner `┐` (`Right → Down`) OR straight vertical line `\|` (`Top → Bottom` / `Bottom → Top`) | Accepts **both** `┐` (`Right` horizontal lead-in + `~90°` turn into long downward vertical stem) AND straight vertical `\|` (`width / height < 0.30`, straightness `>= 0.82`, `90° ± 25°`) | Instant Ice Burst Damage + Chill Slow (`0.85x` anim speed for `5s`) |
| **`Shock`** *(Lightning)* | **`/_ /`** (`Z` / Lightning Bolt) | 1 | Diagonal down-left → horizontal/up-right → diagonal down-left (3-segment zig-zag) | 2 sharp interior vertices (`angle < 105°`) forming a `Z`, `N`, or lightning bolt | Initial Shock Hit + Electrified DoT (`5s`) + Micro-Jolt |
| **`Poison`** | **`X` / Hourglass** (`\ /` crossed) | 1 or 2 | Crossing `X` (`\` then `/`), or continuous hourglass `\ _ /` loop | Two intersecting diagonal segments (2-stroke `X` OR 1-stroke figure-8/hourglass) | Initial Poison Hit + Toxic DoT (`8s`) |
| **`Light`** | **`/\`** (Caret / Triangle) | 1 (or 2) | Up-right then down-right (`/\`, optional base `/_\`) | Single upward apex peak (`y_apex` at top `20%` of bbox, rising left leg + falling right leg) | Initial Light Flash + Searing Light DoT (`5s`) |
| **`Dark`** | **`\/`** (`V` Shape) | 1 | Down-right then up-right (`\/`) | Single downward valley vertex (`y_valley` at bottom `20%` of bbox, falling left leg + rising right leg) | Instant Heavy Dark Burst Damage |
| **`Heal`** | **`\|_\|`** (Open Top Box / `U`-Cup, or Closed Square) | 1 (or 3) | Down → Right → Up (`|_|`) or 4-sided box `[]` | 2 bottom corners (`~90°` turns) forming a wide `U`/bracket (`width/height ∈ [0.45, 2.2]`) or closed rectangle | Instant Player HP Restore |
| **`Shield`** | **`∩` / `\| \|`** (Top-Closed Arch or Two Parallel Lines) | 1 or 2 | Official 1-stroke top-closed arch `∩` (`Up → Right → Down`) OR 2 parallel vertical strokes `\| \|` | Accepts **both** 1-stroke arch/inverted-`U` `∩` (2 top corners / rounded top cap with two downward legs) AND 2 parallel vertical strokes `\| \|` separated by `dx > 24 pt` | Instant Player `ShieldHP` Restore (repairs broken shield!) |
| **`Drain`** *(Weapon/Resist Attribute — NOT a Ring Spell)* | *None (Passive Gear Element)* | N/A | In canonical IB1 v1.0–v1.4, **`Drain` does NOT appear as a castable spell on any of the 23 Magic Rings**; it is strictly a weapon life-steal / shield resistance attribute | N/A (Triggers automatically on landed sword strikes when wielding a `Drain`-element weapon) | Weapon `ElemHitDmg` heals `PlayerHP` for `100%` of unresisted `Drain` damage dealt |

---

## 6. Stats, Damage, Elemental Affinities & Status Effects

### 6.1 Exact IB1 Player Stat Formulas
At **Level 1 (Bloodline 1 Start)**, Siris begins with base unallocated/innate attributes plus starter equipment (`Steel Sword +4 Atk`, `Wooden Shield +9 Shd`, `Steel Helm +2 HP [LifeDrop+]`, `Leather Armor +6 HP`):

| Stat Name | Base Value (Lv 1 Innate) | Per-Point Scaling Formula (IB1 Exact!) | Starter Gear Bonus | Lv 1 Total | Sequel Difference Note |
| :--- | :---: | :--- | :---: | :---: | :--- |
| **Health** | `2` (`120 HP` innate baseline) | **`MaxPlayerHP = 60 × (BaseHealth + GearHealth)`** (`+60 HP` per Health point) | `+2` (Steel Helm) + `+6` (Leather Armor) = `+8` (`+480 HP`) | `600 HP` (`10 × 60 HP`) | In *IB2/IB3*, Health was nerfed to `+50 HP` per point; **IB1 is strictly `+60 HP` per point**! |
| **Attack** | `10` | **`BasePhysDmg = BaseAttack + WeaponAttackBonus`** (`+1` physical damage per point) | `+4` (Steel Sword) | `14` Raw Damage per `1.0x` hit | Linear `+1` per point across all Bloodlines. |
| **Shield** | `10` | **`MaxShieldHP = BaseShield + ShieldItemBonus`** (`+1` block point per point) | `+9` (Wooden Shield) | `19` Shield Points | Flat integer block pool. |
| **Magic** | `10` | **`SpellMultiplier = 1.00 + 0.01 × max(0, TotalMagic - 10)`** *(Official Epic Manual: "Every point after 10 in Magic does an additional percent of damage")* + Cooldown reduction | `+0` (No Ring equipped at BL1 start) | `10` (`1.00x` base spell power) | Scales BOTH spell potency (`+1%` per point above 10, uncapped!) AND Ring recharge speed. |

### 6.2 Physical + Elemental Weapon Damage Formula
Every landed player sword strike computes total damage from **Physical** and **Elemental** components separately:

$$\text{PhysHitDmg} = \left\lfloor \left(\text{PlayerAttackStat} + \text{WeaponPhysBonus}\right) \times M_{\text{move}} \right\rfloor$$

$$\text{ElemHitDmg} = \left\lfloor \text{WeaponElemBonus} \times M_{\text{elem}}(\text{WeaponElem}, \text{Titan}) \times M_{\text{elem\_move}} \right\rfloor$$

$$\text{TotalHitDmg} = \max(1, \text{PhysHitDmg}) + \text{ElemHitDmg}$$

Where the **Move Multipliers** `(M_move, M_elem_move)` are:

| Strike Type | Physical Multiplier `M_move` | Elemental Multiplier `M_elem_move` | Notes |
| :--- | :---: | :---: | :--- |
| **Neutral Blocked Slash** | `0.00x` | `0.00x` | Deflected by Titan guard (`0` damage). |
| **`Scratch!` (Windup Chip)** | **`0.20x`** (`min 1`) | **`1.00x`** | Full weapon elemental bonus still applies on Scratches! |
| **Normal Open Hit (Hits 1–4)** | **`1.00x`** | **`1.00x`** | Standard slash inside `BreakStunWindow` or `Super` flurry. |
| **`HUGE HIT!` (Hit 3 Finisher)** | **`2.00x`** | **`1.00x`** | `200%` physical damage on final strike. |
| **`MEGA HIT!` (Hit 4 Finisher)** | **`2.50x`** | **`1.00x`** | `250%` physical damage on final strike. |
| **`ULTRA HIT!` (Hit 5 Finisher)** | **`3.00x`** | **`1.00x`** | `300%` physical damage on final strike. |
| **`Stab!` (Blue Weak-Point Circle)** | **`2.00x`** | **`0.00x`** | Official IB1 rule: Stab deals **2x raw physical damage only** (excludes weapon elemental bonus). |
| **Finishing Bonus Overkill Slash** | **`1.00x`** | **`1.00x`** | Post-0-HP frantic slashes (tracked for bonus XP/Gold). |

### 6.3 Elemental Opposition Pairs & Resistance Multipliers `M_elem`
IB1 organizes its **6 combat damage elements** into **3 mutually opposing pairs**:
1. **`Fire` ↔ `Ice`**
2. **`Shock` ↔ `Poison`**
3. **`Light` ↔ `Dark`**

*(Plus special weapon/ring properties: `Drain` life-steal, and multi-elemental / unresisted endgame weapons such as **The Infinity Blade**, whose `+200` / NG+ bonus damage is unresisted arcane/pure energy!).*

| Titan Elemental Profile vs. Incoming Element `E` | Multiplier `M_elem` | HUD Feedback |
| :--- | :---: | :--- |
| **Titan is Weak to `E`** *(e.g. Titan has opposing innate element, like Fire Titan hit by Ice)* | **`2.00x`** | Large elemental burst VFX + bonus damage numbers |
| **Titan is Neutral to `E`** | **`1.00x`** | Standard elemental hit VFX |
| **Titan Resists `E`** *(Partial Defense Badge)* | **`0.50x`** | Muffled spark + halved elemental component |
| **Titan is Immune to `E`** *(Immunity Shield Badge shown in `!` Inspect)* | **`0.00x`** | **`IMMUNE!`** popup banner; `0` elemental/magic damage dealt! |

### 6.4 Magic Spell Potency & Status Effect Tick Table

Each Ring spell has a **Spell Level (`Tier 1` through `Tier 6+` in NG+)** with a base magnitude `SpellBase(Tier)`:
- **Offensive Burst Spells (`Fire`, `Ice`, `Dark`):**
  $$\text{SpellTotalDmg} = \left\lfloor \text{SpellBase}(\text{Tier}) \times \left(1 + 0.01 \times \max(0, \text{MagicStat} - 10)\right) \times M_{\text{elem}}(E, \text{Titan}) \right\rfloor$$
- **Sustained Status / DoT Spells (`Shock`, `Poison`, `Light`):**
  Deal **`40%` upfront impact damage** immediately on cast + **`60%` distributed across `1.0s` status ticks** (or `75%` upfront + `50%` DoT = `1.25x` total value for patience):

| Element / Spell | Base Tier 1–5 Values (`SpellBase`) | Upfront Impact | Status Effect / Over-Time Behavior in IB1 |
| :--- | :---: | :---: | :--- |
| **`Fire`** | `120 / 220 / 350 / 520 / 750` | `100%` Instant | Ignites Titan visually for `2.0s`; pure instant burst damage (highest raw burst alongside Dark). |
| **`Ice`** | `110 / 200 / 320 / 480 / 700` | `100%` Instant | Frost impact burst + **Chill**: slows Titan attack animation speed to **`0.85x`** for **`5.0s`** (widening Parry/Dodge reaction windows!). |
| **`Shock`** | `130 / 240 / 380 / 560 / 800` | `50%` Instant | **Electrified (`5.0s`, 5 ticks @ 1/s):** Deals `15%` of `SpellBase * SpellMult * M_elem` per second (`125%` total) with electric arc VFX. |
| **`Poison`** | `140 / 260 / 410 / 600 / 860` | `35%` Instant | **Poisoned (`8.0s`, 8 ticks @ 1/s):** Deals `12.5%` per second (`135%` total highest cumulative damage if allowed to tick out). |
| **`Light`** | `130 / 240 / 380 / 560 / 800` | `50%` Instant | **Searing Light (`5.0s`, 5 ticks @ 1/s):** Deals `15%` per second (`125%` total) + blinding white flare. |
| **`Dark`** | `135 / 250 / 400 / 580 / 830` | `100%` Instant | Heavy shadow explosion; pure instant burst damage. |
| **`Heal`** | `150 / 275 / 425 / 600 / 850` | Instant Self | Restores `floor(HealBase * SpellMult)` directly to `PlayerHP` (clamped to `MaxPlayerHP`). |
| **`Shield`** | `12 / 22 / 35 / 50 / 75` Shield Pts | Instant Self | Restores `floor(ShieldSpellBase * SpellMult)` to `ShieldHP` (clamped to `MaxShieldHP`; **repairs broken `0` shield!**). |
| **`Drain`** *(Weapon Life-Steal Attribute)* | Weapon `+Elem` Stat *(Not a Ring Spell)* | `100%` Instant on Sword Hit | Passive weapon/shield element (never on IB1's 23 Magic Rings): deals `ElemHitDmg` to Titan AND heals `PlayerHP` by **`100%` of actual `Drain` damage dealt** (if Titan is Immune, heals `0`). |

---

## 7. Combat Callouts, Finishing Bonus & XP Progression Math

### 7.1 Complete In-Combat Floating Banner Callouts (IB1)
During a duel, IB1 renders stylized metallic-gold / crimson banner popups at upper-center / mid-screen for mechanical feedback (NOT randomized pre-battle XP quests):

| Banner Text | Trigger Condition | Color / Audio Cue |
| :--- | :--- | :--- |
| **`Parry!`** | Deflected a parryable weapon strike mid-chain | Silver-white text + sharp blade ring |
| **`Parry Break!!`** | Parried final strike of chain or break-flagged heavy swing | Gold text + deep resonant stagger chord |
| **`Dodge!`** | Evaded an enemy swing via Left/Right Dodge | Cool blue-white text + whoosh |
| **`Dodge Break!!`** | Evaded final strike of chain, staggering Titan | Gold text + stagger chord |
| **`Blocked!`** | Absorbed attack on Shield (`ShieldHP > 0`) | Steel-grey text + shield thud |
| **`Block Break!`** | Absorbed final strike of chain on Shield, staggering Titan | Gold text + stagger chord |
| **`Shield Broken!`** | `ShieldHP` reduced to `0` | Crimson warning text + wood/iron shatter |
| **`Scratch!`** | Grazing hit landed during Titan windup (`0.20x` Phys) | Small white italic text + light slice |
| **`Stab!`** | Tapped blue weak-point reticle (`2.0x` Raw Phys + Stun) | Bright cyan-gold text + flesh pierce SFX |
| **`HUGE HIT!`** | Completed 3-hit `A, -A, A` combo (`2.0x` final hit) | Gold text + bass impact |
| **`MEGA HIT!`** | Completed 4-hit `A, A, -A, -A` combo (`2.5x` final hit) | Larger orange-gold text + heavy boom |
| **`ULTRA HIT!`** | Completed 5-hit 4-direction cross combo (`3.0x` final hit) | Massive glowing gold text + slow-mo crash |
| **`IMMUNE!`** | Hit Titan with an element they are `100%` Immune to | Grey/red warning text + dull clank |
| **`SUPER READY!`** | `SuperMeter` reached `100%` | Glowing white-blue pulse near top-left |
| **`FINISHING BONUS!`** | Titan HP dropped to `0` — prompts frantic post-KO slashes! | Flashing gold prompt across center screen |

### 7.2 Post-KO "Finishing Bonus" Overkill Phase (`TitanHP <= 0`)
The instant a blow reduces `TitanHP` to `0` (unless killed by a scripted cinematic boss execution like stabbing the God-King with the Infinity Blade):
1. `TitanHP` clamps to `0`; the Titan lurches upright in a dazed, slow-motion death stagger (`0.35x` speed) for **`1.75 seconds` real-time**.
2. **`FINISHING BONUS!`** flashes on screen.
3. All player swipe cooldowns are halved (`0.16s` per slash), allowing the player to swipe **frantically in any directions** to land **up to `8–12` rapid Overkill Hits** before the `1.75s` timer ends and the Titan collapses!
4. Every landed Overkill slash increments `OverkillHits` (`+2%` Bonus XP per hit, up to `+20%`, plus `+5–25` bonus Gold per hit scaling with Bloodline!).

### 7.3 Exact IB1 Post-Battle Victory XP Formula
In IB1, **all XP is calculated on the Post-Battle Victory Screen** from the defeated Titan's level plus **five performance modifiers** (verified against Robyrt / RPGillespie IB1 GameFAQs breakdowns):

$$\text{BaseBattleXP} = 75 + 35 \times \text{TitanLevel}$$

$$\text{BattleBonusXP} = \left\lfloor \text{BaseBattleXP} \times \left( B_{\text{speed}} + B_{\text{shield}} + B_{\text{super}} + B_{\text{magic}} + B_{\text{finish}} \right) \right\rfloor$$

$$\text{TotalXP} = \left\lfloor \left(\text{BaseBattleXP} + \text{BattleBonusXP}\right) \times M_{\text{XP\_Gear}} \right\rfloor$$

| IB1 Victory Screen Modifier | Variable | Exact Calculation Rule | Max Bonus Share |
| :--- | :---: | :--- | :---: |
| **1. Kill Speed** *(Largest modifier!)* | `B_speed` | `0.30 * clamp(1.0 - (BattleDurationSec - 15.0) / 75.0, 0.0, 1.0)` — Full `+30%` if killed in `<= 15s`; linearly decays to `0%` at `>= 90s`. | **`+30%`** |
| **2. Damage Dealt / Finishing Bonus** | `B_finish` | `0.02 * min(10, OverkillHits) + 0.05 * clamp(MaxComboTierReached / 3, 0, 1)` — Rewards frantic post-KO `Finishing Bonus!` slashes (`+2%` each up to `+20%`) + combo mastery (`+5%`). | **`+25%`** |
| **3. Shield Meter Remaining** | `B_shield` | `0.15 * (ShieldHP_End / MaxShieldHP)` — Full `+15%` if you never blocked (`100%` shield intact via pure Parries/Dodges); `0%` if shield broke. | **`+15%`** |
| **4. Super Used** | `B_super` | `+0.10` (`+10%`) per Super Move activated during the battle (capped at `+15%`). | **`+15%`** |
| **5. Magic Used** | `B_magic` | `+0.075` (`+7.5%`) per Magic Spell successfully cast during the battle (capped at `+15%`). | **`+15%`** |
| **Gear `XP+` Enchantment** | `M_XP_Gear` | `1.00` default; `XP+ = 1.25x`, `XP++ = 1.50x` (from Helmets/Rings with XP bonus). | Multiplier |

#### How `TotalXP` Splits Across Item Mastery & Character Level XP (Canonical IB1 `1/N` Slot Split!)
In IB1, `TotalXP` earned from a battle is **split evenly** across the `N` currently occupied equipment slots (`N = 5` when Weapon, Shield, Helmet, Armor, and Magic Ring are all equipped = **`20%` per slot**; `N = 4` before purchasing your first Magic Ring = **`25%` per slot**):

$$\text{SlotShareXP} = \left\lfloor \frac{\text{TotalXP}}{N} \right\rfloor$$

1. **Unmastered Equipped Slot (`MasteryXP_i < MasteryTargetXP_i`):**
   - Absorbs `AbsorbedXP_i = min(SlotShareXP, MasteryTargetXP_i - MasteryXP_i)` into both its individual **Item Mastery Bar** AND Siris's **Character Level XP Bar**.
   - If `MasteryXP_i` reaches `MasteryTargetXP_i` (**`MASTERED!`**), that item immediately awards **`+1 Bonus Skill Point`** (on top of the **`+2 Skill Points`** granted whenever Siris's Character Level bar fills).
2. **Already-Mastered Equipped Slot (`MasteryXP_i == MasteryTargetXP_i`):**
   - **Discards / wastes its entire `SlotShareXP` (`20%` share)**, highlighted in **red** on the Post-Battle Victory Summary screen (`+0 XP` to Mastery and `+0 XP` to Character Level!).
3. **Resulting Character Level XP Formula:**
   Wearing `M` already-mastered items out of `N` equipped slots yields:
   $$\text{CharacterXPGained} = \sum_{i \notin \text{Mastered}} \min\!\left(\text{SlotShareXP},\; \text{MasteryTargetXP}_i - \text{MasteryXP}_i\right) \approx \left(\frac{N - M}{N}\right) \times \text{TotalXP}$$
   - `0` mastered items (`M = 0`): **`100%` of `TotalXP`** goes toward Character Level.
   - `3` mastered items out of `5` (`M = 3, N = 5`): Only **`40%` (`2/5`) of `TotalXP`** goes toward Character Level (`60%` wasted in red).
   - All `N` items mastered (`M = N`): **`0` Character Level XP** is earned until the player equips unmastered gear (or enters v1.2 NewGame+ where mastered items unlock re-mastery).

---

## 8. Update 1.3 *Infinity Blade: Arena* — Survival & Multiplayer Controls

### 8.1 Survival Mode (Single-Player Endless Gauntlet)
Introduced in Update 1.3 (*Arena*):
- **Core Combat Controls:** Identical to Campaign Knight controls (8-way slash/parry, Left/Right Dodge, Center Block, Super, Magic, Stab, Clash, Finishing Bonus).
- **Endurance Persistence Rules (Between Rounds):**
  1. **`PlayerHP` Does NOT Regenerate Between Rounds!** Whatever HP you finish Round `N` with is your starting HP for Round `N + 1` (relying on in-combat `Heal` rings to sustain HP).
  2. **Armor Purchase Full-Heal Rule:** Opening the between-round Store/Inventory and purchasing & equipping a **new suit of Armor** replenishes `PlayerHP` to **`100%` (`MaxPlayerHP`)**!
  3. **`ShieldHP` Resets to `100%` (`MaxShieldHP`)** at the start of every round.
  4. **`SuperMeter` Carries Over** from the end of Round `N` into Round `N + 1`.

### 8.2 Multiplayer Arena Mode (Knight vs. Human-Controlled Titan)
Matches are **First to 4 Round Wins**, alternating/assigning one player as **The Knight** and the other as **The Titan**, with a between-round Gold Shop where the round loser receives bonus catch-up gold.

#### Knight Adjustments in Arena Multiplayer
- **Stab Circles Disabled:** Direct blue weak-point `Stab` reticles do **not** spawn against human-controlled Titans to keep PvP balanced.
- **Sword Clash Instant Super:** Winning a `SwordClashQTE` in Arena Multiplayer **instantly fills the Knight's `SuperMeter` to `100%`**!

#### Complete Human-Controlled Titan HUD & Touch Controls
When playing as the **Titan**, the player receives a bespoke asymmetric combat HUD:

| Titan HUD Control | Screen Location | Gesture | Exact Mechanic |
| :--- | :--- | :--- | :--- |
| **8-Directional Attack Canvas** | Center / Right Viewport | 8-Way Swipe | Commands the Titan to swing in that direction (`L, R, U, D, UL, UR, DL, DR`), consuming **1 Chain Pip**. Can buffer 1 next swing mid-animation to mix up directions and trick the human Knight! |
| **Attack Speed / Power Slider** | Left Edge Vertical Rail | Drag Up / Down | Continuous `[0.0 Fast/Light .. 1.0 Slow/Heavy]` slider:<br>• **Bottom (`Fast`, `0.0`):** `1.25x` animation speed (`0.65x` damage, `1` Shield drain) — hard to parry, mixes up rhythm.<br>• **Top (`Heavy`, `1.0`):** `0.75x` animation speed (`1.50x` damage, `3` Shield drain) — crushes shields and punishes wrong dodges. |
| **Attack Chain Pips** | Top-Center-Left | Display (`3–6` pips) | Shows how many swings remain in the Titan's current combo chain. When the final pip is parried/dodged/blocked by the Knight, the Titan enters `BreakStunWindow`! Pausing `0.85s` mid-chain voluntarily resets pips before exhausting the final pip, avoiding a predictable break! |
| **Idle Exhaustion Timer Bar** | Below Titan HP Bar | Countdown (`4.0s`) | Forces the Titan to stay aggressive: if the human Titan refuses to attack for **`4.0s`**, the Titan automatically enters a **self-Dizzy state** so Titans cannot turtle/stall! |
| **Damage-Popping Fury Skulls** | Random sockets on Titan body while taking Knight hits | Rapid Tap! | While the Knight is slashing a stunned Titan, **glowing red/white Skulls** flash briefly (`0.55s`) on screen; tapping them builds the Titan's **Fury Meter** (`Tier 1`, `Tier 2`, `Tier 3`)! |
| **Fury Attack Skull Button** | Left side beside Slider | Tap (`Tier 1–3`) | Consumes 1 Chain Pip to unleash an **unparryable** multi-hit **Titan Fury Combo** (kicks, shield bashes, leaping slams): `Tier 1 = 2 hits`, `Tier 2 = 3 hits`, `Tier 3 = 4-5 relentless hits`! |

---

## 9. Strict IB1 vs. IB2 / IB3 Boundary Audit (Anti-Contamination Reference)

To guarantee **100% fidelity to the 2010 original**, engineers MUST NOT implement sequel mechanics unless explicitly flagged as optional post-1.4 extensions:

| Mechanic / Feature | Original *Infinity Blade* (2010, v1.0–v1.4) | *Infinity Blade II* (2011) / *Infinity Blade III* (2013) |
| :--- | :--- | :--- |
| **Weapon Classes** | **Sword & Shield ONLY** (every sword is 1-handed paired with an equipped shield). | Added **Dual Weapons** (Left/Center/Right crouch-dodge, no block) and **Heavy Weapons** (Left/Center/Right directional weapon block, no dodge). |
| **Combo Finisher Names & Length** | **3-Hit `HUGE HIT!` (`2.0x`), 4-Hit `MEGA HIT!` (`2.5x`), 5-Hit `ULTRA HIT!` (`3.0x`)**. | Added 4-hit/5-hit Heavy combos & 6-hit Dual *Ultra* chains. |
| **Dodge Exhaustion / Stamina** | **NONE.** Unlimited dodges; Armor grants `+Health` only, never Dodge Points. | Added **Dodge Points** on Armor & **Exhausted** state (self-damage on over-dodging). |
| **Parry Timing Grades** | **Single unified `Parry!` + `Parry Break!!`**. | Added **Great Parry** and **Perfect Parry** (`+1` break/stab point, "Great Parry Only" Titan perks). |
| **Shield Block Timing Grades** | **Hold-to-Block only** (unresisted elemental damage always bleeds through). | Added **Perfect Block** (frame-perfect tap nullifies elemental bleed & saves shield durability). |
| **Gems & Gem Forging** | **NONE.** Items have fixed innate stats, elements, and enchantments (`XP+`, `Gold+`, `LifeDrop+`, `SuperCharge+`). | Added Square/Circle/Triangle/Diamond/Hexagon **Gems** (*Parry All*, *Combat Break +2*, *Spectrum*, *Rainbow*). |
| **Potions in Combat** | **NO in-combat potion button.** Health Vials are picked up in the 3D castle and used **between fights only**; mid-fight healing is strictly via `Heal` Magic Rings or `Drain`-element weapons. | *IB3* added cauldron potion brewing with combat buff potions (*Rare Root* second-chance, *Regen*, *Auto-Parry*). |
| **Health per Stat Point** | **`+60 HP` per Health point.** | Reduced to **`+50 HP`** per Health point. |
| **XP Bonus System** | **Post-KO `Finishing Bonus!` frantic slashes** + **5 Post-Battle Performance Modifiers** (`Kill Speed`, `Finishing Bonus`, `Shield Remaining`, `Super Used`, `Magic Used`). | Added randomized **Pre-Battle Bonus XP Quests** (*First Strike*, *No Scratch*, *Parry 5x*, *Pacifist*, *Block Master*, *Combo*). *(See Section 9.1 if implementing optional Bonus Challenge popups).* |

### 9.1 Reference Table for Sequel-Style Mid-Fight Bonus Popups (Optional Toggle Only)
If an optional "Bonus XP Challenges" mode (inspired by *IB2*) is ever toggled on for replayability, keep it **disabled (`false`) by default in Authentic IB1 Mode**, and isolate its triggers cleanly:
- **First Strike:** Land a `Scratch!` before the Titan's very first swing connects (`+10% XP`).
- **No Scratch (Flawless):** Win with `0` HP damage taken and `ShieldBroken == false` (`+25% XP`).
- **Parry Master:** Land `>= 5` Parries without taking a hit (`+15% XP`).
- **Combo Master:** Land at least one `Huge Hit`, `Mega Hit`, and `Ultra Hit` in a single battle (`+20% XP`).
- **Pacifist Survival:** Survive `3` consecutive full Titan attack chains using only Dodges/Parries without attacking before dealing the finishing combo (`+20% XP`).
