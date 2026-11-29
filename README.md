# Infinity Blade (2010, v1.0–v1.4) — Complete Mac, iPhone & iPad 3D Recreation

A complete, 1:1 faithful, `$0.00`-cost 3D WebGL2 recreation of ChAIR Entertainment & Epic Games' landmark 2010 iOS classic ***Infinity Blade*** — encompassing **v1.0 Launch**, **v1.1 Content Pack #1**, **v1.2 *The Deathless Kings***, **v1.3 *Infinity Blade: Arena***, and **v1.4 *Awakening***.

Engineered for **Apple Silicon macOS**, **60–120 Hz iPhone / iPad Fullscreen Progressive Web App (PWA)**, and **Native Xcode `WKWebView` iOS App** play with **zero external npm dependencies**, **zero CDN/network dependencies**, and **100% offline air-gapped playability**.

---

## 1. One-Command Mac Launch (`npm start`)

From the repository root, start the zero-dependency multi-threaded LAN server (with RFC 9110 `HTTP 206 Partial Content` `.m4a` streaming and `.glb` / `.webp` MIME support):

```bash
npm start
# Runs: python3 scripts/serve_https_lan.py --host 0.0.0.0 --port 8090
```

Then open **[http://localhost:8090](http://localhost:8090)** in **Safari** or **Chrome** on your Mac.

- Want simultaneous local **HTTP (`:8090`) + SAN TLS HTTPS (`:8443`)** for wireless iOS testing? Run:
  ```bash
  npm run serve
  # Or use the interactive terminal QR launcher:
  ./scripts/play_on_mac_and_iphone.sh
  ```

---

## 2. Wireless iPhone / iPad Fullscreen PWA (`100%` Offline, `$0.00`)

Play fullscreen on your iPhone or iPad with Dynamic Island safe-area insets, edge-swipe guards, and full Airplane-Mode offline caching — with **zero 7-day sideloading expiration**:

1. Connect your **Mac** and **iPhone / iPad** to the same local Wi-Fi network and run `npm start` (or `npm run serve`).
2. On your Mac, open **Options -> Play on iPhone / iPad** inside the game UI to display the built-in offline **`21×21` ISO/IEC 18004 LAN QR Card** (or scan the QR code printed in your terminal) with the **iPhone Camera**.
3. Once the game opens in **iOS Safari**, tap **Share `[↑]` -> Add to Home Screen -> Add**.
4. Launch **Infinity Blade** from your Home Screen and rotate to **Landscape**!
   - `public/sw.js` pre-caches 100% of the game shell & ES modules and caches all `22` Citadel/Coliseum `.glb` arenas, `28` Titan `.glb` rigs, `9` Siris armor `.glb` rigs, `156` `.webp` studio icons, and `81` `.m4a` VO/SFX/Music tracks (`HTTP 206` byte-range sliced) for **100% offline play**.

---

## 3. Native Xcode iOS / iPadOS App (`$0.00` Personal Team)

Prefer a native `.app` binary installed directly over USB via Xcode? A complete zero-dependency SwiftUI + `WKWebView` bundle wrapper lives in `ios/InfinityBladeWrapper/`:

1. Open **Xcode** and follow the 4-step setup in `ios/InfinityBladeWrapper/README_XCODE.md` (`InfinityBladeApp.swift`, `GameWebView.swift`, and landscape-locked `Info.plist`).
2. Add the repository's `public/` directory to the Xcode target as **"Create folder references"** (blue folder icon).
   - `BundledGameSchemeHandler` serves `ibapp://local/index.html?nosw=1` directly from the app bundle with native `HTTP 206 Partial Content` `.m4a` audio slicing, `AVAudioSession` playback, home-indicator auto-hide, and full system-edge gesture deferral.
3. In **Signing & Capabilities**, select your **`$0.00` Apple ID Personal Team**, connect your iPhone or iPad via USB, and press **Cmd + R**.

---

## 4. Controls Reference (`Touch`, `Keyboard / Mouse`, `Gamepad`)

You can also view the live illustrated reference anytime in-game via **Options -> Controls Guide** or **Pause -> Controls Guide**.

| Action | Touch (iPhone / iPad) | Keyboard & Mouse (Mac) | Gamepad (Xbox / DualSense / MFi) |
| :--- | :--- | :--- | :--- |
| **8-Way Sword Slash** | Swipe anywhere across the arena (`8` octants) | Click-drag slash across canvas **or** Arrow Keys | Flick **Right Stick** (`8` directions) |
| **Parry (`Parry!`)** | Swipe opposing / colinear to incoming Titan blade | Drag-slash or Arrow Key matching swing plane | Flick **Right Stick** into/opposing swing |
| **Dodge Left / Right** | Tap bottom-left `<` / bottom-right `>` dodge buttons | `A` / `D` (or `Left` / `Right` dodge buttons) | **D-Pad Left / Right** or **Left Stick** |
| **Center Shield Block** | Hold bottom-center **Shield** button | Hold `Space` or `S` | Hold **LB / L1** or **LT / L2** |
| **Weak-Point `Stab!`** | Tap pulsing blue reticle on stunned Titan | Click pulsing reticle **or** press `Space` | Press **A / Cross (`✕`)** |
| **Sword Clash (`TAP!`)** | Rapidly tap screen (multi-touch supported) | Rapidly click **or** mash `Space` | Rapidly tap **A / Cross (`✕`)** |
| **Super Move** | Tap top-left **Super** medallion at `100%` | Press `Q` | Press **RB / R1** or **Y / Triangle (`△`)** |
| **Cast Magic Rune** | Tap top-right **Magic** medallion -> trace rune in `0.12x` slow-mo | Press `E` -> drag rune (`O`, `\|`, `/_/`, `X`, `/\`, `\/`) | Press **X / Square (`□`)** -> trace or auto-cast |
| **Pause / Dismiss Modal** | Tap top-left Pause glyph | Press `Escape` (`Esc`) | Press **Menu / Options (`Start`)** |
| **Exploration Pan & Loot** | Drag to look around; tap Blue Route Circles, Chests, Gold & Potions | Click-drag to pan; click world nodes & loot sparkles | **Left/Right Stick** look; **A / Cross** advance |

---

## 5. Accessibility & Quality-of-Life Features

Configured anytime under **Options** (persisted automatically across sessions & save slots):

- **Okabe-Ito Colorblind Mode**: Remaps combat telegraphs, glints, and focus rings to high-distinction **Okabe-Ito** hues (`#56B4E9` Sky-Blue Parryable, `#E69F00` Amber Unparryable Kick/Bash, `#CC79A7` Reddish-Purple Unblockable Guard-Crush) paired with distinct geometric indicator silhouettes.
- **Reduced Motion**: Attenuates camera shake, hitstop freeze frames, FOV breathing, and lightning flash spikes while preserving exact combat timing windows.
- **Large Subtitles**: Scales up lower-third **Pangean + English** cutscene & taunt subtitles with high-contrast framing.
- **Keyboard & Screen-Reader Semantics**: Full semantic `role="dialog"` / `aria-modal="true"` landmarks, live `aria-pressed` state sync, crisp champagne-gold `:focus-visible` outlines, and `Escape` key modal dismissal across all `14` UI screens.
- **5 Independent Save Slots + JSON Backup**: Switch between `5` independent lineages in **Options -> Save Slots**, with one-click offline `.json` export/import and `QuotaExceededError`-resilient storage.

---

## 6. Complete Canonical Story Routes & Endgame Modes (`v1.0–v1.4`)

- **Opening Prologue & Generational Bloodlines (`BL 1..N`)**: Experience *The Sacrifice* (`NODE_00`, 20 years earlier), swear the iconic Pangean cliffside oath (*"Padre, vego vonzé"* — *"Father, I will avenge you"*), and ascend `22` Dark Citadel & Coliseum stages (`NODE_00..NODE_18`) across `4` branching Blue-Arrow forks (`Upper Ramparts`, `Sunset Colonnade`, `Keep Interior`, `Tower Elevator`, or `Dungeon Keep Well`).
- **Secret Negative Bloodlines (`BL -1 .. -10`)**: Fall to The Dark Knight during the Prologue tutorial (`NODE_00`) and choose **Restart Castle** to enter `"20 Years Earlier"` (`Bloodline -1`, *How'd You Do That?*) wearing the loaned **Dark Mech** set. Push down to **`Bloodline -10`** to permanently unlock the **Dark Mech** equipment set (*Delved Too Deeply*).
- **Ending A — Join the God King (*Not In Kansas*)**: In the Throne Room (`NODE_11`), bring **Raidriar** to `<= 33% HP` to trigger the mid-fight disarm confrontation (`SCENE_05A`) and select **Join the God King** to witness the dark alliance ending (`SCENE_05`).
- **Ending B — Slay Raidriar & Claim The Infinity Blade (*Now Stay Down!* / *Usurper*)**: Refuse Raidriar's offer (`SCENE_05B`), reclaim your fallen sword, defeat the God King, witness the `8`-Citadel **`BEACONS`** orbital hologram (`SCENE_06`), unlock **The Infinity Blade** (`wpn_43`), and advance to the next Bloodline.
- **Dungeon Soul Cells (`v1.2 The Deathless Kings` — *Prison Break* & *King Slayer*)**: Carry **The Infinity Blade** (`wpn_43`) down into the `NODE_14A` Dungeon Obelisk Chamber and insert it into the pedestal (`SCENE_07A`) to unseal all three ancient Deathless Kings:
  - **`NODE_15` Kuero** -> drops **Dragoor Scale** (`rng_17`)
  - **`NODE_16` Gortoel** -> drops **Dragoor Bone** (`shd_25`)
  - **`NODE_17` Ealoseum** -> drops **Dragoor Blade** (`wpn_44`)
- **Ending C — The Rebirth Chamber & `NewGame+` (*All Good Things...* & *New Mastery*)**: Unseal `NODE_18` after clearing all three Soul Cells, destroy **Zero Mech** (`SCENE_08A`), survive the **zero-heal mirror-stat twist duel** against your ancestor **Archarin** (`SCENE_08B`), and witness the True Ending **`EARTH_MOON`** `#40F4FF` 3D hologram (`SCENE_08C`). Then launch **`NewGame+`** (`Item^2`, `Item^3`, ... uncapped item re-mastery while retaining your Character Level and allocated Skill Points) or keep your gear to continue Bloodlines.
- **Update `v1.3` Arena Modes (*Survivor* & *Titan Master*)**:
  - **15+ Wave Single-Player Survivor**: Continuous Coliseum survival with persistent HP & Shield durability between waves (`0` free auto-heals; heal via level-ups, potions, Heal spells, or equipping new armor). Survive `10` waves for *Survivor*.
  - **6-Titan 1v1 Play-as-Titan Multiplayer**: Local asymmetric `4`-round Knight vs. Titan championship featuring `6` playable Titans (`titan_01..26`) and dynamic comeback gold.
- **All `15` Game Center Achievements (`460` Points)**: Track all `15` canonical `v1.0`, `v1.2`, and `v1.3` achievements live under **Title / Options -> Achievements**.

---

## 7. Live Autonomous Playtesting (`?bot=zeta` & `?bot=human`) & Automated QA

### Watch Live Autonomous Playtesters in Your Browser (`$0.00`, `0 GB` Local JS)

With `npm start` running, open either autonomous playtester directly in Safari or Chrome:

- **Real-Time `1.0x` `MOSS-Zeta` Dual-Loop Playtester (`?bot=zeta`)**:
  - Open **[http://localhost:8090/?bot=zeta](http://localhost:8090/?bot=zeta)**
  - Implements OpenMOSS `MOSS-Zeta`'s real-time dual-loop architecture natively in `$0.00` zero-weight JavaScript (`public/js/qa/moss_zeta_realtime_harness.js`):
    1. **Shared `200ms` Action-Window Scheduler**: Streams timestamped `[tStartMs, tEndMs]` controller/touch action slices driven strictly by **real `1.0x` wall-clock `requestAnimationFrame` / `performance.now()`** (cleanly dropping expired slices on frame jitter — zero synthetic `dt` fast-forwarding).
    2. **Causal `50 Hz` (`20ms`) Perceptual Policy (`250ms` Delay Ring-Buffer)**: Acts strictly on delayed (`t - 250ms`) visual luminance/flash & enemy silhouette observations (`0` future oracle peeking).
    3. **Asynchronous `1 Hz` Strategic Brain + Live HUD Pill**: Plans castle routing, Store purchases, Skill Point allocation, potion usage, and boss phases while displaying the translucent `MOSS-ZETA 1.0x` telemetry pill.
- **22-Stage Physiological Human-Latency Verifier (`?bot=human`)**:
  - Open **[http://localhost:8090/?bot=human](http://localhost:8090/?bot=human)** (optional device profiles: `&input=touch`, `&input=keyboard`, `&input=gamepad`, `&fresh=1`)
  - Runs `HumanPlaytestBot` (`public/js/qa/human_playtest_bot.js`) under a `250ms` physiological perceptual delay across all `22` campaign, Store, Magic, Parry, Stab, Clash, and UI verification stages.

### Command-Line QA Suite & Offline Asset Pipeline

Run the full `190+`-test ES2024 Node verification suite (covering 60 Hz combat physics, upright heroic spine posture, `1,000`-step multi-device chaos fuzzing, `5,414`-strike `250ms` human-latency fairness proofs, `146` items, `28` Titans, `18` cutscenes, `33` Pangean VOs, `14` ARIA-accessible UI screens across `5` device viewports, `MOSS-Zeta` `1.0x` real-time scheduling, and live HTTP `206` / PWA parity) with a single command:

```bash
# Run all automated Node.js unit, integration, soak, and emulator playtest suites:
npm test

# Run the offline perceptual visual quality critic across all 11 rendered PBR showcase sheets (285 cells):
npm run audit:critic

# Rebuild all procedural PBR .webp textures, 3D .glb meshes, 156 icons, and 81 .m4a tracks offline:
./scripts/build_all_assets.sh
```
