#!/usr/bin/env python3
"""
Infinity Blade (2010, v1.0-v1.4) — Neural Pangean Voice Builder (`tools/audio_builders/build_pangean_voices.py`)

Routes through Pillar 4 Dedicated Voice Forge (`tools/forge_audio/voice_forge.py`):
  - `--engine kokoro` (default): 100% offline `Kokoro-82M-bf16` neural TTS with split `[510, 128]`
    acoustic-timbre + `[510, 128]` prosody style vectors and F0/N predictor scales tuned against
    cached dark-fantasy voice `.wav` references (`Blaidd`, `Death`, `Morgan_Freeman`, `Gandalf`).
  - `--engine chatterbox`: Zero-shot `.wav` voice cloning via `mlx-community/chatterbox-8bit` +
    `S3TokenizerV2` (`--voice-ref`, `--exaggeration`, `--cfg-weight`) reading user drop-in
    recordings from `assets_src/voices/<role>/*.wav`.
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path("/Users/connor/Coding/Personal/Games/Infinity Blade")
VOICE_FORGE = ROOT / "tools" / "forge_audio" / "voice_forge.py"


def main() -> int:
    return subprocess.call([sys.executable, str(VOICE_FORGE), *sys.argv[1:]])


if __name__ == "__main__":
    raise SystemExit(main())
