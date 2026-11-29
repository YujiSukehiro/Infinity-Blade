# Infinity Blade (2010, v1.0–v1.4) — Complete Mac & iPhone 3D Recreation

A complete, 1:1 faithful, zero-cost (`$0`) 3D WebGL2 recreation of ChAIR Entertainment & Epic Games' landmark 2010 iOS classic ***Infinity Blade*** — encompassing **v1.0 Launch**, **v1.1 Content Pack #1**, **v1.2 *The Deathless Kings***, **v1.3 *Infinity Blade: Arena***, and **v1.4 *Awakening***.

Engineered specifically for **Apple Silicon macOS** and **60fps / 120Hz iPhone Fullscreen Progressive Web App (PWA)** play with **zero external npm dependencies**, **zero paid APIs**, and **zero 7-day sideloading certificate expiration**.

---

## Quickstart: Play on Mac & Install on Your iPhone (`$0`)

From the project root (`/Users/connor/Coding/Personal/Games/Infinity Blade`), run:

```bash
./scripts/play_on_mac_and_iphone.sh
```

### 1. Play on This Mac
Open **[http://localhost:8080](http://localhost:8080)** in Chrome or Safari.

### 2. Play & Install Offline on Your iPhone (Recommended)
- **Instant Local Wi-Fi Play**: Scan the terminal QR code with your iPhone Camera (opens `http://<your-mac-lan-ip>:8080` on home Wi-Fi) and rotate your iPhone to **Landscape**.
- **Permanent 100% Offline Fullscreen Home-Screen App (Never Expires)**:
  1. Launch with the built-in Cloudflare HTTPS tunnel:
     ```bash
     ./scripts/play_on_mac_and_iphone.sh --tunnel
     ```
  2. Open the printed `https://*.trycloudflare.com` link in **iPhone Safari**.
  3. Tap **Share `[↑]` -> Add to Home Screen -> Add**.
  4. Launch **Infinity Blade** from your iPhone Home Screen! It runs fullscreen (`black-translucent` safe-area HUD, zero browser chrome) and caches 100% of `.glb` 3D models, `.webp` PBR textures, and `.m4a` audio via `public/sw.js` for **Airplane-Mode offline play**.

*(An optional native SwiftUI `WKWebView` wrapper is also included in [ios/InfinityBladeWrapper/](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/ios/InfinityBladeWrapper/README_XCODE.md) if you ever install `Xcode.app` in the future.)*

---

## Controls Reference (iPhone Touch & Mac Desktop)

| Action | iPhone / Touch Screen | Mac Keyboard & Mouse |
| :--- | :--- | :--- |
| **8-Way Sword Slash** | Swipe anywhere across the arena (`L, R, U, D` + 4 diagonals) | Click-drag slash across canvas **or** Arrow Keys |
| **Dodge Left / Right** | Tap or hold bottom-left `<` / bottom-right `>` chevrons | `A` / `D` |
| **Shield Block** | Hold bottom-center **Shield Crest** | Hold `Space` or `S` |
| **Parry (`Parry!`)** | Swipe opposing / colinear to incoming Titan weapon swing | Drag-slash or Arrow key matching swing plane |
| **Weak-Point `Stab!`** | Tap pulsing blue reticle on stunned Titan | Click blue reticle |
| **Sword Clash (`TAP!`)** | Rapidly tap screen (supports multi-finger tapping!) | Rapidly click or tap `Space` |
| **Super Move** | Tap top-left **3-Claw Super Icon** when full (`100%`) | `Q` |
| **Cast Magic Rune** | Tap top-right **6-Star Magic Icon** -> trace rune in `0.12x` slow-mo | `E` -> drag rune shape (`O`, `\|`, `/_/`, `X`, `/\`, `\/`, `\|_\|`, `\| \|`) |
| **Exploration Look / Loot** | Drag to pan vista; tap Blue Circles, Chests, Gold Bags & Vial sparkles | Click-drag to pan; click interactive world prompts |

---

## Complete Canonical *Infinity Blade I* Scope

- **Combat & Stance Purity**: 60 Hz deterministic **1H Sword + Shield** duel FSM, prefix-free 3-hit `HUGE HIT!` (`2.0x`), 4-hit `MEGA HIT!` (`2.5x`), and 5-hit `ULTRA HIT!` (`3.0x`) combos, `Scratch!` (`0.20x`), flat `1/2/3 pt` Shield drain + unresisted elemental bleed-through, single-grade `|dot| >= cos(45°)` `Parry!`, **1st & 2nd Giant Weapon Disarm** (`Club -> Tree Trunk/Stone Pillar -> Bare-Handed Brawler`), `1.75s` `FINISHING BONUS!`, and **5 Post-Battle Victory XP Modifiers**.
- **All 146 Canonical Items + 10 Holiday Helms**: `54` Weapons (including Store-unlocked **The Infinity Blade** `514,900g` with `#00D8FF` electric-cyan slash arc, *Claymourn*, *Dragoor Blade*, *Kraken*, *Balloon of War*, *Lady Finger*, *Touch of Death*), `29` Shields, `31` Helmets (`40` models w/ calendar skins), `9` Full-Body Armors, `23` Magic Rings, and all **8 Spells (`Tiers 1–6`)**.
- **All 28 Titans & Bosses Across 5 Rigs**: `RIG_A_KNIGHT`, `RIG_B_BRUTE`, `RIG_C_DUAL` (*Wood Jester* 360° owl spin, *Plated Sorok*, *Kuero*), `RIG_D_GIANT` (*Feral Troll*, *Executioner*, *Warden*, *Gortoel*), and `RIG_E_MECH` (*Iron Golem*, *Plated Golem*, *Zero Mech*), **Raidriar** (`<=33% HP` diegetic 3D Throne choice & `Lv 100+` Magic/Elemental immunity), **Ealoseum**, and **Zero Mech -> Archarin** zero-heal mirror-stat finale.
- **22 Dark Citadel & Arena Stages**: Complete `NODE_00..NODE_18` DAG (`Temple of Lantimor`), 4 Blue-Arrow Forks, 10 free-opening/guarded Chests, 31 RNG loot anchors, `NODE_14A` Infinity Blade Obelisk lock, Negative Bloodlines (`-1..-10` `Dark Mech` set), Endings **A / B (`BEACONS` hologram) / C (`EARTH_MOON` hologram)**, `NewGame+`, **Survivor Arena**, and **1v1 Play-as-Titan Mode**.
- **WebGL2 (`#version 300 es`) Engine & Josh Aker IB1 Audio**: Cook-Torrance GGX PBR + per-zone cubemaps + UE3 Fresnel Rim-Light + `2048` PCF shadows + Dual-Kawase Bloom + ACES tonemapping, **11 canonical IB1 music stems**, **37 modal/foley SFX**, and **33 Klatt 4-formant spoken *Pangean* voice lines** (`"Padre, vego vonzé"`).

---

## Rebuilding Assets & Running Automated Tests

All Python 3D `.glb`, PBR `.webp`, and `.m4a` audio builders run **100% offline and crash-free** via `.venv`:

```bash
# Rebuild all PBR textures, 3D .glb models, 256x256 shop icons, and .m4a audio:
./scripts/build_all_assets.sh

# Render a 4-view 1024x1024 CPU GGX PBR turnaround sheet for any .glb:
.venv/bin/python tools/render_glb_preview.py public/assets/models/equipment/wpn_43.glb -o build/previews/wpn_43.png

# Run all ES2024 Node unit & integration test suites:
node --test tests/*.mjs
```
