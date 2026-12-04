# Ebbsworn — Custom Character Voice Reference Drop-In (`assets_src/voices/`)

Drop 1 or more clean mono/stereo `.wav` (or `.mp3` / `.flac` / `.m4a`, `6s–30s` recommended, zero background music) reference voice recordings into the per-character subdirectories below to steer **Voice Forge** (`tools/forge_audio/voice_forge.py`):

> **Before you generate anything:** the reference clips currently in these folders are recordings of other productions' performers and characters. They are placeholders from before the Ebbsworn conversion and must be replaced with recordings you have the right to use. See `docs/ASSET_REGEN_TODO.md`, sections 1 and 7.

## Supported Character Reference Folders

| Folder | Mapped `VOICE_PROFILES` Speaker ID(s) | Character (see `docs/ORIGINAL_GAME_BIBLE.md` sections 3 and 4) | Reference |
| :--- | :--- | :--- | :--- |
| `assets_src/voices/hero/` | `HERO_PILOT` | Odalie Renn, the Pilot (dry, exact working navigator, about forty; states numbers, never shouts a vow) | none bundled: supply your own licensed recording |
| `assets_src/voices/mate/` | `WREN_MATE` | the Mate of the *Patient Wren* (prologue, voice only; level, uneasy) | none bundled: supply your own licensed recording |
| `assets_src/voices/keeper/` | `KEEPER_VOICE` | the Keeper of the False Light (Sabeth Marl and her successors; unhurried, tired, immovable) | none bundled: supply your own licensed recording |
| `assets_src/voices/cantor/` | `CANTOR_VOICE` | Mistress Evenlode, the Cantor (warm, measured, sing-song precise) | none bundled: supply your own licensed recording |
| `assets_src/voices/briner/` | `BRINER_VOICE` | the Briner (thick, slow, salt-rough) | none bundled: supply your own licensed recording |
| `assets_src/voices/tallywife/` | `TALLYWIFE_VOICE` | Isaude Pell, the Tallywife (brisk auctioneer patter, bright and cold) | none bundled: supply your own licensed recording |
| `assets_src/voices/windlass/` | `WINDLASS_VOICE` | Hob Capstan, the Windlass (slow sub-bass murmur in time with the capstan) | none bundled: supply your own licensed recording |
| `assets_src/voices/bellman/` | `BELLMAN_VOICE` | Fathom Nine, the Bellman (struck-bronze monotone, bell counts) | none bundled: supply your own licensed recording |
| `assets_src/voices/foe/` | `WRECKER_BARK` | wreckers of the Stack (shouted Skerrant barks across wind and surf) | none bundled: supply your own licensed recording |

## One-Command Synthesis, SOTA 2026 Models & Neural Weight Optimization (`v44`)

1. **Cycle 43 (`v44`) End-to-End Neural Voice & Grunt Weight Optimizer (`tools/forge_audio/train_voice_and_grunt_weights.py`):**
   Curates all 9 canonical role actor references (`hero`, `mate`, `keeper`, `cantor`, `briner`, `tallywife`, `windlass`, `bellman`, `foe`) and runs genuine PyTorch `AdamW` backpropagation across:
   - **Stage A**: `Kokoro-82M-bf16` `[510, 1, 256]` style-prosody embeddings + rank-8 LoRA adapters via end-to-end `24 kHz` waveform STFT & `ProsodyPredictor` loss (`kokoro_tuned_speaker_weights.safetensors`, `kokoro_v44_lora_weights.safetensors`).
   - **Stage B**: `Qwen3-TTS-12Hz-0.6B-CustomVoice` (`[9, 1024]` speaker latents) + `Chatterbox-8bit` (`[9, 256]` speaker deltas & 3-phase exaggeration trajectories) (`nextgen_sota_conditioning_weights.safetensors`).
   - **Stage C**: `declare-lab/TangoFlux` (`Flan-T5-Large -> MMDiT -> AutoencoderOobleck` `44.1 kHz` stereo) continuous soft-prompt steering & rank-8 LoRA (`tangoflux_v44_grunt_conditioning.safetensors`).
   ```bash
   python3 tools/forge_audio/train_voice_and_grunt_weights.py
   ```

2. **Multi-Engine Campaign Voice Forge (`chatterbox`, `qwen3_tts`, `csm`, `kokoro`):**
   ```bash
   python3 tools/forge_audio/voice_forge.py --engine chatterbox --exaggeration 0.42 --cfg-weight 0.55
   python3 tools/forge_audio/voice_forge.py --engine qwen3_tts
   python3 tools/forge_audio/voice_forge.py --engine csm
   python3 tools/forge_audio/voice_forge.py --engine kokoro --tune-weights
   ```
