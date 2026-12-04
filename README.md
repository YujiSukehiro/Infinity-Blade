# EBBSWORN

*The sea returns what the Light has taken.*

Ebbsworn is an original one-on-one swipe-duel game for the browser (WebGL2), for iPhone and iPad as a fullscreen PWA, and for iOS as a `WKWebView` app. It has zero npm dependencies and plays fully offline.

You are Odalie Renn, pilot of the grain-cog *Patient Wren*. You steered 212 people onto the reef because a light stood where no light should be. The wreckers who tend that light live on Garrow Stack, in a fortress built from the ships they have broken. At every ebb the sea sets you back on their beach to climb it. The full design is in `docs/ORIGINAL_GAME_BIBLE.md`.

---

## 1. Run it on a Mac

```bash
npm start
# python3 scripts/serve_https_lan.py --host 0.0.0.0 --port 8090
```

Open <http://localhost:8090> in Safari or Chrome. For HTTP (`:8090`) and HTTPS (`:8443`) together, for wireless iOS testing:

```bash
npm run serve
./scripts/play_on_mac_and_iphone.sh   # prints a QR code for the phone
```

## 2. iPhone / iPad as a fullscreen PWA

1. Put the Mac and the phone on the same Wi-Fi and run `npm start`.
2. In the game open **Options -> Play on iPhone / iPad** and scan the built-in offline `21×21` QR card with the phone camera.
3. In iOS Safari tap **Share -> Add to Home Screen**.
4. Launch **Ebbsworn** from the Home Screen and rotate to landscape. `public/sw.js` caches the shell, models, icons, audio and video for offline play.

## 3. Native iOS app

An Xcode project that wraps `public/` in a `WKWebView` lives in `ios/InfinityBladeWrapper/`; setup is in `ios/InfinityBladeWrapper/README_XCODE.md`. It signs with a free (`$0.00`) Apple ID Personal Team. `npm run sim:ios` builds and launches it in the iOS Simulator.

## 4. Controls

| Action | Touch | Keyboard and mouse | Gamepad (Xbox / DualSense / MFi) |
| :--- | :--- | :--- | :--- |
| Cut (8 directions) | Swipe | Click-drag or arrow keys | Flick right stick |
| Parry | Swipe against the incoming swing | Drag or arrow key on the swing plane | Flick right stick into the swing |
| Dodge left / right | Bottom-left / bottom-right buttons | `A` / `D` | D-pad or left stick |
| Block | Hold the shield button | Hold `Space` or `S` | Hold LB or LT |
| Stab an opening | Tap the pulsing reticle | Click it or press `Space` | A / Cross |
| Clash | Tap rapidly | Click rapidly or mash `Space` | Tap A / Cross |
| All Hands (super) | Top-left medallion at 100% | `Q` | RB or Y / Triangle |
| Tie a Knot (signal magic) | Top-right medallion, then trace the knot | `E`, then drag | X / Square |
| Pause | Top-left pause glyph | `Esc` | Menu / Options |
| Look around and salvage | Drag; tap route markers, chests and salvage | Click-drag; click | Sticks; A / Cross |

## 5. Accessibility

Under **Options**: **Okabe-Ito** colourblind mode with distinct telegraph shapes, **Reduced Motion** (shake, hitstop and flashes softened; timing windows unchanged), **Large Subtitles**, full keyboard and screen-reader semantics, and five independent save slots with JSON export and import.

## 6. The game

- **Prologue.** The deck of the *Patient Wren* on the night of the wreck. Brannoch Tole, the Shingle Reeve, comes over the rail. He hooks you over the side.
- **Ebbs.** Each run is an Ebb. You wake on the Shingle at slack water with the muster roll of 212 names inked on your arm, and climb: the Causeway and Chain Gate, Figurehead Yard, the Ropewalk, the Auction Floor, the Gallery of Bells, the Oil Stair, the Watch Room, the Lantern. Fall, and the Flood takes you; the next ebb puts you back, a little more salted.
- **The Keeper of the False Light.** Sabeth Marl is trimming the wick when you arrive. Beat her and the lens-crown rolls to your feet: **Tend** it (Ending: Tend), or **Break** it (Ending: Break). Breaking it splinters off the blade *Dead Reckoning* and does not put out the Light; by the next ebb the Court has a new Keeper.
- **The Throat.** *Dead Reckoning* fits the Tide Door below the Stack. Down there the officers of the Lamp Court are still at work: Isaude Pell the Tallywife in the Counting Vault, Hob Capstan in the Windlass Pit, the Briner in the Brine Cistern, then Fathom Nine the Bellman and Mistress Evenlode the Cantor at the Root, where the Light actually grows.
- **Spring Tides.** A harder secret mode, reached by losing the prologue duel and choosing to go again.
- **The Dry Dock.** Wreckers' pit fights in a drained ship basin: Survivor (wave survival) and a local one-on-one Multiplayer mode in which the second player fights as a wrecker.
- **Next Moon.** After the true ending, start again with everything harder.

Progress is the Muster: each level answers a drowned shipmate's name, and they lend you what they were good at. Wreckers speak Skerrant, their own cant, with subtitles; the Pilot and the drowned speak plainly.

## 7. Tests and tooling

```bash
npm test                 # node --test tests/test_*.mjs
npm run audit:critic     # offline visual quality critic (needs the Python venv and build/ outputs)
./scripts/build_all_assets.sh
```

Two autonomous playtesters run in the browser while `npm start` is up:

- <http://localhost:8090/?bot=zeta> — the `MOSS-Zeta` real-time (`1.0x`) dual-loop player in `public/js/qa/moss_zeta_realtime_harness.js`: a shared `200ms` action-window scheduler, a 50 Hz policy that only sees observations delayed by `250ms`, and a 1 Hz planner.
- <http://localhost:8090/?bot=human> — the human-latency verifier in `public/js/qa/human_playtest_bot.js`, which plays every stage under a `250ms` perceptual delay.

Some tests depend on generated outputs under `build/` and on optional Python packages; they fail on a clean checkout. See `docs/ASSET_REGEN_TODO.md` for binary assets that still need regenerating to match the bible.
