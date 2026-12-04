# Dead Reckoning — Custom Character Voice Reference Drop-In (`assets_src/voices/`)

Drop 1 or more clean mono/stereo `.wav` (or `.mp3` / `.flac` / `.m4a`, `6s–30s` recommended, zero background music) reference voice recordings into the per-character subdirectories below to steer **Voice Forge** (`tools/forge_audio/voice_forge.py`):

## Supported Character Reference Folders

| Folder | Mapped `VOICE_PROFILES` Speaker ID(s) | Canonical Character Role | Default Pre-Cached Fallback Reference |
| :--- | :--- | :--- | :--- |
| `assets_src/voices/siris/` | `HERO_PILOT` | Renn / The Sacrifice (gravel-baritone knight) | `Blaidd_Elden_Ring_xtts_fineTune/ref.wav` |
| `assets_src/voices/father/` | `WREN_MATE` | The First Sacrifice / Father (veteran ancestral knight) | `Morgan_freeman_xtts_model/7_epoches/ref.wav` + `Blaidd` |
| `assets_src/voices/raidriar/` | `KEEPER_VOICE` | the Keeper, the Keeper (cold, menacing Lamp Court sovereign) | `death_from_puss_and_boots_xtts/V2_Denoised_BEST/ref.wav` |
| `assets_src/voices/worker/` | `CANTOR_VOICE` | Worker of Secrets / the Cantor Blood-Kin (ancient scholar-knight) | `Gandalfvoz` (`gandalf.mp3`) + `Morgan_freeman` |
| `assets_src/voices/ealoseum/` | `BRINER_VOICE` | the Briner, Imprisoned Lamp Court King (abyssal bass) | `death_from_puss_and_boots_xtts` + `Blaidd` |
| `assets_src/voices/kuero/` | `TALLYWIFE_VOICE` | the Tallywife, Silent Blade of Garrow Stack (rasping shadow whisper) | `John-Butler-Author-ASMR-voice/ref (2).wav` |
| `assets_src/voices/gortoel/` | `WINDLASS_VOICE` | the Windlass, Feral Lamp Court Giant (sub-bass roar) | `death_from_puss_and_boots_xtts` |
| `assets_src/voices/zero_mech/` | `BELLMAN_VOICE` | Bellman Tactical Chassis (synthesized armored vocoder) | `Blaidd_Elden_Ring_xtts_fineTune/ref.wav` |
| `assets_src/voices/titan/` | `WRECKER_BARK` | Stack Wrecker Sentinel (visored dark-plate knight) | `Blaidd_Elden_Ring_xtts_fineTune/ref.wav` |

## One-Command Synthesis, SOTA 2026 Models & Neural Weight Optimization (`v44`)

1. **Cycle 43 (`v44`) End-to-End Neural Voice & Grunt Weight Optimizer (`tools/forge_audio/train_voice_and_grunt_weights.py`):**
   Curates all 9 canonical role actor references (`siris`, `father`, `raidriar`, `worker`, `ealoseum`, `kuero`, `gortoel`, `zero_mech`, `titan`) and runs genuine PyTorch `AdamW` backpropagation across:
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
