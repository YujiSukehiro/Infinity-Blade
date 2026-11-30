#!/usr/bin/env python3
"""
Infinity Blade (2010, v1.0-v1.4) — Canonical 11-Track Neural + Orchestral OST Stem Builder
(`tools/audio_builders/build_music_stems.py`)

Routes through Pillar 4 Dedicated Music & SFX Forge (`tools/forge_audio/music_sfx_forge.py`):
  - Synthesizes stereo neural orchestral motifs via `MusicgenForConditionalGeneration`
    (`facebook/musicgen-stereo-small` / `ACE-Step` adapter) with cross-attention
    `enc_to_dec_proj` conditioning contrast weight steering (`alpha=1.22`, `CFG=3.8`).
  - Tempo-locks & fuses with Josh Aker D-Phrygian / C-Harmonic-Minor solo cello,
    cathedral male choir, low brass, and taiko/anvil war percussion across
    `public/assets/audio/music/track_01..11.m4a` with seamless equal-power loop crossfades
    and closed-loop post-AAC True-Peak mastering (`0` clipping).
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
        argv = ["--mode", "music", *argv]
    return subprocess.call([sys.executable, str(MUSIC_SFX_FORGE), *argv])


if __name__ == "__main__":
    raise SystemExit(main())
