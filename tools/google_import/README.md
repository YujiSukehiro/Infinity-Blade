# google_import

File-based bridge from Google's web tools (Flow / Veo, AI Studio speech and music) to the game.
No API key, no network: you generate in the browser, download, and `ingest.py` turns the downloads
into the exact formats the game loads. Needs `python3` (stdlib only) and `ffmpeg`/`ffprobe` on PATH.

## Loop

```sh
# tools/google_import/shotlist.json is the real Ebbsworn list (20 scenes / 65 shots, 33 voice lines, 112 sfx,
# 11 music cues); shotlist.sample.json shows the format on a small scale.
python3 tools/google_import/status.py --next 3      # what to generate next, with prompts
#   ...generate in Flow / AI Studio, download into build/google_inbox/ with the entry id in the file name...
python3 tools/google_import/ingest.py --dry-run     # what would happen
python3 tools/google_import/ingest.py               # transcode into public/assets, register in
                                                    # assets/data/media_registry.json, rebuild asset_manifest.json
python3 tools/google_import/status.py --check       # exit 1 while anything is still missing
```

`ingest.py --watch` polls the inbox instead of running once. `--out-root DIR` writes into `DIR/assets/...`
instead of `public/` (state then lives in `DIR/_google_import/`), which is the way to try a batch safely.

## Finished masters (`--masters`)

A scene the story editor has cut as a whole (`tools/cutscene_edit/assemble.py`) arrives as
`build/cutscene_masters/<SCENE_ID>.mp4` + `<SCENE_ID>.beats.json` (+ `.report.json`). Install it as is:

```sh
python3 tools/google_import/ingest.py --masters --dry-run                 # what would be installed
python3 tools/google_import/ingest.py --masters                           # all finished masters
python3 tools/google_import/ingest.py --masters DIR --scene SCENE_01B_BOARDING
```

With no `DIR` it reads `build/cutscene_masters` of this checkout, or of the main checkout when run from a git
worktree (read-only: nothing there is moved or written). A master is never re-cut: the video is remuxed with
`+faststart` when it already meets the game's H.264 1280x720 spec and bitrate cap, else transcoded once with
keyframes forced at its cuts and beat starts; its continuous audio becomes the scene master `.m4a`. `shots`,
`cuts`, `subtitleCues`, `cantBeatIndex` and the trigger go straight from `beats.json` into the registry row,
which is marked `master` (raw-shot ingest then never rebuilds that scene; `"film": "master"` in the shot list's
`scenes` meta says the same before a master exists). A `beats.json` with `incomplete: true`, unsorted cues or
beat lengths that do not add up to the video is refused. Re-running is a no-op until the master changes.

A scene whose registry row has `"video": null` has no film yet: it plays as in-engine staging (its `spec` beats,
voice lines, `musicTrack` and subtitles) until a master is installed.

## Shot list (`shotlist.json`)

`{"entries": [...], "scenes": {...}}`, one entry per wanted file from Google:

| field | meaning |
| --- | --- |
| `id` | unique, `[A-Za-z0-9_-]{3,64}`. Put it in the download's file name. |
| `kind` | `cutscene_shot`, `vo`, `sfx` or `music` |
| `prompt` | text to paste into the Google tool |
| `durationSec` | target length. Shots are cut to it; for audio it is only checked. |
| `dest` | path under `assets/`. Optional: defaults to the folder the game reads for that kind. |
| `tool`, `title` | free-text hints shown by `status.py` |
| `startSec` | skip this much of the source first (default 0) |
| `scene`, `order` | shots only. All shots of a scene share one `dest`; the scene is built when every shot has arrived, in `order`. |
| `audio` | shots only: `"native"` (keep the clip's sound, default) or `"mute"` |
| `allowShort` | shots only: accept a clip more than 0.25 s shorter than `durationSec` |
| `fps` | shots only: 24, 25 or 30. Default: the first shot's rate if it is one of those, else 30. |
| `trimSilence` | audio only, default `true` |
| `fit` | audio only: `"trim"` hard-cuts to `durationSec` |
| `loopCrossfadeSec` | music only: fold the tail into the head so the file loops seamlessly (shortens it by that much) |

What the game should know about a file beyond its bytes (all optional; ingest copies it into the registry):

| field | on | meaning |
| --- | --- | --- |
| `subtitle` | shots | `"text"` or `{"s": "Speaker", "e": "text"}`: the subtitle shown while that shot plays |
| `voiceLines` | shots | ids of the `vo` entries spoken in the shot (documentation for whoever generates it) |
| `speaker`, `speakerName` | vo | voice profile id (`HERO_PILOT`, `KEEPER_VOICE`, ...; unknown ids get a neutral profile) and display name |
| `text`, `subtitle` | vo | the words as spoken, and the English subtitle when the line is in Skerrant |
| `direction`, `scene` | vo | delivery note and the scene the line belongs to (documentation) |
| `mixer` | sfx | any of `bus`, `priority`, `pitchVar`, `kind`, `sidechainDb` (defaults: combat bus, priority 0.8) |
| `trackTitle`, `bpm`, `baseHz`, `loop` | music | mixer row for the track (`loop` defaults to whether `loopCrossfadeSec` > 0) |

`scenes` is keyed by scene id: `title`, `chapterTitle`, `chapterSubtitle` (the chapter plate), `nodeId`, `musicTrack`,
`titleCard`, `trigger` (`{"type": "PRE_FIGHT", "nodeId": "NODE_05"}`, `{"type": "MANUAL"}` or `{"type": "ENGINE"}`),
`audioTransition` (`headFadeSec`, `tailFadeSec`, `leadInSec`, `nextTrackId`, `nextFadeSec`, `nextNodeId`, `nextZone`,
`nextInCombat`), `cantBeatIndex` (index of the story beat that carries the Skerrant line), and free-text `bible` / `summary`.

Two optional scene fields decouple the story from the cuts (a cut is one generated shot; a beat is one step of the
scene the player can skip to, and its dialogue line):

| field | meaning |
| --- | --- |
| `beats` | `[{"at": [shot, offsetSec]}, ...]` (shot is 1-based; the first beat must be at `[1, 0]`): where each story beat starts in the cut film. One beat may span several cuts, and a long cut may hold several beats. Without it there is one beat per shot. When the scene already has a staged `spec`, the number of beats must equal its playable beats (dialogue with a voice line, choice, camera move, gesture/action with a duration, fade) or ingest refuses; each playable beat's `durationSec` is then set to its beat's length, and a dialogue beat must be at least as long as its voice line + 0.38 s. |
| `subtitles` | `[{"at": [shot, offsetSec], "s": "Speaker", "e": "English", "c": "Skerrant"}, ...]`: timed subtitles on the film clock, independent of beats (`"e": ""` clears the line). Without it each shot's `subtitle` shows from the shot's start. All spoken lines must be in here when the scene has no voice files. |

## Matching downloads to entries

1. `--assign "File name.mp4=entry_id"` (repeatable).
2. The id appears in the file name as a whole token run, case-insensitive, any separators:
   `cs_intro_01.mp4`, `CS-Intro-01 (1).mp4`, `take3 cs_intro_01 final.mov`. `cs_intro_010.mp4` is a different id.
3. Fallback: Flow names downloads after the prompt, so a file with no id is compared with the prompts of the
   still-missing entries. A strong, unambiguous match is printed as a suggestion; it is only applied with `--fuzzy`.

Several files for one id: the newest wins, the others are reported. `.crdownload`/`.part` files, dotfiles and
anything starting with `_` are ignored. `--archive` moves ingested sources to `<inbox>/_done/`.

## What it writes

| kind | file | format |
| --- | --- | --- |
| scene video | `assets/video/cutscenes/<scene>.mp4` | H.264 High@3.1 yuv420p 1280x720 (letterboxed if not 16:9), 24/25/30 fps, CRF 20 capped at 3.7 Mbit/s (`VIDEO_SPEC` in `gi_lib.py`; changing it rebuilds every scene), 1 s GOP + keyframe at every cut, `+faststart`, AAC-LC 44.1 kHz stereo 144k |
| scene master audio | `assets/audio/cutscenes/<scene>.m4a` | AAC-LC 44.1 kHz stereo 192k, same length as the video, -16 dBFS RMS, peak <= 0.83. The game mutes the `<video>` and plays this. |
| `vo` | `assets/audio/vo/<id>.m4a` | AAC-LC 44.1 kHz stereo 192k, silence trimmed, speech -15 dBFS RMS, peak <= 0.85 |
| `sfx` | `assets/audio/sfx/<id>.m4a` | same container, silence trimmed, peak-normalised to 0.78 |
| `music` | `assets/audio/music/<id>.m4a` | same container, silence trimmed, -15 dBFS RMS, peak <= 0.85, optional loop crossfade |

Levels are plain dBFS RMS / sample peak (what `tools/qa/audit_audio_and_cutscenes.py` measures), re-checked on
the decoded AAC. A video download is fine as the source for any audio kind; only its audio track is used.

Then `assets/asset_manifest.json` is rebuilt by `tools/build_asset_manifest.py`. Its `files` list is the precached
offline pack: the app installs every listed file into IndexedDB and the service worker re-fetches a file when its
hash changes. Cutscene films (`assets/video/`) are **on-demand** media instead: listed under `onDemand` (with
`onDemandFiles` / `onDemandBytes`) and never installed eagerly. The player streams a film when its scene starts
(`<path>?v=<hash>`, so a new take is never served stale), the service worker keeps the copy it streamed, and a film
that cannot load (offline, never streamed) skips its scene (or jumps to its story choice). `totalBytes` and
`packVersion` cover the precached pack only. `sw.js` does not need a cache-name bump for media.

Re-running is a no-op: an entry is skipped while its source bytes, its shot-list recipe and its output files
are unchanged (`state.json` in the work dir). Drop a new take in the inbox and only that entry, and for a shot
its scene, is redone. `--video-codec hevc` exists, but the game's audits and tests expect H.264.

## The media registry

`public/assets/data/media_registry.json` is the one table the game builds its cutscene, voice, music and sfx
tables from at boot (`public/js/data/media_registry.js`); it is precached by `sw.js` and listed in the asset
manifest. `ingest.py` writes to it, so **a new id plays with no code edit**:

| section | row | written by ingest |
| --- | --- | --- |
| `cutscenes.<scene>` | `plate{chapterTitle,chapterSubtitle}`, `video{file,masterAudio,nativeAudio,durationSec}`, `shots[{durationSec,subtitle{s?,e,c?}}]` (one row per story beat), `cuts[sec]` (measured cut lengths), `subtitleCues[{atSec,s?,e,c?}]` (timed subtitles), `cantBeatIndex`, `audioTransition`, `trigger{type,nodeId?}`, `spec` (the staged scene: `nodeId`, `musicTrack`, `beats`) | measured video length, one `shots` row per story beat (its length in the cut film and the subtitle at its start), `cuts` and `subtitleCues`, plate/trigger/transition from `scenes`. An existing scene keeps its `spec`; a new scene gets one idle beat per shot. |
| `voiceLines.<id>` | `speakerProfileId`, `cantText`, `englishSubtitle`, `durationSec`, `file` | `durationSec` = measured length + 0.30 s (inside the audio auditor's window), text fields from the entry |
| `music.<id>` | `title`, `bpm`, `loop`, `url`, `baseHz` | from the entry, defaults 90 bpm / 73.42 Hz |
| `sfx.<id>` | `pitchVar`, `priority`, `kind`, `bus`, `sidechainDb` | defaults merged with `mixer` |

Also in the file: `cutsceneOrder` (the directed story order; ingest never changes it), `cutsceneAliases`,
`foeTauntVoiceIds`, `paths`. After a change ingest runs `node tools/media_registry/sync_catalogs.mjs`, which
validates the registry and regenerates `assets/data/voice_lines.json` from it (`--check` in CI style).

Triggers: `ENGINE` scenes are the ones the story code already calls by id. `PRE_FIGHT` plays once per session
before the first duel at `nodeId`. `MANUAL` (the default for a new scene) plays through
`game.playCutsceneById('<scene>')`; ingest prints a `note:` when a scene is left on `MANUAL` or a music track
is not named by any scene. `status.py` shows whether an id is registered in the `REG` column. Tests and the
audio auditor take their expected counts from the registry, so new ids do not break them.

It does not slice one clip into several sounds: one download becomes one file. Generate isolated sounds, or
cut the clip first.

## Tests

```sh
python3 tools/google_import/test_google_import.py     # also run by tests/test_google_import.mjs
```
