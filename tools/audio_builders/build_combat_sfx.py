#!/usr/bin/env python3
"""
Infinity Blade (2010, v1.0-v1.4) — Neural Foley + Physical-Transient Combat/Magic/UI SFX Builder
(`tools/audio_builders/build_combat_sfx.py`)

Routes through Pillar 4 Dedicated Music & SFX Forge (`tools/forge_audio/music_sfx_forge.py`):
  - Synthesizes bespoke neural diffusion foley waveforms across all 37 `IB1_SFX_MANIFEST` cues
    via `AudioLDMPipeline` / `AudioLDM2Pipeline` / `StableAudioPipeline` (`cvssp/audioldm-s-full-v2`)
    with CLAP `text_projection` conditioning weight steering (`beta=1.18`, `CFG=3.8`).
  - Onset-aligns & fuses organic neural foley body with sub-millisecond 44.1 kHz
    Euler-Bernoulli forged steel beam modes, sub-bass finisher shockwaves, and stone
    reflections across `public/assets/audio/sfx/*.m4a` with closed-loop post-AAC verification.
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path("/Users/connor/Coding/Personal/Games/Infinity Blade")
MUSIC_SFX_FORGE = ROOT / "tools" / "forge_audio" / "music_sfx_forge.py"


def main() -> int:
    argv = sys.argv[1:]
    if "--mode" not in argv:
        argv = ["--mode", "sfx", *argv]
    return subprocess.call([sys.executable, str(MUSIC_SFX_FORGE), *argv])


if __name__ == "__main__":
    raise SystemExit(main())
