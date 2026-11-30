# Infinity Blade — Custom Character Voice Reference Drop-In (`assets_src/voices/`)

Drop 1 or more clean mono/stereo `.wav` (or `.mp3` / `.flac` / `.m4a`, `6s–30s` recommended, zero background music) reference voice recordings into the per-character subdirectories below to steer **Voice Forge** (`tools/forge_audio/voice_forge.py`):

## Supported Character Reference Folders

| Folder | Mapped `VOICE_PROFILES` Speaker ID(s) | Canonical Character Role | Default Pre-Cached Fallback Reference |
| :--- | :--- | :--- | :--- |
| `assets_src/voices/siris/` | `SIRIS_DESCENDANT` | Siris / The Sacrifice (gravel-baritone knight) | `Blaidd_Elden_Ring_xtts_fineTune/ref.wav` |
| `assets_src/voices/father/` | `PROLOGUE_ANCESTOR` | The First Sacrifice / Father (veteran ancestral knight) | `Morgan_freeman_xtts_model/7_epoches/ref.wav` + `Blaidd` |
| `assets_src/voices/raidriar/` | `RAIDRIAR_GOD_KING` | Raidriar, The God King (cold, menacing Deathless sovereign) | `death_from_puss_and_boots_xtts/V2_Denoised_BEST/ref.wav` |
| `assets_src/voices/worker/` | `ARCHARIN_BLOOD_SLAVE` | Worker of Secrets / Archarin Blood-Kin (ancient scholar-knight) | `Gandalfvoz` (`gandalf.mp3`) + `Morgan_freeman` |
| `assets_src/voices/ealoseum/` | `EALOSEUM_KING` | Ealoseum, Imprisoned Deathless King (abyssal bass) | `death_from_puss_and_boots_xtts` + `Blaidd` |
| `assets_src/voices/kuero/` | `KUERO_KING` | Kuero, Silent Blade of Lantimor (rasping shadow whisper) | `John-Butler-Author-ASMR-voice/ref (2).wav` |
| `assets_src/voices/gortoel/` | `GORTOEL_GIANT` | Gortoel, Feral Deathless Giant (sub-bass roar) | `death_from_puss_and_boots_xtts` |
| `assets_src/voices/zero_mech/` | `ZERO_MECH_SYNTH` | Zero Mech Tactical Chassis (synthesized armored vocoder) | `Blaidd_Elden_Ring_xtts_fineTune/ref.wav` |
| `assets_src/voices/titan/` | `TITAN_KNIGHT_TAUNT` | Citadel Titan Sentinel (visored dark-plate knight) | `Blaidd_Elden_Ring_xtts_fineTune/ref.wav` |

## One-Command Synthesis & Zero-Shot Cloning

1. **Weight-Tuned `Kokoro-82M-bf16` Backend (100% CPU/Metal Offline, Default):**
   Extracts acoustic target descriptors (F0 median/IQR, Harmonic-to-Noise Ratio, 4-band spectral tilt & formant envelope, speaking rate) from any `.wav` in `assets_src/voices/<role>/` (falling back to cached dark-fantasy `.wav` references) and optimizes split `[510, 128]` acoustic-timbre + `[510, 128]` prosody/duration style vectors plus F0/prosody predictor scales:
   ```bash
   python3 tools/forge_audio/voice_forge.py --engine kokoro --tune-weights
   ```

2. **Zero-Shot `Chatterbox` Neural Voice Cloning Backend (`mlx-community/chatterbox-8bit` + `S3TokenizerV2` on Apple Metal GPU):**
   Directly clones the speaker identity & prosodic emotion from `assets_src/voices/<role>/*.wav` (or `--voice-ref <path.wav>`) across all 33 canonical Pangean lines, followed by dark-fantasy visor resonance, stone-hall reflections, and closed-loop `-15.0 dBFS` / `0`-clipping AAC-LC mastering:
   ```bash
   python3 tools/forge_audio/voice_forge.py --engine chatterbox --exaggeration 0.42 --cfg-weight 0.55
   # Or override with a single custom reference .wav:
   python3 tools/forge_audio/voice_forge.py --engine chatterbox --voice-ref assets_src/voices/raidriar/my_king.wav --only vo_08_raidriar_cycle
   ```
