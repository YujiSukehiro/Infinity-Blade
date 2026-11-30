# Infinity Blade — Pillar 4: Dedicated Audio Forge (`tools/forge_audio/`)

100% offline, `$0.00` dedicated neural audio synthesis & closed-loop model weight-tuning suite (**zero general multimodal LLMs**):

## Architecture

| Module | Responsibility | Dedicated Neural Architectures |
| :--- | :--- | :--- |
| `voice_forge.py` | Synthesizes all 33 canonical Pangean spoken lines (`public/assets/audio/vo/vo_01..33.m4a`) with dark-fantasy visor cavity resonance, Zero Mech vocoder, cathedral reflections, and `-15.0 dBFS` / `0`-clipping AAC-LC mastering | **`Kokoro-82M-bf16`** (548-tensor StyleTTS2 + ISTFTNet split `[510, 128]` timbre/prosody style weights) + **`Chatterbox-8bit`** (`S3TokenizerV2` zero-shot `.wav` voice cloning) |
| `music_sfx_forge.py` | Synthesizes all 11 stereo OST stems (`track_01..11.m4a`) + all 37 combat/magic/UI SFX cues (`public/assets/audio/sfx/*.m4a`) with hybrid transient/orchestral fusion & seamless loop crossfading | **`MusicGen-Stereo`** (`facebook/musicgen-stereo-small` / `stereo-medium` / `ACE-Step` adapter) + **`AudioLDM`** (`cvssp/audioldm-s-full-v2` / `AudioLDM2` / `StableAudio`) |
| `audio_critic.py` | Extracts objective dark-fantasy vocal descriptors (`F0` median/IQR, `HNR` clarity, 4-band formant tilt, 24-band log-mel timbre vector, speaking rate) and scores post-AAC decoded waveforms | Signal-processing & psychoacoustic critic (`scipy`, `soundfile`, Apple `afconvert`) |
| `weight_tuner.py` | Closed-loop A/B weight-space optimizer tuning Kokoro split `[510, 128]` style manifold + `F0`/`N` predictor scales, MusicGen `enc_to_dec_proj` contrast `alpha` + CFG, and AudioLDM CLAP `text_projection` `beta` + CFG | Writes `build/audits/audio_forge_weight_tuning_report.json` |

## CLI Usage

```bash
# 1. Run full closed-loop A/B weight tuning across Voice (33) + Music (11) + SFX (37) = 81 .m4a files:
python3 tools/forge_audio/weight_tuner.py

# 2. Synthesize Pangean VO with weight-tuned Kokoro-82M (100% offline CPU):
python3 tools/forge_audio/voice_forge.py --engine kokoro

# 3. Zero-shot clone custom .wav voices in assets_src/voices/<role>/ via Chatterbox on Apple Metal GPU:
python3 tools/forge_audio/voice_forge.py --engine chatterbox --exaggeration 0.42 --cfg-weight 0.55

# 4. Synthesize upgraded neural MusicGen stems & AudioLDM foley SFX:
python3 tools/forge_audio/music_sfx_forge.py --mode all
```
