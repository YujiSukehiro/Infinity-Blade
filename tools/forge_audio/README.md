# Infinity Blade — Pillar 4: Dedicated Studio Audio Forge (`tools/forge_audio/`)

100% offline, `$0.00` dedicated neural audio synthesis & closed-loop quality critic suite (**zero procedural sine/sawtooth oscillators, zero wave-shapers, and zero synthetic reverb**):

## v47 Next-Gen Method-Acted Voice & Studio Audio Architecture

| Module | Responsibility | Dedicated Neural Architectures |
| :--- | :--- | :--- |
| `forge_v47_method_acted_voices.py` | v47 Method-Acted Emotional Voice & Dual-Ref 16-RVQ Cloning Forge for Prologue, Bloodline Vow (`vo_01..vo_07`) & 10 Mid-Combat Titan Taunts (`vox_taunt_*`), writing `build/audits/v47_acted_voices_poc_report.json` | **`Qwen3-TTS-12Hz-0.6B-CustomVoice-bf16`** (28L Method-Acting LLM + SnakeBeta 16-RVQ) + **`Mimi-16RVQ`** Zero-Shot Cloning (`Blaidd`, `Death`, `Morgan Freeman`) |
| `forge_c42_human_combat_vocals.py` | Synthesizes non-verbal human combat & animation vocalizations (`vox_*.m4a`, `0` oscillators, `batch_size=1` unpadded `TangoFlux`, linear peak `<= 0.78`) | **`declare-lab/TangoFlux`** (`tangoflux_v44_grunt_conditioning.safetensors`) |
| `train_voice_and_grunt_weights.py` | SOTA 2025–2026 voice/omni-audio benchmark & PyTorch `AdamW` end-to-end waveform STFT + LoRA/conditioning weight optimizer | **`Qwen3-TTS-12Hz-0.6B-bf16`** + **`Chatterbox-8bit`** + **`declare-lab/TangoFlux`** |
| `voice_forge.py` | Campaign VO utilities, natural studio condenser EQ, `-15.0 dBFS` true-peak mastering & JS/JSON `durationSec` synchronization | **`Qwen3-TTS`** / **`Chatterbox-8bit`** / **`Sesame CSM-1B`** |
| `audio_critic.py` | `EnglishASRCritic`, Viterbi melodic F0 prosody & energy-arc analyzer, human reference timbre/F0 extractor, and mastering gates | `mlx_audio.stt` + `scipy` + Apple CoreAudio `afconvert` |

## CLI Usage

```bash
# Dry-run verify v47 method-acted voice specs & cached 0.6B BF16 model:
python3 tools/forge_audio/forge_v47_method_acted_voices.py --dry-run

# Forge all 17 v47 method-acted Prologue/Vow VO & Combat Taunts + sync durations:
python3 tools/forge_audio/forge_v47_method_acted_voices.py
```
