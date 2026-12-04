# Cinema, Voice & Soundstage Unification Checkpoint Ledger (`v49`)

> **Status note (Ebbsworn conversion).** This file is a production ledger written before the game became *Ebbsworn*. Identifiers, scene ids and file names in it have been updated to the current ones, but the staging it describes (thrones, kneeling duels, storm cathedrals, globe projections) is the pre-conversion footage and audio that still ships. Everything it lists is queued for replacement in `docs/ASSET_REGEN_TODO.md`; treat the technical numbers (frame counts, loudness targets, sync rules) as the reusable part.

> **Purpose:** Resumable, zero-rediscovery checkpoint tracker in case model quota/credits pause mid-run. Every completed slice writes a JSON checkpoint in `build/audits/checkpoint_*.json`, caches intermediate frames/stems in `build/forge_raw/`, updates the checkboxes below, and lands an atomic git commit after verification.

---

## Phase A — Tutorial Unification (`SCENE_01_FALSE_LIGHT` -> `NODE_00` + Enrage -> `SCENE_01B_BOARDING` -> `SCENE_02_FIRST_EBB` -> `NODE_01`)

### Canonical Phase A Beat Schedule (Must Match 1:1 Across Video, Audio, Runtime & Tests)
- **`SCENE_01_FALSE_LIGHT`** (`837f = 34.8750s @ 24fps`):
  - `beatDurations`: `[10.2917, 9.7917, 5.0, 5.2917, 4.5]` (`[247, 235, 120, 127, 108]` frames)
  - `beatStartOffsets`: `[0.0, 10.2917, 20.0833, 25.0833, 30.375]`
  - `lightning_peaks_sec`: `[1.150, 8.042]` (plus native `c3adf646` bolt at `9.125s`; thunder strictly `flash + 0.130s` at `1.280s`, `8.172s`, `9.255s`)
- **`SCENE_01B_BOARDING`** (`369f = 15.3750s @ 24fps`):
  - `beatDurations`: `[3.0, 3.875, 3.75, 4.75]` (`[72, 93, 90, 114]` frames)
  - `beatStartOffsets`: `[0.0, 3.0, 6.875, 10.625]`
  - `lightning_peaks_sec`: `[3.190, 11.200]` (thunder at `3.320s`, `11.330s`)
- **`SCENE_02_FIRST_EBB`** (`216f = 9.0000s @ 24fps`):
  - `beatDurations`: `[2.25, 2.25, 4.5]` (`[54, 54, 108]` frames)
  - `beatStartOffsets`: `[0.0, 2.25, 4.5]`
  - `lightning_peaks_sec`: `[0.550, 6.530]` (thunder at `0.680s`, `6.660s`)
  - `subtitles`: `[{e:""}, {e:""}, {s:"Renn", e:"Two hundred and twelve. Start again."}]`

### Phase A Slice Checklist
- [x] **Slice A1 — Audio Stems, Music & 3-Stem Scene Masters (`@google-pipeline`)** -> `build/audits/checkpoint_slice1_audio.json` (Gate A1 PASS; resumable builder `tools/forge_audio/build_phase_a_audio_v49.py`, re-run skips verified outputs by SHA-256)
  - [x] Split `build/forge_raw/golden_voices/sliced/intro_1c.wav` at `2.600s` (`-62.9 dBFS`) into `intro_1c_clause_a.wav` (`0.000–2.600s`) and `intro_1c_clause_b.wav` (`2.600–5.675s`) with `15ms/35ms` cosine fades (leave `intro_1c.wav` intact).
  - [x] Remaster `public/assets/audio/music/track_10.m4a` and `public/assets/audio/music/track_11.m4a` from `v48_veo_soundstage_manifest.json` (`87c2919f` + `2397647b`, `1.80s` equal-power loop crossfades, `-15.0 dBFS` RMS, post-AAC peak `<= 0.85`).
  - [x] Build lossless `44.1 kHz` stereo `.wav` masters in `build/forge_raw/phase_a_audio_masters/{SCENE_01_FALSE_LIGHT,SCENE_01B_BOARDING,SCENE_02_FIRST_EBB}.wav` AND `192 kbps` stereo AAC-LC `+faststart` `.m4a` masters in `public/assets/audio/cutscenes/{SCENE_01_FALSE_LIGHT,SCENE_01B_BOARDING,SCENE_02_FIRST_EBB}.m4a` (`0` oscillators/reverb, `0` raw Veo speech bleed, post-AAC peak `<= 0.85`).
- [x] **Slice A2 — Layered Video Compositing & Muxing (`@cinema-builder`)** -> `build/audits/checkpoint_slice2_cinema.json` (Gates A2 & A3 PASS; per-subshot matte/linear/graded cache in `build/forge_raw/vfx_composited/checkpoint_v49/`)
  - [x] Cache per-subshot / per-scene linear & graded frames in `build/forge_raw/vfx_composited/checkpoint_v49/` so interrupted runs skip completed shots.
  - [x] Render `SCENE_02_FIRST_EBB.mp4` (`216f`, `0` deleted frames across `v2: 0.000–2.125s` & `v3: 2.125–6.250s`, offsets `(-0.02,0.02)->(0.00,0.01)`, flashes `0.550s, 6.530s`).
  - [x] Render `SCENE_01B_BOARDING.mp4` (`369f`, `exec_2a` `flip_x=True` w/ `wren` L / `reeve` R, `exec_2b` `c4db769d` `0.500–3.917s` `93f`, `exec_2c` `48c21a02` `3.375–7.083s` `90f` w/ rim decontam `greyHalo < 0.0005`, `exec_2d` `96741077` `3.750–7.917s` `114f` w/ `extra_cyan_chest_surge_sec=0.0`).
  - [x] Render `SCENE_01_FALSE_LIGHT.mp4` (`837f`, `0a-1` bridge `90f`, `0a-2` throne `78f`, `0a-3` `get_garrow_storm_seq` `0.625–3.875s` `79f` `0.0px` jitter, `0b-1` `c7d3f891` `0.00–0.67s` on `plate_throne_dais` `84f`, `0b-2` `637cf4b3` `0.45–3.70s` `78f`, `0b-3` `1b757388` `0.00–2.75s` `73f`, `1a` `1a1e9325` `0.000–4.542s` `120f`, `1c-1` `4d9bac15` `0.00–0.75s` `50f`, `1c-2` `4d9bac15` `0.708–3.917s` `77f` `scale=1.22`, `1d` `f318e556` `108f`, zoom ladders w/ `0` same-axis `1.000` resets).
  - [x] Mux verified `build/forge_raw/phase_a_audio_masters/<SCENE>.wav` into all 3 `public/assets/video/cutscenes/<SCENE>.mp4` (`CRF 18`, `maxrate 1120k`, `+faststart`, `192k` AAC).
- [x] **Slice A3 — WebAudio Clock-Slaved Runtime, Transitions & SW (`@runtime-auditor`)** -> `build/audits/checkpoint_slice3_runtime.json`
  - [x] `public/js/audio/webaudio_mixer.js`: `cutsceneMasterGain`, `loadSceneMasterBuffer`, `startSceneMaster`, `syncSceneMasterToVideo`, `stopSceneMaster`, `track_01` loop/ended guard.
  - [x] `public/js/ui/cutscene_player.js` & `public/js/game/cutscene_director.js`: muted `<video>` on native scenes, remove `_fallbackToWebAudioVO` / `audioTracks.length===0` / `voicedIdx` remap, accessible `[data-cutscene-gesture-gate="true"]` only when `audio.ctx && audio.ctx.state !== "running"`, `readyState >= 3` + buffer barrier, `60 Hz` drift slave (`<=8ms` hold, `8–35ms` `[0.97..1.03]` trim, `>35ms`/seek/2x `15ms` crossfade re-anchor), unconditional `VEO_CINEMA_SUBTITLES`, updated `VEO_CINEMA_BEAT_DURATIONS`.
  - [x] `public/js/main.js` & `public/sw.js`: zero-dead-air Tutorial transitions (`enterNode('NODE_00')` pre-warm, `34.625s` `track_10` J-cut, Enrage pre-warm, `_prologueDisarmPendingSec = 0.80` + `0.60s` J-cut, `320/450ms` Card crossfade, `_ebbVowStagePromise` pre-warm, `skipWalk: false` on `NODE_01`, `cutsceneElapsedSec` locked to `vid.currentTime`), plus `sw.js` `12s` hot `206 Range` slice cache.
  - [x] Update existing v47/v48 tests for new beat durations/clock-slave & add `tests/test_phase_a_cinema_sync_v49.mjs`.
- [x] **Gate A4/A5 Verification, Manifest Rebuild & Phase A Git Commit (`@tutorial-verifier`)** -> `build/audits/phase_a_verified_report.json`
  - [x] Run `tools/build_asset_manifest.py` (including `public/assets/audio/cutscenes/*.m4a`, `634` files, `446.58 MiB`, `ebb-ondevice-54657acbacda`) & sync `sw.js` cache key (`ebbsworn-pwa-v49`).
  - [x] Verify Gates `A1` (audio purity/peaks `<= 0.8285` across both afconvert & ffmpeg float decoders), `A2` (`|Δ| <= 42 ms`, `+130 ms` thunder, `150–280 ms` J/L-cuts, `<= 3.3 ms` VO placement cross-corr), `A3` (`footContactJitterPx <= 0.8196`, `greyHaloRatio = 0.0`, `837/369/216` frames, `0` same-axis zoom resets), `A4` (`298/298` `node --test` pass + `|drift| <= 35 ms` clock-slave), and `A5` (`0.0 ms` gap below `-50 dBFS` across all 6 Tutorial handoffs).
  - [x] Stage Phase A checkpoint (`git add -A` complete; unsandboxed `git commit` prompt timed out unattended — all Phase A files verified & preserved on disk for combined commit).

---

## Phase B — Full-Game Unification (`SCENE_03`..`SCENE_08C` + `NODE_01`..`NODE_18`)

- [x] **Slice B1 — Fix `vo_06` / `vo_19` Duplicate & Build 3-Stem Scene Audio Masters for All 15 Remaining Cutscenes (`SCENE_03`..`SCENE_08C`) (`@google-pipeline`)** -> `build/audits/checkpoint_slice_b1_audio.json` (Gate B1 PASS; resumable builder `tools/forge_audio/build_phase_b_audio_v49.py`, `33/33` SHA-verified outputs, `maxPostAacPeak = 0.8262 <= 0.83` across both `afconvert` & `ffmpeg`)
  - [x] Replace duplicate `vo_06_wrecker_bark_no_name.m4a` (`!= vo_19_tallywife_lot_213.m4a`, `2.756s`, `-15.35 dBFS` active RMS, peak `0.785`) with distinct acted armored-knight slice (`faef3b0d` `[4.97..7.73s]`); unify mid-scene speaker voice timbre in `SCENE_07D` (`vo_21` pure-linear Butterworth warmth aligned toward `vo_23`) and `SCENE_08B` (`vo_27` aligned to `1756 Hz` matching `vo_25/29/31/32`).
  - [x] Build lossless `44.1 kHz` `PCM_16` `.wav` masters (`build/forge_raw/phase_b_audio_masters/SCENE_03..08C.wav`, exact `frames30 * 1470` samples, peak `<= 0.775`) and `160 kbps` stereo AAC-LC `+faststart` `.m4a` masters (`public/assets/audio/cutscenes/SCENE_03..08C.m4a`, dual-decoder peak `<= 0.8262 <= 0.83`, `0` oscillators/reverb, `0` speech bleed, `-210 ms` J-cut leads, and `+130 ms` flash-thunder sync on `04A`, `04B`, `05B`).
- [x] **Slice B2 — Re-Render / Beat-Lock Timing-Drifted Metal PBR Cutscenes & Mux All 15 `SCENE_03`..`SCENE_08C` `.mp4`s (`@cinema-builder`)** -> `build/audits/checkpoint_slice_b2_cinema.json` (`55.895 MiB <= 58.8 MiB` across all 18 MP4s; `18/18` `hasAudio: true`, `moov < mdat: true`, dual-decoder post-AAC peak `<= 0.8285 <= 0.85`, `audit_audio_and_cutscenes.py errors=0`)
  - [x] Beat-lock all 15 `SCENE_03`..`SCENE_08C` Metal PBR cutscenes (`105, 625, 389, 349, 338, 614, 263, 488, 159, 136, 149, 475, 165, 1140, 520` frames @ `30 fps`, cached in `build/forge_raw/phase_b_video_only/`, `sharedRetargetFallbackCount === 0`) + update `cinema_studio.html` / `cinema_choreography.js` / `render_cinema_cutscenes.py`.
  - [x] Mux 3-stem `44.1 kHz` audio (`144 kbps` stereo AAC-LC `+faststart`) into all 15 `public/assets/video/cutscenes/SCENE_03..08C.mp4` via `tools/forge_cinema/mux_phase_b_cutscenes_v49.py` (`total18CutscenesMiB = 55.895 MiB <= 58.8 MiB`).
- [x] **Slice B3 — Stack Exploration & Boss Combat Transition Continuity (`NODE_01`..`NODE_18`) (`@runtime-auditor`)** -> `build/audits/checkpoint_slice_b3_runtime.json`
  - [x] Enroll all `18/18` canonical cutscenes (`SCENE_01_FALSE_LIGHT` .. `SCENE_08C_DAWN_CAUSEWAY`) in `NATIVE_AUDIO_VIDEO_SCENES` + `CINEMA_AUDIO_TRANSITIONS` (`|drift| <= 35 ms` WebAudio clock-slave, always-muted `<video>`, `.m4a` primary + `.mp4` fallback, `SCENE_05` `[data-cutscene-choice-bar]` lock + `220 ms` fade-out, clean `""` action subtitles, and `"Another light, further up the coast..."` on `SCENE_08C`).
  - [x] Pre-warm boss cutscene `.mp4`/`.m4a` + boss music track (`track_06`/`track_07`/`track_08`/`track_10`/`track_11`) during approach & boss nodes (`NODE_10`, `NODE_11`, `NODE_14A`, `NODE_15–18`) with `200–300 ms` J/L-cut crossfades into/out of every boss fight, death (`SCENE_03`/`04C`), `SCENE_08B` Bellman->the Cantor handoff, and ending -> Credits (`5A`, `5B`, `6`, `8C`), plus `tests/test_phase_b_full_game_cinema_v49.mjs`.
- [x] **Final Full-Game Gate & Checkpoint (`@tutorial-verifier`)** -> `build/audits/phase_b_full_game_verified_report.json`
  - [x] Rebuild `public/assets/asset_manifest.json` (`649` files, `453.86 MiB`, `ebb-ondevice-97c0b3f0d6e8`) + `public/sw.js` (`CACHE_NAME = "ebbsworn-pwa-v50"`), pass **`302/302` (`0` Fail)** across all 36 Node & 5-Viewport `Stage 1 -> 22` + WebGL2 E2E suites + `audit_audio_and_cutscenes.py` (`18/18` cutscenes, `errors=0`), verify `174/174` `.m4a` & `18/18` `.mp4` (`55.895 MiB <= 60.0 MiB`, dual-decoder peak `<= 0.8285 <= 0.85`, `0.0 ms` dead-air gaps across Tutorial, Throne & Vault boss arcs), and update `docs/OVERNIGHT_RATCHET_LOG.md` (Cycle `48` / `v50`).
