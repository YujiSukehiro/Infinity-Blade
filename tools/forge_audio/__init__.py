"""
Infinity Blade — Pillar 4 Dedicated Audio Forge (`tools/forge_audio`)

100% offline dedicated neural speech, method-acted emotional voice cloning,
music, and foley synthesis + closed-loop model weight-tuning A/B optimization:
  - `forge_v47_method_acted_voices.py`: v47 Next-Gen Method-Acted Emotional Voice
    & Dual-Reference 16-RVQ Voice-Cloning Forge (`Qwen3-TTS-12Hz-0.6B-CustomVoice-bf16`
    28L Method-Acting LLM + `Mimi-16RVQ` zero-shot actor vocal-cord cloning from
    `Blaidd`, `Death`, and `Morgan Freeman`, `0` oscillators, `0` synthetic reverb).
  - `voice_forge.py`: Campaign VO synthesis & broadcast true-peak mastering.
  - `forge_c42_human_combat_vocals.py`: 44.1 kHz stereo `declare-lab/TangoFlux`
    human combat grunts, breaths, stagger gasps, and monster roars.
  - `audio_critic.py`: Multi-modal acoustic descriptor extraction, Viterbi melodic
    prosody, ASR anti-stutter intelligibility critic, and mastering compliance gates.
  - `weight_tuner.py`: Reference-steered closed-loop A/B weight optimizer.
"""

__all__ = [
    "audio_critic",
    "weight_tuner",
    "voice_forge",
    "music_sfx_forge",
    "forge_v47_method_acted_voices",
]
