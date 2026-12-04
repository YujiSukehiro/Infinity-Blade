# Cycle 01 Deep Audit — Combat Speed, Human Perceptual-Motor Feel & Finisher Choreography

**Domain Owner:** `@combat-spec`  
**Phase:** Cycle 01 — Phase 1A (Read-Only Quantitative Audit & Implementation Spec)  
**Benchmark Reference Plate:** [gold_01_combat_finisher_flourish.jpg](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/reference_standards/gold_01_combat_finisher_flourish.jpg)  
**Quality Rubric Anchor:** [QUALITY_BENCHMARK_RUBRIC.md](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/QUALITY_BENCHMARK_RUBRIC.md#L18-L25) (Pillar B — Human-Speed Combat Pacing & Feel, 25 pts; Pillar A — Finisher Flourish & Sparks)

---

## Executive Summary

A quantitative frame-by-frame audit across all **16 Wrecker `ATTACK_CHAINS` (69 individual strikes)**, **28 Wrecker speed profiles (`0.95x` to `1.38x` + `< 35% HP` `1.15x` rage)**, **QTE timing windows (`SWORD_CLASH_QTE`, `STAB_OPPORTUNITY`, `MAGIC_RUNE_CANVAS`)**, **`HumanPlaytestBot` reaction loop**, and **Combo Finisher choreography (`HUGE` / `MEGA` / `ULTRA`)** reveals **five concrete gaps** separating the current V5.2 build from a fair, weighty, AAA human-playable *Dead Reckoning* experience:

1. **Unreactable Sub-Human Wrecker Flurries & Unblockables (`205ms–440ms` windups):** Against a realistic human visual-motor floor of **`310ms`** (`250ms` visual recognition + `60ms` finger swipe/button press), **34 of 69 strikes** drop below Rubric Pillar B's `480ms` light-attack floor on fast bosses (`1.15x–1.38x`) or during `< 35% HP` rage (`1.32x–1.55x`), with `GK-3`, `C1`, `C2`, and `A3` reaching **`182ms–246ms` windup (`258ms–288ms` total impact)** — physically impossible for a human without blind pre-mashing. Worse, unparryable `GUARD_CRUSH_UNBLOCKABLE` shield bashes and kicks (`B3` Hit 0 `430ms`, `B2` Hit 2 `440ms`, `C2` Hit 4 `430ms`, `GK-1` Hit 2 `480ms`, `E2` Hit 2 `480ms`) compress to **`318ms–394ms`** on bosses, denying humans the silhouette-discrimination time needed to choose Dodge over Parry.
2. **Superhuman `SWORD_CLASH_QTE` Mash Requirement (`6.76–10.9 taps/sec`):** [combat_fsm.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/combat/combat_fsm.js#L1729-L1737) sets `pushDecayRate = clamp(0.32 + 0.004 * level, 0.32, 0.68)` against `+0.085` tap gain (`1942`). At Lv 100–200 (the Keeper / Bellman), **merely breaking even requires `8.0 taps/sec`** and winning in `2.0s` requires **`10.9 taps/sec`** — nearly **2x** Rubric Pillar B's `<= 5.5 taps/sec` human comfort cap.
3. **Truncated `STAB_OPPORTUNITY` Reticle Lifetimes (`0.65s–0.75s` vs `>= 1.35s` Target):** [combat_fsm.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/combat/combat_fsm.js#L1303) spawns single Stab opportunities for only **`0.75s`** (`0.65s` per reticle on Clash wins at `L1978`), nearly **half** of Rubric Pillar B's `>= 1.35s` requirement (`250ms` onset notice + `250ms` eye saccade to 3D bone socket + `220ms` thumb travel = `720ms` minimum human floor).
4. **Zero-Latency Omniscient Bot (`HumanPlaytestBot`):** [human_playtest_bot.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/qa/human_playtest_bot.js#L840-L998) currently reads `fsm.currentSwing` with `0ms` perceptual delay, taps Sword Clashes every `0.06s` (`16.7 taps/sec`!), and taps Stab reticles within `1 frame` (`16.7ms`), masking all three timing defects above during automated QA.
5. **Undifferentiated Finisher Impact & Trail/Pose Gap vs `gold_01_combat_finisher_flourish.jpg`:** In [main.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/main.js#L2347-L2366), [camera_rails.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/engine/camera_rails.js#L198-L205), and [renderer_pbr.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/engine/renderer_pbr.js#L1717-L1765), 3-hit `HUGE HIT!`, 4-hit `MEGA HIT!`, and 5-hit `ULTRA HIT!` finishers all trigger the exact same `Combo_Finish_Heavy` speed (`1.25x`), `0ms` hitstop freeze, identical `0.18s @ 0.30x` slow-mo, identical `+0.36m` lunge, single-band slash ribbon, and short (`<= 0.48m`) 14–28 spark burst — falling short of the deep pelvis-dropped lunge, full hip/torso cleave, **dual concentric white-gold + electric-cyan slash arc**, and **long radial steel spark burst** in `gold_01_combat_finisher_flourish.jpg`.

---

## 1. Human Visual-Motor Latency Model vs Rubric Pillar B

To guarantee every Wrecker duel is genuinely readable by skill rather than rote trial-and-error, every telegraph and QTE must clear the physiological human sensorimotor pipeline on a 60 Hz display:

| Pipeline Stage | Human Duration (ms) | Notes |
| --- | ---: | --- |
| Display scanout + input sampling | `16–25 ms` | 1 frame @ 60 Hz (`16.7ms`) + pointer event dispatch |
| Simple visual onset detection | `180–210 ms` | Detecting motion start on a known enemy silhouette |
| **Choice discrimination** (Trajectory + Sword vs Kick/Shield) | **`250–310 ms`** | **Choice-RT**: reading `L->R` vs `R->L` vs unparryable `SHIELD_BASH` / `BODY_KICK_STOMP` |
| Motor execution (Thumb swipe `>= 42px` or Dodge button reach) | `55–85 ms` | Physical `48–65ms` finger stroke across touch/trackpad or thumb shift to corner Dodge |
| **Minimum Fair Choice-Reaction Floor** | **`320–420 ms`** | Below `320ms`, human parry/dodge success is statistically luck/memorization |
| **Rubric Pillar B Light Attack Target** | **`>= 480 ms`** | Leaves **`160ms+`** clean decision & swipe execution margin after `250ms` reaction |
| **Rubric Pillar B Medium / Kick / Shield-Bash Target** | **`>= 680 ms`** | Required when player must *abort* muscle-memory Parry and switch to Dodge/Block |
| **Rubric Pillar B Heavy / Guard-Crush Slam Target** | **`>= 900 ms`** | Dramatic delayed windup (`Executioner`, `the Keeper`, `the Windlass`, `Bellman` slams) |

---

## 2. Quantitative Audit of All 16 `ATTACK_CHAINS` × 28 Wreckers

### 2.1 Speed Scalar Compounding Problem (`enemies_db.js` × `combat_fsm.js`)

In [combat_fsm.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/combat/combat_fsm.js#L1021-L1035), `scaledWindupSec` divides `strike.windupDurationSec` by `speedScalar`, where `speedScalar` multiplies:
1. `titan.speed` from [enemies_db.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/data/enemies_db.js): up to **`1.38x`** (`titan_08` the Cantor), **`1.35x`** (`titan_18` the Briner), **`1.25x`** (`titan_21` the Tallywife), **`1.22x`** (`titan_04` Iron Guard), **`1.20x`** (`titan_20` Plated Sorok, `titan_28` Bellman), **`1.18x`** (`titan_07` the Keeper, `titan_19` Wood Jester).
2. Ebb / NG+ speed scaling (`+2%` per Rebirth up to `+16%`).
3. Low-HP `< 35%` Enrage multiplier (`1.15x` in `enemy_ai.js`).

Without a **post-scaling human fairness floor**, `the Cantor` (`1.38x * 1.15x = 1.587x`) and `the Briner` (`1.35x * 1.15x = 1.553x`) compress `0.29s–0.43s` base windups down to **`182ms–276ms`**!

### 2.2 Complete Strike-by-Strike Violations Table (`< 480ms` Light / `< 680ms` Unparryable-or-Medium / `< 900ms` Heavy)

Note: `activeSec` in `combat_fsm.js:1032` is `clamp(scaledWindupSec * 0.36, 0.14, 0.28)`, and `impactProgress` occurs partway into `TITAN_ACTIVE_SWING` (`+30ms–50ms` after `scaledWindupSec`). `parryOpenMs` below shows when the current `0.36s` late-windup parry window opens (`max(0, scaledWindupMs - 360)`).

| Chain | Hit # | Move Name | Category & Defense Rules | Base Windup (`1.0x`) | Boss (`1.20x–1.38x`) | Boss Enraged (`<35% HP`) | Audit Verdict & Issue | Recalibrated Base Windup | Enforced Floor (`scaledWindupSec`) |
| --- | :---: | --- | --- | ---: | ---: | ---: | --- | ---: | ---: |
| **A1** | 0 | Forehand Diagonal Cut | `WEAPON_LIGHT` (Parry/Block/1-Dodge) | `520 ms` | `377 ms` (the Cantor) | `328 ms` | **FAIL** on `>=1.22x` bosses | `0.58 s` | `>= 0.48 s` |
| **A1** | 1 | Backhand Horizontal Return | `WEAPON_LIGHT` (Parry/Block/1-Dodge) | `420 ms` | `304 ms` (the Cantor) | `265 ms` | **FAIL** even at `1.0x` (`<480ms`) | `0.52 s` | `>= 0.46 s` |
| **A1** | 2 | Delayed Overhead Chop | `WEAPON_HEAVY` (Parry/Block/2-Dodge) | `680 ms` | `493 ms` (the Cantor) | `428 ms` | **FAIL** Heavy (`<900ms` base) | `0.92 s` | `>= 0.78 s` |
| **A2** | 0 | Quick Low Rising Cut | `WEAPON_LIGHT` (Parry/Block/1-Dodge) | `400 ms` | `290 ms` (the Cantor) | `252 ms` | **CRITICAL FAIL** (`<480ms` at `1.0x`) | `0.54 s` | `>= 0.48 s` |
| **A2** | 1 | Roundhouse Side Kick | `BODY_KICK_STOMP` (**UNPARRYABLE**) | `450 ms` | `326 ms` (the Cantor) | `284 ms` | **CRITICAL FAIL** Unparryable kick! | `0.72 s` | `>= 0.65 s` |
| **A2** | 2 | Spinning Backhand Slash | `WEAPON_LIGHT` (Parry/Block/1-Dodge) | `500 ms` | `362 ms` (the Cantor) | `315 ms` | **FAIL** on `>=1.15x` bosses | `0.56 s` | `>= 0.46 s` |
| **A2** | 3 | Lunging Shield Rim Bash | `SHIELD_BASH` (**UNPARRYABLE + UNBLOCKABLE**) | `580 ms` | `420 ms` (the Cantor) | `365 ms` | **CRITICAL FAIL** Guard-Crush `<680ms` | `0.78 s` | `>= 0.68 s` |
| **A3** | 0 | Dash-In Left Slash | `WEAPON_LIGHT` (Lead hit of flurry!) | `340 ms` | `246 ms` (the Cantor) | `214 ms` | **IMPOSSIBLE** (`<250ms` human RT!) | `0.54 s` | `>= 0.48 s` |
| **A3** | 1 | Rapid Right Slash | `WEAPON_LIGHT` (Flurry rhythm #2) | `290 ms` | `210 ms` (the Cantor) | `183 ms` | **IMPOSSIBLE** (`183ms–290ms`!) | `0.48 s` | `>= 0.44 s` |
| **A3** | 2 | Double-Right Feint Slash | `WEAPON_LIGHT` (Same-side feint #3) | `360 ms` | `261 ms` (the Cantor) | `227 ms` | **IMPOSSIBLE** (`<310ms` floor!) | `0.52 s` | `>= 0.46 s` |
| **A3** | 3 | Jumping Plunge Cleave | `WEAPON_HEAVY` (Finisher) | `560 ms` | `406 ms` (the Cantor) | `353 ms` | **FAIL** Heavy (`<900ms`) | `0.90 s` | `>= 0.78 s` |
| **B1** | 0 | Wide Haymaker Cleave | `WEAPON_HEAVY` (Brute lead) | `640 ms` | `474 ms` (the Briner) | `412 ms` | **FAIL** Medium/Heavy on `1.35x` | `0.78 s` | `>= 0.68 s` |
| **B1** | 1 | Tower Shield Charge Bash | `SHIELD_BASH` (**UNPARRYABLE + UNBLOCKABLE**) | `600 ms` | `444 ms` (the Briner) | `386 ms` | **FAIL** Guard-Crush `<680ms` | `0.80 s` | `>= 0.68 s` |
| **B1** | 2 | Executioner's Overhead Split | `WEAPON_HEAVY` | `760 ms` | `563 ms` (the Briner) | `490 ms` | **TIGHT** Heavy (`<900ms`) | `0.96 s` | `>= 0.82 s` |
| **B2** | 0–1 | High Chop / Uppercut Rip | `WEAPON_HEAVY` | `540 / 480 ms` | `400 / 356 ms` | `348 / 309 ms` | **FAIL** on `1.16x–1.35x` Brutes | `0.72 / 0.68 s` | `>= 0.62 s` |
| **B2** | 2 | Armored Boot Front Kick | `BODY_KICK_STOMP` (**UNPARRYABLE + UNBLOCKABLE**) | `440 ms` | `326 ms` (the Briner) | `283 ms` | **CRITICAL FAIL** Unblockable kick! | `0.74 s` | `>= 0.68 s` |
| **B2** | 3–4 | Spinning Cleave / Impale | `WEAPON_HEAVY` | `510 / 700 ms` | `378 / 519 ms` | `328 / 451 ms` | **FAIL** on `1.35x` the Briner | `0.70 / 0.94 s` | `>= 0.64 / 0.80 s` |
| **B3** | 0 | Shield-First Bull Rush | `SHIELD_BASH` (**UNPARRYABLE + UNBLOCKABLE**) | `430 ms` | `318 ms` (the Briner) | `277 ms` | **IMPOSSIBLE** Lead Guard-Crush! | `0.78 s` | `>= 0.68 s` |
| **B3** | 1–2 | Fast Left / Right Cleave | `WEAPON_HEAVY` | `360 / 350 ms` | `267 / 259 ms` | `232 / 225 ms` | **IMPOSSIBLE** (`225ms–360ms`!) | `0.58 / 0.56 s` | `>= 0.50 s` |
| **B3** | 3 | Gauntlet Backhand Punch | `BODY_PUNCH_SWEEP` (**UNPARRYABLE**) | `390 ms` | `289 ms` (the Briner) | `251 ms` | **CRITICAL FAIL** Unparryable punch! | `0.70 s` | `>= 0.64 s` |
| **B3** | 4 | Leaping Volcanic Slam | `WEAPON_HEAVY` | `650 ms` | `481 ms` (the Briner) | `419 ms` | **FAIL** Heavy slam (`<900ms`) | `0.94 s` | `>= 0.80 s` |
| **C1** | 0–3 | Dual-Blade 4-Hit Flurry | `WEAPON_LIGHT` (the Tallywife `1.25x` / Sorok `1.20x`) | `350 / 240 / 320 / 300 ms` | `280 / 192 / 256 / 240 ms` | `243 / 167 / 223 / 209 ms` | **IMPOSSIBLE** (`167ms–280ms`!) | `0.54 / 0.46 / 0.48 / 0.48 s` | `>= 0.48 s` lead / `>= 0.44 s` chain |
| **C1** | 4 | Twin X-Scissor Chop | `WEAPON_HEAVY` | `520 ms` | `416 ms` (the Tallywife) | `362 ms` | **FAIL** Heavy finisher | `0.86 s` | `>= 0.74 s` |
| **C2** | 0–1 | Cartwheel Slash L / R | `WEAPON_LIGHT` | `380 / 280 ms` | `304 / 224 ms` (the Tallywife) | `264 / 195 ms` | **IMPOSSIBLE** (`195ms–304ms`!) | `0.54 / 0.48 s` | `>= 0.48 / 0.44 s` |
| **C2** | 2 | Spinning Sweep Kick | `BODY_KICK_STOMP` (**UNPARRYABLE**) | `360 ms` | `288 ms` (the Tallywife) | `250 ms` | **IMPOSSIBLE** Unparryable kick! | `0.70 s` | `>= 0.64 s` |
| **C2** | 4 | Handspring Flip Kick | `BODY_KICK_STOMP` (**UNPARRYABLE + UNBLOCKABLE**) | `430 ms` | `344 ms` (the Tallywife) | `299 ms` | **IMPOSSIBLE** Unblockable kick! | `0.76 s` | `>= 0.68 s` |
| **C2** | 5 | Falling Corkscrew Twin-Slam | `WEAPON_HEAVY` | `560 ms` | `448 ms` (the Tallywife) | `390 ms` | **FAIL** Heavy slam | `0.90 s` | `>= 0.78 s` |
| **D1–D3** | Punches | Giant Swat / Hook / Gut-Punch (`D1[2]`, `D2[2]`, `D3[0..1]`) | `BODY_PUNCH_SWEEP` (**UNPARRYABLE**; `D3[0..1]` **0-Dodge MUST BLOCK!**) | `500–600 ms` | `463–556 ms` (the Windlass `1.08x`) | `403–483 ms` | **TIGHT** (`D3[0..1]` requires Block recognition!) | `0.72–0.78 s` | `>= 0.68 s` |
| **D1–D3** | Slams | Crater / Caber / Bear-Grab (`D1[3]`, `D2[3]`, `D3[2]`) | `GUARD_CRUSH_UNBLOCKABLE` | `780–880 ms` | `722–815 ms` | `628–709 ms` | Raise to `>= 920ms` Heavy benchmark | `0.94–1.02 s` | `>= 0.88 s` |
| **E1** | 1–2 | Forearm Ram / Piston Uppercut | `SHIELD_BASH` / `WEAPON_HEAVY` | `580 / 540 ms` | `483 / 450 ms` (Bellman `1.20x`) | `420 / 391 ms` | **FAIL** on Bellman (`1.20x`) | `0.78 / 0.72 s` | `>= 0.68 s` |
| **E2** | 0–3 | Bellman Servo Flurry (`0,1,2,3`) | `WEAPON_HEAVY` + `SHIELD_BASH` (`E2[2]`) | `410 / 370 / 480 / 360 ms` | `342 / 308 / 400 / 300 ms` | `297 / 268 / 348 / 261 ms` | **CRITICAL FAIL** (`261ms–400ms` Heavy + Unblockable!) | `0.62 / 0.56 / 0.78 / 0.58 s` | `>= 0.52 s` slash / `>= 0.68 s` bash |
| **E2** | 4 | Reactor Overhead Execution | `WEAPON_HEAVY` | `640 ms` | `533 ms` (Bellman) | `464 ms` | **FAIL** Heavy execution (`<900ms`) | `0.94 s` | `>= 0.82 s` |
| **GK-1** | 0–1 | Royal Forehand / Backhand | `WEAPON_LIGHT` (the Keeper `1.18x`) | `440 / 360 ms` | `373 / 305 ms` | `324 / 265 ms` | **FAIL** (`<480ms` on Keeper) | `0.58 / 0.52 s` | `>= 0.48 / 0.45 s` |
| **GK-1** | 2 | Sunstorm Shield Bash | `SHIELD_BASH` (**UNPARRYABLE + UNBLOCKABLE**) | `480 ms` | `407 ms` (the Keeper) | `354 ms` | **CRITICAL FAIL** Unblockable bash! | `0.78 s` | `>= 0.68 s` |
| **GK-1** | 3 | Delayed Overhead Snuffer Slam | `WEAPON_HEAVY` | `650 ms` | `551 ms` (the Keeper) | `479 ms` | **FAIL** Heavy slam (`<900ms`) | `0.94 s` | `>= 0.82 s` |
| **GK-2** | 0–3 | Infinity Cut + Jump Kick + Spin Flurry | `WEAPON_LIGHT` + `BODY_KICK_STOMP` (`GK-2[1]`) | `380 / 410 / 340 / 340 ms` | `322 / 347 / 288 / 288 ms` | `280 / 302 / 250 / 250 ms` | **IMPOSSIBLE** (`250ms–347ms` + Kick!) | `0.56 / 0.72 / 0.50 / 0.50 s` | `>= 0.48 s` slash / `>= 0.65 s` kick |
| **GK-2** | 4 | Lunging Center Impale Thrust | `WEAPON_HEAVY` | `550 ms` | `466 ms` (the Keeper) | `405 ms` | **FAIL** Heavy thrust | `0.90 s` | `>= 0.78 s` |
| **GK-3** | 0–3 | Keeper 4-Slash Lens Flurry | `WEAPON_LIGHT` | `310 / 270 / 270 / 280 ms` | `263 / 229 / 229 / 237 ms` | `228 / 199 / 199 / 206 ms` | **IMPOSSIBLE** (`199ms–263ms` < human RT!) | `0.54 / 0.46 / 0.46 / 0.48 s` | `>= 0.48 s` lead / `>= 0.44 s` chain |
| **GK-3** | 4 | Punishing Roundhouse Kick | `BODY_KICK_STOMP` (**UNPARRYABLE**) | `360 ms` | `305 ms` (the Keeper) | `265 ms` | **IMPOSSIBLE** Unparryable kick after 4 parries! | `0.72 s` | `>= 0.65 s` |
| **GK-3** | 5 | Leaping Two-Handed Snuffer Cleave | `WEAPON_HEAVY` | `540 ms` | `458 ms` (the Keeper) | `398 ms` | **FAIL** Heavy finisher (`<900ms`) | `0.96 s` | `>= 0.82 s` |

*Note on `C3`:* Let's also ensure `C3` (if defined or added in `enemy_ai.js`) obeys the exact same `HUMAN_WINDUP_FLOORS_SEC` clamp automatically inside `CombatFSM._loadCurrentChainSwing()`!

### 2.3 Architectural Fix — Dual-Layer Calibration (`enemy_ai.js` + `combat_fsm.js`)

1. **Base Chain Rebalancing ([public/js/combat/enemy_ai.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/combat/enemy_ai.js)):** Update the raw `windupDurationSec` values per the table above AND cap `speedScalar` multiplication so `titan.speed * rage * ngPlus` uses diminishing-returns compression above `1.12x` (`effectiveSpeed = 1.0 + Math.min(0.28, (rawSpeed - 1.0) * 0.62)`).
2. **Hard Human-Fairness Clamp ([public/js/combat/combat_fsm.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/combat/combat_fsm.js#L1021-L1035)):** Inside `_loadCurrentChainSwing()`, enforce category-aware minimum `scaledWindupSec` floors regardless of Bloodline/Boss/Arena slider scalar:
   - **Unparryable or Unblockable (`!strike.parryable || strike.blockBehavior === 'GUARD_CRUSH_UNBLOCKABLE'`):** `scaledWindupSec >= 0.68s` (`680ms` minimum so humans ALWAYS have `430ms` after `250ms` visual recognition to abort Parry and press Dodge/Block!).
   - **Lead Light / Medium Strike (`strikeIndex === 0`, `WEAPON_LIGHT`):** `scaledWindupSec >= 0.48s` (`480ms` + `160ms` active = `510ms+` to impact).
   - **Mid-Flurry Continuation Light Strike (`strikeIndex > 0`, `WEAPON_LIGHT`):** `scaledWindupSec >= 0.45s` (`450ms` windup + `160ms` active = **`485ms+` total impact** — brisk rhythmic sword-clash tempo while strictly `>= 480ms` total time-to-impact!).
   - **Heavy Finisher / Slam (`WEAPON_HEAVY` with base `>= 0.80s` or chain finisher):** `scaledWindupSec >= 0.82s` (`900ms+` total time-to-impact including active strike travel).

---

## 3. Defensive Triad & QTE Timing Audit (`Parry`, `Dodge`, `Clash`, `Stab`, `Magic`)

### 3.1 Parry Window & Trajectory Readability ([combat_fsm.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/combat/combat_fsm.js#L1029-L1035) & `L1110-L1165`)
- **Current State:** Late-windup parry lead is `0.36s` before `TITAN_ACTIVE_SWING`, plus `activeSec` (`0.14s–0.28s`). However, on a `0.92s` Delayed Overhead Heavy slam, a human who reads the overhead raise at `t = 0.38s` and swipes at `t = 0.48s` (`0.44s` before `active`) currently triggers `TITAN_GUARD_DEFLECTED` or whiffs early because `remaining = 0.44s > 0.36s`!
- **Phase 1B Fix:**
  - Set `lateWindupParryLeadSec = Math.max(0.38, scaledWindupSec * 0.52)` (capped at `0.48s` on delayed heavies), with **Perfect Parry** (`Great Parry!`) awarded within `[scaledWindupSec - 0.14s, scaledWindupSec + activeSec * 0.55]`.
  - Keep angle tolerance generous (`cos >= 0.50`, i.e., `±60°` around exact opposing vector, and perpendicular `±90°` accepted as standard `Parry!` on `WEAPON_LIGHT`), matching 2010 iOS *Dead Reckoning* touch forgiveness.

### 3.2 `SWORD_CLASH_QTE` Tap Rate Recalibration ([combat_fsm.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/combat/combat_fsm.js#L1729-L1737) & `L1936-L1949`)
- **Current Math (BROKEN at mid/high level):**
  - `clash.meter` starts at `0.50`, duration `3.50s`, tap impulse `+0.085` (`L1942`), decay `clamp(0.32 + 0.004 * level, 0.32, 0.68)` `/sec` (`L1736`).
  - Required tap rate to win (`meter -> 1.00`) within `2.4s`:
    $$\text{Taps/sec} = \frac{0.50 + 2.4 \cdot \text{decay}}{0.085 \times 2.4}$$
    - **Lv 1 (`decay = 0.324`):** `6.26 taps/sec` (already exceeds Rubric's `<= 5.5 taps/sec`!)
    - **Lv 50 (`decay = 0.520`):** `8.57 taps/sec`
    - **Lv 100+ (`decay = 0.680`):** **`10.45 taps/sec`** (trackpad/mouse discomfort, impossible single-thumb mobile rate).
- **Phase 1B Recalibrated Formula:**
  - Raise tap impulse: `CLASH_TAP_GAIN = 0.118` (up from `0.085`).
  - Lower & flatten decay curve: `pushDecayRate = clamp(0.20 + 0.0009 * this.titan.level, 0.20, 0.38)` `/sec`, duration `3.60s`.
  - **Resulting Human Tap Rates (to win cleanly in `2.5s`):**
    - **Lv 1 (`decay = 0.201`):** `(0.50 + 0.502) / (0.118 * 2.5) =` **`3.40 taps/sec`** (effortless tutorial/Act I feel).
    - **Lv 50 (`decay = 0.245`):** **`3.77 taps/sec`**.
    - **Lv 100 the Keeper (`decay = 0.290`):** **`4.15 taps/sec`**.
    - **Lv 200 Bellman (`decay = 0.380` cap):** `(0.50 + 0.95) / (0.118 * 2.5) =` **`4.92 taps/sec`** — **100% of encounters strictly `<= 5.5 taps/sec`** per Rubric Pillar B while still punishing idle neglect (`0 taps` loses in `1.31s–2.50s`).

### 3.3 `STAB_OPPORTUNITY` Reticle Duration & Hitbox ([combat_fsm.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/combat/combat_fsm.js#L1303) & [gestures.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/combat/gestures.js#L29-L36))
- **Current Math (TOO SHORT):**
  - Single Stab after Parry/Dodge break (`combat_fsm.js:1303, 1751`): `0.75s`.
  - Multi-Stab after Sword Clash win (`combat_fsm.js:1978`): `0.65s * stabCount`.
  - `GESTURE_CONSTANTS.STAB_MAX_TAP_DURATION_SEC` (`gestures.js:34`): `0.20s` (rejects firm `210ms–260ms` presses).
- **Phase 1B Recalibrated Values:**
  - Single Stab reticle lifetime: **`1.50s`** (exceeds Rubric Pillar B's `>= 1.35s` floor with comfortable visual saccade + thumb reach time).
  - Multi-Stab per-reticle lifetime: **`1.35s` per reticle** (`1.35s * stabCount`, resetting cleanly or extending `+1.35s` per chained weak point).
  - `STAB_HITBOX_RADIUS_NORM` / screen floor: **`>= 52px` effective tap radius** (`max(52, reticleRadiusPx * 1.30)`), `STAB_MAX_TAP_DURATION_SEC = 0.28s`.

### 3.4 `MAGIC_RUNE_CANVAS` Multi-Stroke Forgiveness ([magic_runes.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/combat/magic_runes.js#L21-L30) & [combat_hud.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/ui/combat_hud.js#L598-L606))
- **Current State:** `DRAW_TIMEOUT_REAL_SEC = 2.00s`, `MULTI_STROKE_GRACE_REAL_SEC = 0.32s` (`320ms`), `MIN_CONFIDENCE = 0.80`. On a laptop trackpad or large tablet, lifting a finger after stroke 1 of `Poison` (`X`) or `Shield` (`||`) and repositioning for stroke 2 frequently takes `330ms–400ms`, causing `combat_hud.js` to prematurely auto-submit a 1-stroke diagonal/line -> `FIZZLE`!
- **Phase 1B Recalibrated Values:**
  - `MULTI_STROKE_GRACE_REAL_SEC`: **`0.44s` (`440ms`)** for multi-stroke candidate gestures (while single-stroke closed circle `Fire` `O`, `Light` `^`, `Dark` `V`, `Heal` `U`, `Ice` `┐`, `Shock` `Z` still evaluate briskly or immediately upon high-confidence match if no 2-stroke spell is equipped on the current Ring!).
  - **Smart Ring-Aware Early Commit:** If the equipped Ring ONLY grants 1-stroke spells (e.g., `Fire` + `Heal`), commit after `180ms` post-pointerup; if the Ring grants `Poison` (`X`) or `Shield` (`||`), hold the full `440ms` 2nd-stroke grace window!
  - `DRAW_TIMEOUT_REAL_SEC`: **`2.60s`** (up from `2.00s`), `MIN_CONFIDENCE`: **`0.74`** (down from `0.80` for hand-drawn touch jitter forgiveness).

---

## 4. `?human_latency=250` Constrained Bot Spec ([public/js/qa/human_playtest_bot.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/qa/human_playtest_bot.js))

To turn `HumanPlaytestBot` from a frame-zero omniscient state reader into a **true physiological fairness gate** (so any future sub-`480ms` regression causes the bot itself to take hits and flag `UNFAIR_TIMING_WINDOW` anomalies!):

### 4.1 URL & Option Activation
- Parse `?human_latency=<ms>` in `main.js` (defaulting to `250` whenever `?bot=human` runs with `?human_latency=250`, and configurable via `new HumanPlaytestBot(game, { humanLatencyMs: 250 })`).

### 4.2 Perceptual Stimulus-Onset Delay Tracker (`_stimulusSeenAt`)
Instead of reacting on the first frame `fsm.state` or `fsm.currentSwing` changes, `HumanPlaytestBot` records the exact `totalSimulatedSec` timestamp when each discrete visual stimulus first became observable on screen:

1. **New Wrecker Swing Stimulus (`_swingStimulusKey = "${fsm.chainId}:${fsm.chainStrikeIndex}:${fsm.metrics.swingsStarted}"`):**
   - On first frame seeing a new `TITAN_WINDUP` swing: record `_swingFirstSeenAt = this.totalSimulatedSec`.
   - **Hard Gate:** While `(this.totalSimulatedSec - this._swingFirstSeenAt) < this.humanLatencySec` (`0.250s`), `_stepTacticalCombat()` **MUST NOT** issue any Parry swipe, Dodge hold, or reactive Shield press!
   - Furthermore, add **`0.055s` swipe execution duration** (dispatching `pointerdown` at `t`, `pointermove` across `3` frames, and `pointerup` at `t + 0.050s` in real frame time rather than instantaneously in a single `onFrame` tick when `humanLatencyMs > 0`!).
   - **Automatic Fairness Anomaly Audit:** If a Wrecker strike impacts (`PLAYER_HIT`) *before* `humanLatencySec + 0.060s` (`310ms`) has elapsed since `_swingFirstSeenAt`, record a hard telemetry anomaly: `UNREACTABLE_STRIKE (${sw.moveName}: ${Math.round(elapsedMs)}ms < 310ms)`.
2. **Stab Reticle Stimulus (`_stabStimulusKey`):**
   - Record `_stabFirstSeenAt = this.totalSimulatedSec` when `.ib-stab-reticle` appears or moves to a new socket.
   - Wait `this.humanLatencySec + 0.14s` (`390ms` visual notice + eye saccade + finger travel) before clicking `.ib-stab-reticle`.
3. **Sword Clash Cadence Cap:**
   - Wait `this.humanLatencySec` (`0.250s`) after `SWORD_CLASH_QTE` overlay appears before first tap, then set `this.cooldownSec = 0.195` (**`5.13 taps/sec`**, strictly `<= 5.5 taps/sec` human thumb cap — replacing the superhuman `0.06s` / `16.7 taps/sec` mash at `human_playtest_bot.js:847`!).
4. **Combo & Magic Cadence Cap:**
   - `BREAK_STUN_WINDOW` swipe cadence: `0.26s` (`3.85 swipes/sec`).
   - `MAGIC_RUNE_CANVAS`: wait `0.25s` after canvas opens, draw stroke(s) across realistic multi-frame pointer timestamps (`220ms` per stroke + `180ms` lift gap for 2-stroke `X` / `||`).

---

## 5. Finisher Choreography & Visual Comparison vs `gold_01_combat_finisher_flourish.jpg`

### 5.1 Direct Visual Gap Analysis: `gold_01_combat_finisher_flourish.jpg` vs Current V5.2 Build

Comparing [gold_01_combat_finisher_flourish.jpg](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/reference_standards/gold_01_combat_finisher_flourish.jpg) directly against [final_scene_02_courtyard_brute.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/build/previews/final_scene_02_courtyard_brute.png) and [v4_slash_poses_sheet.png](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/build/previews/v4_slash_poses_sheet.png):

| Visual / Kinetic Element | `gold_01_combat_finisher_flourish.jpg` (AAA Benchmark) | Current V5.2 Build (`main.js` / `renderer_pbr.js` / `camera_rails.js`) | Phase 1B / Cycle 02–03 Upgrade Spec |
| --- | --- | --- | --- |
| **Lower-Body Drive & Pelvis Drop** | Deep heroic lunge: pelvis dropped `-0.22m`, front knee bent `~60°`, rear leg extended back at `42°` pushing through toe | Fairly upright knee bend (`-0.06m` pelvis drop) in `v4_slash_poses_sheet.png`; uniform `+0.36m` Z-step | Coordinate with `@enemies-bosses` clip synthesis + tiered step-in lunge (`+0.34m` `HUGE`, `+0.42m` `MEGA`, `+0.52m` `ULTRA`) so Renn drives deep into the cleave |
| **Hip / Torso Torque & Follow-Through** | Full `55°+` pelvis-to-chest whip rotation with sword arm extended high upper-right past the Wrecker's shoulder | Single `Combo_Finish_Heavy` clip played at fixed `1.25x` for all 3 combo tiers (`main.js:2355`) | Distinct directional/tiered finisher animation selection & speed curve (`1.18x` `HUGE` cleave, `1.08x` `MEGA` spin-rip, `0.96x` weighty `ULTRA` execution cleave) |
| **Slash Ribbon Architecture** | **Dual concentric curved arc**: wide incandescent **white-gold** outer blade-tip ribbon + razor-sharp **electric cyan** inner mid-blade energy filament (`~160°` sweep) | Single 2-vertex strip (`p.base` -> `p.tip`, `18` segments, `0.19s` history) in `renderer_pbr.js:1681–1732` | Upgrade `_syncThreeSlashRibbonsAndParticles()` to `36` Catmull-Rom segments, `0.26s` finisher history, and **dual-band UV shader/vertex profile** (outer white-gold `[1.0, 0.96, 0.84]` + inner cyan filament `[0.25, 0.92, 1.0]` on combo finishers & `ULTRA`!) |
| **Impact Spark Geometry** | Blazing white-gold contact flash core + **56–84 ultra-long (`0.60m–1.15m`), razor-thin (`0.015m`) radial steel sparks** bursting 360° off breastplate | `14–28` sparks clamped to `len <= 0.48m`, `width 0.025–0.055m` (`renderer_pbr.js:1756`) | Add `spawnFinisherBurst(pos, slashDir, tierRank)` emitting contact core flash + `42 / 64 / 88` high-velocity radial steel lances (`len` up to `1.10m`, `width 0.014–0.024m`) |
| **Hitstop & Slow-Mo Escalation** | Crisp impact freeze at the moment steel bites armor, followed by dramatic slow-mo follow-through | `0ms` hitstop freeze; identical `slowMoTimer = 0.18s @ 0.30x` (`combat_fsm.js`) and `trauma = 0.42` (`camera_rails.js:201`) across `HUGE`, `MEGA`, and `ULTRA` | True **hitstop frame-freeze** (`hitstopTimerSec` pausing character mixers & FSM while keeping camera shake + HDR bloom alive!) + 3-tier slow-mo, FOV punch, and Dutch roll |

### 5.2 Exact 3-Tier Finisher Parameter Matrix (`HUGE` vs `MEGA` vs `ULTRA` / `MASSIVE`)

To be wired across [public/js/combat/combat_fsm.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/combat/combat_fsm.js), [public/js/main.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/main.js#L2347-L2366), [public/js/engine/camera_rails.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/engine/camera_rails.js#L198-L212), and [public/js/engine/vfx_trails.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/engine/vfx_trails.js):

| Parameter | Normal Combo Hit (`1x`) | **3-Hit `HUGE HIT!`** (`tierRank = 1`, `2.0x` Dmg) | **4-Hit `MEGA HIT!`** (`tierRank = 2`, `2.5x` Dmg) | **5-Hit `ULTRA HIT!`** (`tierRank = 3`, `3.0x+` Dmg) |
| --- | --- | --- | --- | --- |
| **Hitstop Freeze (`hitstopSec`)** | `0.018 s` (`18 ms`) | **`0.055 s` (`55 ms`)** | **`0.090 s` (`90 ms`)** | **`0.135 s` (`135 ms`)** |
| **Post-Hitstop Slow-Mo** | None (`1.00x`) | **`0.15 s` @ `0.45x`** | **`0.24 s` @ `0.32x`** | **`0.34 s` @ `0.20x`** |
| **Renn Step-In Lunge (`Z`)** | `+0.28 m` (`0.22s` hold) | **`+0.36 m`** (`0.28s` hold) | **`+0.43 m`** (`0.34s` hold) | **`+0.52 m`** (`0.42s` hold) |
| **Camera FOV Punch (`fovOffset`)** | `-1.2°` subtle push | **`-3.0°` zoom-in** | **`-4.8°` zoom-in -> `+1.5°` snap** | **`-6.8°` heroic close-in -> `+2.5°` release** |
| **Camera Elevation & Framing** | Standard duel rail | Lower `-0.08m`, swing `+0.14m` right | Lower `-0.14m`, swing `+0.22m` right | **Heroic low-angle `-0.20m`, `+0.30m` 3/4 side orbit (`gold_01` angle!)** |
| **Camera Dutch Roll (`rollDeg`)** | `±1.2°` along slash X | **`±2.8°`** along slash vector | **`±4.6°`** along slash vector | **`±7.0°`** dramatic cleave tilt |
| **Camera Trauma (Shake)** | `0.16` | **`0.34`** | **`0.50`** | **`0.72`** |
| **Slash Ribbon Mode** | Standard weapon palette (`0.19s`) | Brightened HDR `1.25x` (`0.22s`) | Dual white-gold + cyan inner edge (`0.25s`) | **Full `gold_01` Dual Concentric White-Gold + Electric-Cyan Arc (`0.30s`, `36` segs)** |
| **Radial Steel Sparks** | `16` sparks (`<= 0.45m`) | **`42` sparks (`<= 0.72m`)** | **`64` sparks (`<= 0.92m`) + flash** | **`88` radial steel lances (`<= 1.15m`) + shockwave ring** |
| **Wrecker Stagger Reaction** | `Hit_React_Light` (`1.0x`) | `Hit_React` (`0.95x`) | `Hit_React_Heavy` (`0.90x` + `-0.12m` knockback) | `Hit_React_Heavy` / `Stagger_Break` (`0.82x` + `-0.24m` knockback) |
| **Callout Typography** | Damage number only | Gold `HUGE HIT!` (`1.15x` scale) | Amber-Gold `MEGA HIT!` (`1.30x` scale) | Incandescent Cyan-Gold `ULTRA HIT!` (`1.50x` scale + screen edge flash) |

---

## 6. Exact Phase 1B Implementation Checklist & Verification Plan

Once `@coordinator` unlocks `public/` for Phase 1B edits, `@combat-spec` will execute the following surgical, conflict-free changes (verified against `63/63` existing suites + a new `tests/test_human_latency_and_feel.mjs` suite):

1. **[public/js/combat/enemy_ai.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/combat/enemy_ai.js):**
   - Rebalance all sub-threshold base `windupDurationSec` values across `A1..A3`, `B1..B3`, `C1..C2`, `D1..D3`, `E1..E2`, and `GK-1..GK-3` per Section 2.2.
   - Apply diminishing-returns speed compression above `1.12x` so `the Cantor` (`1.38x`), `the Briner` (`1.35x`), `the Tallywife` (`1.25x`), and `<35% HP` rage feel noticeably faster than `Hedge Knight` (`1.0x`) without ever violating human choice-reaction physics.
2. **[public/js/combat/combat_fsm.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/combat/combat_fsm.js):**
   - Enforce `HUMAN_WINDUP_FLOORS_SEC` (`>= 0.48s` lead light, `>= 0.45s` mid-flurry light -> `>= 0.485s` impact, `>= 0.68s` unparryable/unblockable/medium, `>= 0.82s` heavy slam) inside `_loadCurrentChainSwing()`.
   - Widen proportional late-windup parry window (`max(0.38s, min(0.48s, scaledWindupSec * 0.52))`).
   - Recalibrate `SWORD_CLASH_QTE` (`CLASH_TAP_GAIN = 0.118`, `pushDecayRate = clamp(0.20 + 0.0009 * level, 0.20, 0.38)` -> `3.4–4.9 taps/sec`, strictly `<= 5.5 taps/sec`).
   - Recalibrate `STAB_OPPORTUNITY` (`1.50s` single reticle, `1.35s` per Clash multi-stab reticle, strictly `>= 1.35s`).
   - Add `hitstopTimerSec` & include `tierRank` / `comboTier` (`HUGE`, `MEGA`, `ULTRA`, `MASSIVE`) metadata on `PLAYER_SLASH_HIT` events.
3. **[public/js/combat/gestures.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/combat/gestures.js) & [public/js/combat/magic_runes.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/combat/magic_runes.js) (coordinating with `@items-magic` / `@world-story` if `combat_hud.js` is touched):**
   - Raise `STAB_MAX_TAP_DURATION_SEC` to `0.28s` and effective Stab screen radius floor to `52px`.
   - Raise `MULTI_STROKE_GRACE_REAL_SEC` to `0.44s`, `DRAW_TIMEOUT_REAL_SEC` to `2.60s`, and `MIN_CONFIDENCE` to `0.74`.
4. **[public/js/main.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/main.js) & [public/js/engine/camera_rails.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/engine/camera_rails.js) (and `vfx_trails.js` / `renderer_pbr.js` with `@tech-scout`):**
   - Implement true hitstop freeze (`hitstopTimerSec` pausing character mixers & FSM while keeping camera shake/trails live) + tiered `HUGE` / `MEGA` / `ULTRA` slow-mo, lunge, heroic low-angle `gold_01` camera punch + Dutch roll, dual white-gold/cyan concentric finisher ribbon, and `42 / 64 / 88` long radial steel sparks.
5. **[public/js/qa/human_playtest_bot.js](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/public/js/qa/human_playtest_bot.js):**
   - Implement `?human_latency=250` (`humanLatencyMs` option) enforcing a genuine `250ms` stimulus-onset perceptual delay on Wrecker windups, Stab reticles, and Clashes + `5.13 taps/sec` Clash tap cap + `UNREACTABLE_STRIKE` telemetry assertion.
   - Verify full 22-stage campaign + Arena + 1v1 playthrough passes `0` anomalies with `humanLatencyMs: 250` active!
