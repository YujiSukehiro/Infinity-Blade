"""
Infinity Blade — Pillar 4 Dedicated Audio Forge (`tools/forge_audio`)

100% offline dedicated neural speech, music, and foley synthesis + closed-loop
model weight-tuning A/B optimization (zero general multimodal LLMs):
  - `voice_forge.py`: `Kokoro-82M-bf16` split `[510, 128]` timbre/prosody style
    weight optimization + `Chatterbox` (`mlx-community/chatterbox-8bit` + `S3TokenizerV2`)
    zero-shot `.wav` voice cloning backend across all 33 canonical Pangean VO lines.
  - `music_sfx_forge.py`: `MusicgenForConditionalGeneration` (`facebook/musicgen-stereo-small`)
    + `AudioLDMPipeline` / `AudioLDM2Pipeline` / `StableAudioPipeline` (`cvssp/audioldm-s-full-v2`)
    neural synthesis with cross-attention / CLAP conditioning weight steering, hybrid
    transient/orchestral fusion, and closed-loop post-AAC True-Peak mastering.
  - `audio_critic.py`: Multi-modal acoustic descriptor extraction (F0 median/IQR, HNR,
    4-band formant tilt, 24-band log-mel timbre embedding, speaking rate) and mastering
    compliance critic.
  - `weight_tuner.py`: Reference-steered closed-loop A/B weight optimizer writing
    `build/audits/audio_forge_weight_tuning_report.json`.
"""

__all__ = [
    "audio_critic",
    "weight_tuner",
    "voice_forge",
    "music_sfx_forge",
]
