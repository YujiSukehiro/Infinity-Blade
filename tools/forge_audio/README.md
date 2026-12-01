# Infinity Blade — Pillar 4: Dedicated Studio Audio Forge (`tools/forge_audio/`)

100% offline, `$0.00` dedicated neural audio synthesis & closed-loop quality critic suite (**zero general multimodal LLMs, zero procedural `scipy.signal.sawtooth`/sine buzzers, and zero voice ring-modulation**):

## Cycle 37 Studio Architecture

| Module | Responsibility | Dedicated Neural Architectures |
| :--- | :--- | :--- |
| `run_metal_studio_audio.py` | Turnkey 1-command Apple Metal GPU runner synthesizing all `81/81` `.m4a` studio assets (`33` English VO + `11` full-length stereo OST + `37` foley SFX) + running `audit_audio_and_cutscenes.py` | **`Chatterbox-8bit`** + **`Parakeet-TDT-0.6B`** + **`MusicGen-Stereo-Medium`** + **`AudioLDM2-Large`** |
| `voice_forge.py` | Synthesizes all 33 campaign VO lines in **100% dramatic English** (`--lang en` default) with zero ring-mod, natural condenser EQ, subtle stone reflections (`wet <= 0.09`), and automatic `durationSec` sync | **`mlx-community/chatterbox-8bit`** (`S3TokenizerV2` zero-shot cloning from `Blaidd`, `Morgan Freeman`, `Death`, `Gandalf`, `Attenborough`, `John Butler`) + **`Kokoro-82M-bf16`** CPU fallback |
| `music_sfx_forge.py` | Synthesizes full-duration (`18–22.5s` native stereo, `0%` sawtooth) orchestral OST stems + best-of-3 `40`-step studio foley SFX cues (`0%` sine/sawtooth oscillators) | **`facebook/musicgen-stereo-medium`** (`neural_mix_weight = 1.0`) + **`cvssp/audioldm2-large`** (`AudioLDM2Pipeline` on `mps`) |
| `train_voice_and_grunt_weights.py` | Cycle 43 (`v44`) SOTA 2025–2026 voice/omni-audio benchmark & genuine PyTorch `AdamW` end-to-end waveform STFT + LoRA/conditioning weight optimizer across all 9 roles and 4 vocal kinds | **`Qwen3-TTS-12Hz-0.6B-bf16`** + **`Chatterbox-8bit`** + **`Kokoro-82M-bf16`** + **`declare-lab/TangoFlux`** |
| `forge_c42_human_combat_vocals.py` | Synthesizes all `44` human combat & animation vocalizations (`vox_*.m4a`, `0` oscillators, `batch_size=1` unpadded `TangoFlux` + ASR anti-speech gate, linear peak `<= 0.78`) | **`declare-lab/TangoFlux`** (`tangoflux_v44_grunt_conditioning.safetensors`) + **`Kokoro-82M-bf16`** |
| `audio_critic.py` | `EnglishASRCritic` (`parakeet-tdt-0.6b-v3` WER & anti-stutter), human reference timbre/F0 extractor, `score_human_combat_vocal`, and `score_pure_neural_sfx_candidate` | `mlx_audio.stt` + `scipy` + Apple CoreAudio `afconvert` |

## CLI Usage (Apple Metal GPU)

```bash
# Dry-run verify all cached models, 6 human .wav voice references & 33 English scripts:
python3 tools/forge_audio/run_metal_studio_audio.py --dry-run

# Full 81-file Studio Synthesis on M5 Pro Metal GPU (Chatterbox + MusicGen-Medium + AudioLDM2-Large):
python3 tools/forge_audio/run_metal_studio_audio.py
```
