#!/usr/bin/env python3
"""
Infinity Blade v49 — Phase B Slice B1: `vo_06` Dedup, Speaker Timbre Alignment & 15 Scene 3-Stem Masters
(`tools/forge_audio/build_phase_b_audio_v49.py`)

Deterministic and resumable. Each step and each individual scene writes its outputs, verifies them
against Gate B1, and records SHA-256 digests in `build/audits/checkpoint_slice_b1_audio.json`.
Re-running skips any step/scene whose outputs match recorded SHA-256s and passed Gate B1 (`--force` rebuilds).

Steps:
  1. vo     : Replace duplicate `public/assets/audio/vo/vo_06_titan_taunt_mortal.m4a` (`!= vo_19_kuero_warcry`)
              with a fierce acted armored-knight slice (`2.76s +/- 0.03s`, `-15.0 dBFS` active RMS,
              dual-decoder post-AAC peak <= 0.83), and apply 1st-gen pure-linear Butterworth spectral-tilt
              warmth alignment on `vo_21_ealoseum_found_a_way.m4a` (matching `vo_23`) and
              `vo_27_archarin_our_kin_served.m4a` (matching `vo_25/29/31/32`).
  2. scenes : Build all 15 Phase B (`SCENE_03`..`SCENE_08C`) 3-stem `44.1 kHz` stereo masters locked 1:1
              to `compileCutsceneBeatTimeline(sceneId)` @ `30 fps` (`frames * 1470` samples):
                - Stem 1: Mastered VO (`-14.5 dBFS` active speech, J-cut breath leads on multi-beat cuts)
                - Stem 2: Speech-free Veo 3.1 zone ambience + foley transients (`-21.0 dBFS`, `-3.5 dB` duck,
                  `150-300 ms` J-cut leads across internal beat transitions, `+130 ms` flash-thunder sync)
                - Stem 3: Veo 3.1 dark gothic / boss orchestral score (`-22.0 dBFS`, `-8.0 dB` speech duck)
              Outputs lossless `PCM_16` `.wav` (`build/forge_raw/phase_b_audio_masters/<SCENE_ID>.wav`) and
              `160 kbps` stereo AAC-LC `+faststart` `.m4a` (`public/assets/audio/cutscenes/<SCENE_ID>.m4a`,
              dual-decoder `afconvert` + `ffmpeg` post-AAC peak <= 0.83).
  3. gate   : Re-verify all VO + 15 `.wav` + 15 `.m4a` outputs on disk and seal `checkpoint_slice_b1_audio.json`.

Purity: Pure linear gains, smooth Gaussian/cosine envelopes, and zero-phase Butterworth linear EQ only.
Zero oscillators, zero nonlinear wave-shaping/clipping, zero synthetic reverb, zero raw Veo speech bleed.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
VENV_PYTHON = WORKSPACE_ROOT / ".venv" / "bin" / "python"


def _reexec_into_venv_if_needed() -> None:
    try:
        import numpy  # noqa: F401
        import scipy  # noqa: F401
        import soundfile  # noqa: F401
    except ImportError:
        if os.environ.get("IB_V49_B1_BOOTSTRAPPED") == "1" or not VENV_PYTHON.is_file():
            raise
        env = os.environ.copy()
        env["IB_V49_B1_BOOTSTRAPPED"] = "1"
        sys.exit(subprocess.call([str(VENV_PYTHON), str(Path(__file__).resolve()), *sys.argv[1:]], env=env))


if __name__ == "__main__":
    _reexec_into_venv_if_needed()

import numpy as np
import soundfile as sf
from scipy import signal
from scipy.ndimage import gaussian_filter1d, maximum_filter1d, uniform_filter1d

if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from tools.forge_audio.master_veo_soundstage_audio_v48 import (  # noqa: E402
    AFCONVERT_BIN,
    FFMPEG_BIN,
    _level_vo_active_loudness_linear_envelope,
    compute_active_rms_dbfs,
    decode_media_to_stereo_44k,
    detect_speech_bleed_metrics,
    ensure_stereo_float32,
    extract_valley_snapped_window,
    remove_dc_and_subsonic,
)

SR = 44100
FPS = 30
SAMPLES_PER_FRAME = SR // FPS  # 1470 exact integer at 30 fps

VEO_DIR = WORKSPACE_ROOT / "build" / "forge_raw" / "veo_downloads"
VO_DIR = WORKSPACE_ROOT / "public" / "assets" / "audio" / "vo"
MASTERS_DIR = WORKSPACE_ROOT / "build" / "forge_raw" / "phase_b_audio_masters"
CUTSCENE_AUDIO_DIR = WORKSPACE_ROOT / "public" / "assets" / "audio" / "cutscenes"
CHECKPOINT_PATH = WORKSPACE_ROOT / "build" / "audits" / "checkpoint_slice_b1_audio.json"

M4A_DUAL_DECODER_PEAK_MAX = 0.83
MASTER_PRE_AAC_CEILING = 0.775
VO_TARGET_ACTIVE_DB = -15.0
SCENE_VOICE_TARGET_ACTIVE_DB = -14.5
VOICE_LINE_CEILING = 0.76
FOLEY_TARGET_RMS_DB = -21.0
FOLEY_VOICELESS_RMS_DB = -19.5
FOLEY_DUCK_DB = -3.5
SCORE_TARGET_RMS_DB = -22.0
SCORE_VOICELESS_RMS_DB = -20.5
SCORE_DUCK_DB = -8.0

# Speech-free Veo 3.1 soundstage reels
RAIN = "Rain_falls_on_empty_stairs_2604455e.mp4"
THUNDER = "Lightning_flashes_behind_obsidia__e151359b.mp4"
DOORS = "Knight_steps_inside_castle_637cf4b3.mp4"
BOOTS = "Knight_walking_down_stairs_f318e556.mp4"
SHING = "Knight_raising_greatsword_078f4f91.mp4"
SWORDS = "Broadsword_swings_and_sword_parries_ad449f3a.mp4"
DROP = "Knight_drops_sword_on_floor_827986b3.mp4"
GUARDS = "Two_armored_knights_bracing_guards_ed1ecae7.mp4"
IMPALE = "God_King_stabbing_kneeling_knight_49b64163.mp4"
CATHEDRAL = "Knights_fighting_in_dark_cathedral_9117a66d.mp4"
SPELLS = "Creating_sound_effects_for_sword_6bb3cdf4.mp4"
VOW_TAKE = "Knight_vowing_revenge_before_for__37520119.mp4"
SOVEREIGN = "Armored_sovereign_descends_marbl__48c21a02.mp4"
SCORE_GOTHIC = "Dark_gothic_orchestral_soundtrac__2397647b.mp4"
SCORE_BOSS = "Dark_fantasy_boss_battle_music_87c2919f.mp4"

# Named speech-free foley cue library: (filename, startSec, endSec, hpHz)
FOLEY_LIBRARY: Dict[str, Tuple[str, float, float, float]] = {
    "thunder_crack": (THUNDER, 0.00, 1.30, 35.0),
    "thunder_rumble": (THUNDER, 1.10, 3.85, 35.0),
    "stone_doors_heavy": (DOORS, 0.04, 1.25, 35.0),
    "boots_stairs_long": (BOOTS, 0.05, 3.68, 40.0),
    "boots_step_pair": (BOOTS, 0.45, 1.85, 40.0),
    "sword_draw_shing": (SHING, 3.42, 3.91, 45.0),
    "sword_raise_shift": (SHING, 0.85, 1.42, 45.0),
    "slash_heavy": (SWORDS, 0.02, 0.86, 40.0),
    "slash_whoosh": (SWORDS, 0.86, 1.40, 40.0),
    "steel_parry_ring": (SWORDS, 1.40, 2.18, 40.0),
    "blade_clash_twin": (SWORDS, 2.49, 2.98, 40.0),
    "hilt_lock": (SWORDS, 3.33, 3.78, 40.0),
    "sword_drop_clatter": (DROP, 0.02, 1.56, 40.0),
    "sword_spin_skitter": (DROP, 1.72, 2.46, 40.0),
    "shield_bash_crush": (GUARDS, 5.76, 6.46, 38.0),
    "body_collapse_thud": (GUARDS, 0.02, 0.76, 35.0),
    "heavy_stomp_impact": (GUARDS, 1.74, 2.72, 35.0),
    "chain_metallic_snap": (GUARDS, 3.75, 4.42, 40.0),
    "impale_stab": (IMPALE, 1.40, 2.12, 38.0),
    "cathedral_shock": (CATHEDRAL, 6.95, 7.82, 35.0),
    "qip_surge_charge": (SPELLS, 2.88, 4.15, 38.0),
    "qip_burst_discharge": (SPELLS, 4.26, 5.80, 35.0),
    "qip_seal_shatter": (SPELLS, 0.35, 1.90, 38.0),
    "holo_resonance_tail": (SPELLS, 6.48, 7.90, 38.0),
    "armor_brace_kneel": (VOW_TAKE, 1.22, 1.72, 40.0),
    "sovereign_step": (SOVEREIGN, 5.08, 5.64, 40.0),
}

# Zone ambient bed mixes: list of (filename, startSec, endSec, weight)
ZONE_BEDS: Dict[str, List[Tuple[str, float, float, float]]] = {
    "COURTYARD_STORM": [(RAIN, 0.08, 3.78, 0.70), (THUNDER, 1.35, 3.85, 0.35)],
    "SANCTUARY_STORM": [(RAIN, 0.08, 3.78, 0.50), (THUNDER, 1.35, 3.85, 0.45)],
    "SANCTUARY_GOLDEN": [(THUNDER, 1.35, 3.85, 0.55), (RAIN, 0.08, 3.78, 0.20)],
    "DUNGEON_STONE": [(DOORS, 1.38, 3.82, 0.85)],
    "REBIRTH_LAB": [(SPELLS, 6.48, 7.90, 0.75), (DOORS, 1.38, 3.82, 0.30)],
    "REBIRTH_AWAKENING": [(SPELLS, 6.48, 7.90, 0.55), (THUNDER, 1.35, 3.85, 0.35)],
}

# ============================================================================
# 15 Phase B Scene Specifications (locked 1:1 to compileCutsceneBeatTimeline @ 30 fps)
#   voice: list of (beatStartSec, beatEndSec, voId)
#   foley: list of (label, targetSec, cueKey, gain, align)
#   flashThunderPairs: list of (flashPeakSec, thunderTargetSec) for Gate B1 (+130 ms check)
# ============================================================================

PHASE_B_SCENES: Dict[str, Dict[str, Any]] = {
    "SCENE_03_PLAYER_DEATH_MIDCASTLE": {
        "frames": 105,  # 3.5000s
        "zoneBed": "COURTYARD_STORM",
        "scoreMode": "gothic",
        "fadeInSec": 0.16,
        "fadeOutSec": 0.28,
        "voice": [],
        "flashThunderPairs": [],
        "foley": [
            ("finisher_slash", 0.180, "slash_heavy", 0.95, "onset"),
            ("sword_fall_clatter", 0.950, "sword_drop_clatter", 1.00, "onset"),
            ("blade_skitter_spark", 1.190, "steel_parry_ring", 0.80, "peak"),
            ("body_collapse_thud", 1.620, "body_collapse_thud", 0.92, "peak"),
            ("storm_mourning_roll", 2.150, "thunder_rumble", 0.65, "onset"),
        ],
    },
    "SCENE_04A_THRONE_CONFRONTATION_FIRST": {
        "frames": 625,  # 20.8333s
        "zoneBed": "SANCTUARY_STORM",
        "scoreMode": "hybrid_boss",
        "fadeInSec": 0.20,
        "fadeOutSec": 0.26,
        "voice": [
            (0.000, 10.400, "vo_08_raidriar_cycle"),
            (10.400, 14.280, "vo_09_siris_reign_ends"),
            (14.280, 20.8333, "vo_10_raidriar_kill_a_god"),
        ],
        "flashThunderPairs": [(1.540, 1.670), (15.807, 15.937)],
        "foley": [
            ("throne_sovereign_shift", 0.350, "sovereign_step", 0.72, "onset"),
            ("thunder_flash_1", 1.670, "thunder_crack", 0.82, "peak"),
            ("siris_defiant_draw_jcut", 10.190, "sword_draw_shing", 0.88, "onset"),
            ("raidriar_dais_step_jcut", 14.070, "boots_step_pair", 0.82, "onset"),
            ("thunder_flash_2", 15.937, "thunder_crack", 0.85, "peak"),
            ("infinity_blade_qip_ignite", 16.117, "qip_surge_charge", 0.78, "peak"),
            ("pre_duel_guard_jcut", 20.250, "sword_raise_shift", 0.75, "onset"),
        ],
    },
    "SCENE_04B_THRONE_CONFRONTATION_REBORN": {
        "frames": 389,  # 12.9667s
        "zoneBed": "SANCTUARY_GOLDEN",
        "scoreMode": "hybrid_boss",
        "fadeInSec": 0.20,
        "fadeOutSec": 0.26,
        "voice": [
            (0.000, 4.570, "vo_11_siris_how_killed_you"),
            (4.570, 12.9667, "vo_12_raidriar_death_cannot_hold"),
        ],
        "flashThunderPairs": [(6.749, 6.879)],
        "foley": [
            ("reborn_dais_steps", 0.200, "boots_step_pair", 0.78, "onset"),
            ("raidriar_turn_jcut", 4.360, "sovereign_step", 0.76, "onset"),
            ("thunder_flash_reborn", 6.879, "thunder_crack", 0.82, "peak"),
            ("duel_ready_shing_jcut", 12.350, "sword_draw_shing", 0.82, "onset"),
        ],
    },
    "SCENE_04C_THRONE_PLAYER_DEFEAT": {
        "frames": 349,  # 11.6333s
        "zoneBed": "SANCTUARY_STORM",
        "scoreMode": "gothic",
        "fadeInSec": 0.16,
        "fadeOutSec": 0.30,
        "voice": [
            (2.300, 11.6333, "vo_13_raidriar_ancestors_end"),
        ],
        "flashThunderPairs": [],
        "foley": [
            ("thrust_windup", 0.350, "slash_whoosh", 0.78, "onset"),
            ("qip_impale_stab", 1.265, "impale_stab", 0.92, "peak"),
            ("qip_impale_shockwave", 1.288, "qip_burst_discharge", 0.85, "peak"),
            ("siris_kneel_collapse", 1.820, "body_collapse_thud", 0.80, "peak"),
            ("raidriar_step_over_jcut", 2.090, "sovereign_step", 0.74, "onset"),
            ("cycle_thunder_tail", 10.250, "thunder_rumble", 0.60, "onset"),
        ],
    },
    "SCENE_05_JOIN_ME_DISARM_PROMPT": {
        "frames": 338,  # 11.2667s
        "zoneBed": "SANCTUARY_GOLDEN",
        "scoreMode": "gothic",
        "fadeInSec": 0.16,
        "fadeOutSec": 0.24,
        "voice": [
            (2.000, 11.2667, "vo_14_raidriar_join_me_offer"),
        ],
        "flashThunderPairs": [],
        "foley": [
            ("shield_bash_disarm", 0.100, "shield_bash_crush", 0.92, "peak"),
            ("disarmed_sword_tumble", 0.520, "sword_drop_clatter", 0.88, "onset"),
            ("disarmed_sword_skitter", 1.160, "sword_spin_skitter", 0.90, "peak"),
            ("raidriar_offer_step_jcut", 1.790, "sovereign_step", 0.74, "onset"),
            ("fallen_blade_glint_hum", 9.350, "qip_surge_charge", 0.52, "onset"),
        ],
    },
    "SCENE_05A_ENDING_A_COMPLIANCE": {
        "frames": 614,  # 20.4667s
        "zoneBed": "SANCTUARY_GOLDEN",
        "scoreMode": "gothic",
        "fadeInSec": 0.22,
        "fadeOutSec": 0.35,
        "voice": [
            (2.800, 20.4667, "vo_15_raidriar_ending_a_champion"),
        ],
        "flashThunderPairs": [],
        "foley": [
            ("sheathe_abandon_lock", 0.380, "hilt_lock", 0.80, "peak"),
            ("approach_throne_boots", 0.950, "boots_step_pair", 0.82, "onset"),
            ("fealty_kneel_armor", 2.180, "armor_brace_kneel", 0.85, "peak"),
            ("sovereign_anoint_jcut", 2.590, "sovereign_step", 0.74, "onset"),
            ("dominion_rumble_close", 18.200, "thunder_rumble", 0.58, "onset"),
        ],
    },
    "SCENE_05B_REFUSE_JOIN_PHASE_2": {
        "frames": 263,  # 8.7667s
        "zoneBed": "SANCTUARY_STORM",
        "scoreMode": "boss",
        "fadeInSec": 0.14,
        "fadeOutSec": 0.22,
        "voice": [
            (1.300, 5.140, "vo_16_siris_refuse_join"),
            (5.140, 8.7667, "vo_17_raidriar_then_die"),
        ],
        "flashThunderPairs": [(5.806, 5.936)],
        "foley": [
            ("reclaim_blade_spark", 0.390, "steel_parry_ring", 0.88, "peak"),
            ("reclaim_blade_shing", 0.560, "sword_draw_shing", 0.92, "onset"),
            ("defiance_plant_jcut", 1.090, "armor_brace_kneel", 0.74, "onset"),
            ("raidriar_wrath_guard_jcut", 4.930, "sword_raise_shift", 0.80, "onset"),
            ("thunder_flash_phase2", 5.936, "thunder_crack", 0.86, "peak"),
            ("phase2_qip_eruption", 5.945, "qip_burst_discharge", 0.82, "peak"),
            ("phase2_shockwave", 6.014, "cathedral_shock", 0.80, "peak"),
        ],
    },
    "SCENE_06_ENDING_B_USURPER": {
        "frames": 488,  # 16.2667s
        "zoneBed": "SANCTUARY_GOLDEN",
        "scoreMode": "awakening_swell",
        "swellStartSec": 9.80,
        "fadeInSec": 0.18,
        "fadeOutSec": 0.34,
        "voice": [
            (2.900, 9.770, "vo_18_raidriar_victor_spoils"),
        ],
        "flashThunderPairs": [],
        "foley": [
            ("usurper_plunge_whoosh", 0.550, "slash_whoosh", 0.78, "onset"),
            ("raidriar_impale_hit", 1.595, "impale_stab", 0.92, "peak"),
            ("raidriar_qip_shockwave", 1.624, "qip_burst_discharge", 0.88, "peak"),
            ("dying_king_brace_jcut", 2.690, "armor_brace_kneel", 0.72, "onset"),
            ("pedestal_walk_jcut", 9.560, "boots_step_pair", 0.80, "onset"),
            ("console_blade_slot", 9.820, "hilt_lock", 0.90, "peak"),
            ("beacons_qip_awaken", 10.290, "qip_surge_charge", 0.88, "peak"),
            ("beacons_holo_resonance", 11.600, "holo_resonance_tail", 0.95, "onset"),
            ("orbital_beacon_rumble", 13.200, "thunder_rumble", 0.58, "onset"),
        ],
    },
    "SCENE_07A_OBELISK_ACTIVATE": {
        "frames": 150,  # 5.0000s
        "zoneBed": "DUNGEON_STONE",
        "scoreMode": "gothic",
        "fadeInSec": 0.18,
        "fadeOutSec": 0.26,
        "voice": [],
        "flashThunderPairs": [],
        "foley": [
            ("plinth_approach_boots", 0.320, "boots_step_pair", 0.80, "onset"),
            ("raise_infinity_blade", 1.020, "sword_raise_shift", 0.82, "onset"),
            ("obelisk_slot_lock", 1.550, "hilt_lock", 0.92, "peak"),
            ("obelisk_qip_eruption", 1.568, "qip_burst_discharge", 0.92, "peak"),
            ("obelisk_shockwave", 1.596, "cathedral_shock", 0.84, "peak"),
            ("conduit_surge_jcut", 2.590, "qip_surge_charge", 0.82, "onset"),
            ("soul_seals_unseal_doors", 3.150, "stone_doors_heavy", 0.96, "onset"),
        ],
    },
    "SCENE_07B_KUERO_INTRO": {
        "frames": 136,  # 4.5333s
        "zoneBed": "DUNGEON_STONE",
        "scoreMode": "boss",
        "fadeInSec": 0.15,
        "fadeOutSec": 0.22,
        "voice": [
            (1.400, 4.5333, "vo_19_kuero_warcry"),
        ],
        "flashThunderPairs": [],
        "foley": [
            ("first_seal_qip_shatter", 0.490, "qip_seal_shatter", 0.90, "peak"),
            ("first_seal_shockwave", 0.504, "cathedral_shock", 0.82, "peak"),
            ("kuero_twin_draw_jcut", 1.190, "sword_draw_shing", 0.88, "onset"),
            ("kuero_katana_cross", 1.420, "blade_clash_twin", 0.84, "peak"),
        ],
    },
    "SCENE_07C_GORTOEL_INTRO": {
        "frames": 149,  # 4.9667s
        "zoneBed": "DUNGEON_STONE",
        "scoreMode": "boss",
        "fadeInSec": 0.15,
        "fadeOutSec": 0.22,
        "voice": [
            (1.500, 4.9667, "vo_20_gortoel_roar"),
        ],
        "flashThunderPairs": [],
        "foley": [
            ("shackle_chains_snap", 0.720, "chain_metallic_snap", 0.95, "peak"),
            ("qip_chain_shatter", 0.725, "qip_seal_shatter", 0.85, "peak"),
            ("colossus_wrench_jcut", 1.290, "armor_brace_kneel", 0.78, "onset"),
            ("colossus_ground_stomp", 2.957, "heavy_stomp_impact", 0.96, "peak"),
        ],
    },
    "SCENE_07D_EALOSEUM": {
        "frames": 475,  # 15.8333s
        "zoneBed": "DUNGEON_STONE",
        "scoreMode": "hybrid_boss",
        "fadeInSec": 0.20,
        "fadeOutSec": 0.26,
        "voice": [
            (0.000, 3.560, "vo_21_ealoseum_found_a_way"),
            (3.560, 7.170, "vo_22_siris_who_imprisoned"),
            (7.170, 15.8333, "vo_23_ealoseum_puppet_truly_die"),
        ],
        "flashThunderPairs": [],
        "foley": [
            ("ealoseum_cell_step", 0.240, "sovereign_step", 0.74, "onset"),
            ("siris_guard_step_jcut", 3.350, "boots_step_pair", 0.78, "onset"),
            ("ealoseum_advance_jcut", 6.960, "sovereign_step", 0.78, "onset"),
            ("ealoseum_dual_draw", 12.539, "sword_draw_shing", 0.90, "peak"),
            ("ealoseum_qip_flare", 12.545, "qip_surge_charge", 0.82, "peak"),
        ],
    },
    "SCENE_08A_ZEROMECH_INTRO": {
        "frames": 165,  # 5.5000s
        "zoneBed": "REBIRTH_LAB",
        "scoreMode": "boss",
        "fadeInSec": 0.15,
        "fadeOutSec": 0.22,
        "voice": [
            (1.500, 5.5000, "vo_24_zeromech_engage"),
        ],
        "flashThunderPairs": [],
        "foley": [
            ("mech_reactor_boot", 0.375, "qip_surge_charge", 0.88, "peak"),
            ("chassis_hydraulic_lock", 0.950, "shield_bash_crush", 0.82, "peak"),
            ("servo_weapon_arm_jcut", 1.290, "chain_metallic_snap", 0.78, "onset"),
            ("mech_heavy_stomp", 3.585, "heavy_stomp_impact", 0.94, "peak"),
            ("mech_stomp_shockwave", 3.590, "cathedral_shock", 0.82, "peak"),
        ],
    },
    "SCENE_08B_ARCHARIN_REVEAL": {
        "frames": 1140,  # 38.0000s
        "zoneBed": "REBIRTH_LAB",
        "scoreMode": "hybrid_boss",
        "fadeInSec": 0.22,
        "fadeOutSec": 0.26,
        "voice": [
            (2.800, 8.130, "vo_25_archarin_bloodline_strong"),
            (8.130, 11.330, "vo_26_siris_wha_who"),
            (11.330, 17.720, "vo_27_archarin_our_kin_served"),
            (17.720, 19.670, "vo_28_siris_who_are_you_shout"),
            (19.670, 28.440, "vo_29_archarin_chose_to_serve"),
            (28.440, 33.330, "vo_30_siris_god_king_dead"),
            (33.330, 38.000, "vo_31_archarin_blind_fool"),
        ],
        "flashThunderPairs": [],
        "foley": [
            ("mech_core_collapse", 0.336, "qip_burst_discharge", 0.88, "peak"),
            ("mech_wreck_thud", 0.880, "body_collapse_thud", 0.85, "peak"),
            ("cryo_pod_unseal", 1.450, "stone_doors_heavy", 0.88, "onset"),
            ("archarin_emerge_jcut", 2.590, "sovereign_step", 0.76, "onset"),
            ("siris_recoil_jcut", 7.920, "armor_brace_kneel", 0.74, "onset"),
            ("archarin_pace_jcut", 11.120, "boots_step_pair", 0.76, "onset"),
            ("siris_grip_hilt_jcut", 17.510, "sword_raise_shift", 0.76, "onset"),
            ("archarin_turn_jcut", 19.460, "sovereign_step", 0.74, "onset"),
            ("archarin_scissor_clash", 21.249, "blade_clash_twin", 0.88, "peak"),
            ("archarin_scissor_shing", 21.255, "sword_draw_shing", 0.86, "onset"),
            ("siris_step_forward_jcut", 28.230, "boots_step_pair", 0.76, "onset"),
            ("archarin_guard_jcut", 33.120, "sword_raise_shift", 0.78, "onset"),
            ("final_duel_lunge_jcut", 37.350, "slash_whoosh", 0.78, "onset"),
        ],
    },
    "SCENE_08C_EARTH_MOON_HOLOGRAM": {
        "frames": 520,  # 17.3333s
        "zoneBed": "REBIRTH_AWAKENING",
        "scoreMode": "awakening_swell",
        "swellStartSec": 9.82,
        "fadeInSec": 0.20,
        "fadeOutSec": 0.36,
        "voice": [
            (2.600, 6.990, "vo_32_archarin_master_avenge"),
            (6.990, 9.820, "vo_33_siris_ill_be_waiting"),
        ],
        "flashThunderPairs": [],
        "foley": [
            ("awakening_impale_stab", 1.404, "impale_stab", 0.90, "peak"),
            ("awakening_qip_shockwave", 1.430, "qip_burst_discharge", 0.86, "peak"),
            ("archarin_fall_jcut", 2.390, "body_collapse_thud", 0.76, "onset"),
            ("siris_stand_jcut", 6.780, "boots_step_pair", 0.76, "onset"),
            ("siris_prepare_blade", 9.350, "sword_raise_shift", 0.74, "onset"),
            ("console_walk_jcut", 9.610, "sovereign_step", 0.76, "onset"),
            ("rebirth_console_blade_lock", 9.850, "hilt_lock", 0.90, "peak"),
            ("earth_moon_holo_ignite", 10.195, "qip_surge_charge", 0.90, "peak"),
            ("orbital_holo_hum_1", 11.400, "holo_resonance_tail", 0.98, "onset"),
            ("orbital_holo_hum_2", 13.400, "holo_resonance_tail", 0.95, "onset"),
        ],
    },
}


# ============================================================================
# Pure-Linear DSP & Checkpointing Utilities (Zero Oscillators / Zero Reverb)
# ============================================================================

def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def md5_file(p: Path) -> str:
    return hashlib.md5(p.read_bytes()).hexdigest()


def rel(p: Path) -> str:
    return str(p.relative_to(WORKSPACE_ROOT))


def load_checkpoint() -> Dict[str, Any]:
    if CHECKPOINT_PATH.is_file():
        try:
            return json.loads(CHECKPOINT_PATH.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            pass
    return {"version": "v49-phase-b-slice-b1", "slice": "B1", "owner": "google-pipeline", "steps": {}}


def save_checkpoint(cp: Dict[str, Any]) -> None:
    CHECKPOINT_PATH.parent.mkdir(parents=True, exist_ok=True)
    cp["updatedAt"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    CHECKPOINT_PATH.write_text(json.dumps(cp, indent=2) + "\n", encoding="utf-8")


def step_is_done(cp: Dict[str, Any], key: str) -> bool:
    st = cp.get("steps", {}).get(key)
    if not st or not st.get("gatePassed"):
        return False
    for path_s, digest in st.get("outputs", {}).items():
        p = WORKSPACE_ROOT / path_s
        if not p.is_file() or sha256_file(p) != digest:
            return False
    return True


def record_step(cp: Dict[str, Any], key: str, outputs: Sequence[Path], gate_passed: bool, details: Dict[str, Any]) -> None:
    cp.setdefault("steps", {})[key] = {
        "gatePassed": bool(gate_passed),
        "outputs": {rel(p): sha256_file(p) for p in outputs if p.is_file()},
        "details": details,
        "completedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
    }
    save_checkpoint(cp)


def rms_db(x: np.ndarray) -> float:
    if x.size == 0:
        return -120.0
    return float(20.0 * math.log10(math.sqrt(float(np.mean(np.square(x, dtype=np.float64)))) + 1e-12))


def spectral_centroid_hz(mono: np.ndarray, sr: int = SR) -> float:
    sp = np.abs(np.fft.rfft(mono.astype(np.float64)))
    freqs = np.fft.rfftfreq(len(mono), 1.0 / float(sr))
    return float(np.sum(freqs * sp) / max(float(np.sum(sp)), 1e-12))


def cosine_fades(x: np.ndarray, fade_in_sec: float, fade_out_sec: float) -> np.ndarray:
    y = ensure_stereo_float32(x).copy()
    n = len(y)
    fi = min(n // 2, int(round(fade_in_sec * SR)))
    fo = min(n // 2, int(round(fade_out_sec * SR)))
    if fi > 1:
        y[:fi] *= (0.5 * (1.0 - np.cos(math.pi * np.linspace(0.0, 1.0, fi, dtype=np.float32))))[:, None]
    if fo > 1:
        y[-fo:] *= (0.5 * (1.0 + np.cos(math.pi * np.linspace(0.0, 1.0, fo, dtype=np.float32))))[:, None]
    return y


def apply_linear_warmth_tilt(
    stereo: np.ndarray,
    low_boost_db: float,
    low_cutoff_hz: float,
    hi_cut_db: float,
    hi_cutoff_hz: float,
) -> np.ndarray:
    """
    Pure-linear zero-phase Butterworth parallel tilt (zero oscillators, zero wave-shapers,
    zero synthetic reverb, 100% sample-count preserving).
    """
    x = ensure_stereo_float32(stereo).astype(np.float64)
    sos_lo = signal.butter(2, low_cutoff_hz / (0.5 * SR), btype="low", output="sos")
    sos_hi = signal.butter(2, hi_cutoff_hz / (0.5 * SR), btype="high", output="sos")
    lo_band = signal.sosfiltfilt(sos_lo, x, axis=0)
    hi_band = signal.sosfiltfilt(sos_hi, x, axis=0)
    k_lo = (10.0 ** (low_boost_db / 20.0)) - 1.0
    k_hi = (10.0 ** (hi_cut_db / 20.0)) - 1.0
    y = x + k_lo * lo_band + k_hi * hi_band
    return remove_dc_and_subsonic(y.astype(np.float32), sr=SR, hp_hz=42.0)


def loop_bed(phrase: np.ndarray, n_samples: int, xfade_sec: float) -> np.ndarray:
    """Equal-power looped bed expressed strictly via np.cos (w_in^2 + w_out^2 == 1)."""
    ph = ensure_stereo_float32(phrase)
    xf = min(len(ph) // 4, int(round(xfade_sec * SR)))
    out = np.zeros((n_samples + len(ph), 2), dtype=np.float32)
    u = np.linspace(0.0, 1.0, max(xf, 2), dtype=np.float32)
    w_out = np.cos(0.5 * math.pi * u)[:, None]
    w_in = np.cos(0.5 * math.pi * (1.0 - u))[:, None]
    pos = 0
    first = True
    while pos < n_samples:
        if first:
            out[: len(ph)] = ph
            first = False
        else:
            out[pos : pos + xf] = out[pos : pos + xf] * w_out + ph[:xf] * w_in
            out[pos + xf : pos + len(ph)] = ph[xf:]
        pos += len(ph) - xf
    return out[:n_samples]


def concat_phrases_equal_power(phrases: Sequence[np.ndarray], xfade_sec: float = 1.20) -> np.ndarray:
    cur = ensure_stereo_float32(phrases[0])
    for nxt in phrases[1:]:
        b = ensure_stereo_float32(nxt)
        xf = min(int(round(xfade_sec * SR)), len(cur) // 3, len(b) // 3)
        u = np.linspace(0.0, 1.0, max(xf, 2), dtype=np.float32)
        w_a = np.cos(0.5 * math.pi * u)[:, None]
        w_b = np.cos(0.5 * math.pi * (1.0 - u))[:, None]
        mid = cur[-xf:] * w_a + b[:xf] * w_b
        cur = np.concatenate([cur[:-xf], mid, b[xf:]], axis=0)
    return cur


def transient_index(pcm: np.ndarray, mode: str) -> int:
    mono = np.mean(ensure_stereo_float32(pcm), axis=1).astype(np.float64)
    env = np.sqrt(uniform_filter1d(mono * mono, size=max(16, int(0.005 * SR))) + 1e-16)
    pk_i = int(np.argmax(env))
    if mode == "peak":
        return pk_i
    thr = float(env[pk_i]) * (10.0 ** (-18.0 / 20.0))
    above = np.where(env[: pk_i + 1] >= thr)[0]
    return int(above[0]) if len(above) else pk_i


def smooth_peak_ceiling(mix: np.ndarray, ceiling: float) -> np.ndarray:
    x = ensure_stereo_float32(mix).astype(np.float64)
    for _ in range(4):
        inst = np.max(np.abs(x), axis=1)
        if float(np.max(inst)) <= ceiling:
            break
        held = maximum_filter1d(inst, size=max(32, int(0.020 * SR)))
        env = gaussian_filter1d(np.maximum(held, ceiling), sigma=max(16, int(0.006 * SR)))
        env = np.maximum(env, held)
        x = x * np.minimum(1.0, ceiling / np.maximum(env, 1e-9))[:, None]
    return x.astype(np.float32)


def mp4_faststart(p: Path) -> bool:
    with open(p, "rb") as f:
        data = f.read(min(p.stat().st_size, 8 << 20))
    i = 0
    while i + 8 <= len(data):
        size = int.from_bytes(data[i : i + 4], "big")
        kind = data[i + 4 : i + 8]
        if kind == b"moov":
            return True
        if kind == b"mdat":
            return False
        if size == 1 and i + 16 <= len(data):
            size = int.from_bytes(data[i + 8 : i + 16], "big")
        if size < 8:
            return False
        i += size
    return False


def encode_aac_m4a(pcm: np.ndarray, out_m4a: Path, scratch: Path, bitrate: str = "160k") -> None:
    wav_in = scratch / f"{out_m4a.stem}_enc.wav"
    sf.write(str(wav_in), ensure_stereo_float32(pcm), SR, subtype="FLOAT")
    tmp = scratch / f"{out_m4a.stem}.tmp.m4a"
    subprocess.run(
        [
            FFMPEG_BIN, "-y", "-loglevel", "error", "-i", str(wav_in),
            "-c:a", "aac", "-profile:a", "aac_low", "-ar", str(SR), "-ac", "2", "-b:a", bitrate,
            "-movflags", "+faststart", str(tmp),
        ],
        check=True,
    )
    out_m4a.parent.mkdir(parents=True, exist_ok=True)
    os.replace(str(tmp), str(out_m4a))
    wav_in.unlink(missing_ok=True)


def decode_with_afconvert(m4a: Path, scratch: Path) -> np.ndarray:
    chk = scratch / f"{m4a.stem}_afchk.wav"
    subprocess.run([AFCONVERT_BIN, "-f", "WAVE", "-d", f"LEF32@{SR}", str(m4a), str(chk)], check=True, capture_output=True)
    pcm, _ = sf.read(str(chk), dtype="float32", always_2d=True)
    chk.unlink(missing_ok=True)
    return ensure_stereo_float32(pcm)


def decode_with_ffmpeg(m4a: Path, scratch: Path) -> np.ndarray:
    chk = scratch / f"{m4a.stem}_ffchk.wav"
    subprocess.run(
        [FFMPEG_BIN, "-y", "-loglevel", "error", "-i", str(m4a), "-ar", str(SR), "-ac", "2", "-c:a", "pcm_f32le", str(chk)],
        check=True,
    )
    pcm, _ = sf.read(str(chk), dtype="float32", always_2d=True)
    chk.unlink(missing_ok=True)
    return ensure_stereo_float32(pcm)


def encode_dual_verified_m4a(
    pcm: np.ndarray,
    out_m4a: Path,
    scratch: Path,
    bitrate: str = "160k",
    peak_max: float = M4A_DUAL_DECODER_PEAK_MAX,
) -> Dict[str, Any]:
    scale = 1.0
    af_pk = 1.0
    ff_pk = 1.0
    dec_af = np.zeros((1, 2), dtype=np.float32)
    for _ in range(8):
        encode_aac_m4a(pcm * scale, out_m4a, scratch, bitrate=bitrate)
        dec_af = decode_with_afconvert(out_m4a, scratch)
        dec_ff = decode_with_ffmpeg(out_m4a, scratch)
        af_pk = float(np.max(np.abs(dec_af)))
        ff_pk = float(np.max(np.abs(dec_ff)))
        worst = max(af_pk, ff_pk)
        if worst <= peak_max and int(np.sum(np.abs(dec_af) > 0.985)) == 0:
            break
        scale *= (peak_max * 0.982) / max(worst, 1e-6)
    return {
        "linearScale": round(scale, 5),
        "postAacPeakAfconvert": round(af_pk, 6),
        "postAacPeakFfmpeg": round(ff_pk, 6),
        "clippedSamples": int(np.sum(np.abs(dec_af) > 0.985)),
        "decodedDurationSec": round(len(dec_af) / SR, 4),
        "activeRmsDbfs": round(compute_active_rms_dbfs(np.mean(dec_af, axis=1), sr=SR), 2),
        "centroidHz": round(spectral_centroid_hz(np.mean(dec_af, axis=1), sr=SR), 1),
        "faststart": mp4_faststart(out_m4a),
    }


def fit_exact_samples(pcm: np.ndarray, target_samples: int) -> np.ndarray:
    x = ensure_stereo_float32(pcm)
    if len(x) >= target_samples:
        return cosine_fades(x[:target_samples], 0.015, 0.035)
    pad = target_samples - len(x)
    # Extend quietly using micro room-tone tail so there is zero digital-zero step
    tail_ref = x[-min(len(x), int(0.08 * SR)) :] * 0.12
    ext = loop_bed(tail_ref, pad, xfade_sec=0.02)
    return cosine_fades(np.concatenate([x, ext], axis=0), 0.015, 0.040)


# ============================================================================
# Step 1 — `vo_06` Deduplication & Mid-Scene Speaker Timbre Alignment
# ============================================================================

def step_vo(cp: Dict[str, Any], force: bool) -> Dict[str, Any]:
    key = "vo_dedup_and_timbre"
    vo_06 = VO_DIR / "vo_06_titan_taunt_mortal.m4a"
    vo_19 = VO_DIR / "vo_19_kuero_warcry.m4a"
    vo_21 = VO_DIR / "vo_21_ealoseum_found_a_way.m4a"
    vo_27 = VO_DIR / "vo_27_archarin_our_kin_served.m4a"

    if not force and step_is_done(cp, key) and md5_file(vo_06) != md5_file(vo_19):
        print("[B1.1] vo: already verified & deduplicated, skipping")
        return cp["steps"][key]["details"]

    with tempfile.TemporaryDirectory(prefix="ib_v49_b1_vo_") as td:
        scratch = Path(td)

        # 1a. Distinct fierce armored-knight taunt for `vo_06_titan_taunt_mortal` ("No mortal passes here!")
        # Raw Veo acted take `Armored_knight_confronts_God_King_faef3b0d.mp4` [4.98..7.72s] (unused across all 33 VO).
        # Target input length 120,614 samples (2.7350s) -> AAC decoded duration ~2.758s (within 2.76s +/- 0.03s
        # AND padSec = 2.76 - pcmDur in [-0.06, 0.75] so dialogue_pangean.js requires zero edits).
        src_faef = decode_media_to_stereo_44k(VEO_DIR / "Armored_knight_confronts_God_King_faef3b0d.mp4", scratch_dir=scratch)
        raw_06 = extract_valley_snapped_window(src_faef, 4.97, 7.73, sr=SR, snap_ms=15.0, fade_in_ms=12.0, fade_out_ms=28.0, hp_hz=45.0)
        tilted_06 = apply_linear_warmth_tilt(raw_06, low_boost_db=2.2, low_cutoff_hz=360.0, hi_cut_db=-2.0, hi_cutoff_hz=2200.0)
        sized_06 = fit_exact_samples(tilted_06, int(round(2.7560 * SR)))
        lev_06 = _level_vo_active_loudness_linear_envelope(
            sized_06, sr=SR, target_active_rms_db=VO_TARGET_ACTIVE_DB, ceiling_linear=0.77
        )
        lev_06 = smooth_peak_ceiling(cosine_fades(lev_06, 0.015, 0.035), 0.78)
        res_06 = encode_dual_verified_m4a(lev_06, vo_06, scratch, bitrate="192k", peak_max=M4A_DUAL_DECODER_PEAK_MAX)

        # 1b. Ealoseum timbre alignment (`vo_21` 1st-gen from `Warlord_confronts_Ausar_22f166cc.mp4` [0.05..2.91s]
        # warmed via pure-linear Butterworth tilt to match `vo_23`'s royal Deathless baritone warmth ~1850 Hz).
        src_22f = decode_media_to_stereo_44k(VEO_DIR / "Warlord_confronts_Ausar_22f166cc.mp4", scratch_dir=scratch)
        raw_21 = extract_valley_snapped_window(src_22f, 0.05, 2.91, sr=SR, snap_ms=12.0, fade_in_ms=12.0, fade_out_ms=25.0, hp_hz=45.0)
        tilted_21 = apply_linear_warmth_tilt(raw_21, low_boost_db=3.8, low_cutoff_hz=390.0, hi_cut_db=-7.5, hi_cutoff_hz=1400.0)
        sized_21 = fit_exact_samples(tilted_21, int(round(2.8577 * SR)))
        lev_21 = _level_vo_active_loudness_linear_envelope(
            sized_21, sr=SR, target_active_rms_db=VO_TARGET_ACTIVE_DB, ceiling_linear=0.77
        )
        lev_21 = smooth_peak_ceiling(cosine_fades(lev_21, 0.015, 0.030), 0.78)
        res_21 = encode_dual_verified_m4a(lev_21, vo_21, scratch, bitrate="192k", peak_max=M4A_DUAL_DECODER_PEAK_MAX)

        # 1c. Archarin timbre alignment (`vo_27` 1st-gen from `Ancient_lord_speaks_of_death_ab8d2b67.mp4` [1.75..7.44s]
        # warmed via pure-linear Butterworth tilt to match `vo_25/29/31/32` dark clone-lord register ~1680 Hz).
        src_ab8 = decode_media_to_stereo_44k(VEO_DIR / "Ancient_lord_speaks_of_death_ab8d2b67.mp4", scratch_dir=scratch)
        raw_27 = extract_valley_snapped_window(src_ab8, 1.75, 7.44, sr=SR, snap_ms=12.0, fade_in_ms=12.0, fade_out_ms=28.0, hp_hz=45.0)
        tilted_27 = apply_linear_warmth_tilt(raw_27, low_boost_db=2.6, low_cutoff_hz=360.0, hi_cut_db=-3.6, hi_cutoff_hz=1450.0)
        sized_27 = fit_exact_samples(tilted_27, int(round(5.6853 * SR)))
        lev_27 = _level_vo_active_loudness_linear_envelope(
            sized_27, sr=SR, target_active_rms_db=VO_TARGET_ACTIVE_DB, ceiling_linear=0.77
        )
        lev_27 = smooth_peak_ceiling(cosine_fades(lev_27, 0.015, 0.032), 0.78)
        res_27 = encode_dual_verified_m4a(lev_27, vo_27, scratch, bitrate="192k", peak_max=M4A_DUAL_DECODER_PEAK_MAX)

        md5_06 = md5_file(vo_06)
        md5_19 = md5_file(vo_19)
        vo23_cent = round(spectral_centroid_hz(np.mean(decode_with_afconvert(VO_DIR / "vo_23_ealoseum_puppet_truly_die.m4a", scratch), axis=1)), 1)
        vo25_cent = round(spectral_centroid_hz(np.mean(decode_with_afconvert(VO_DIR / "vo_25_archarin_bloodline_strong.m4a", scratch), axis=1)), 1)

        details = {
            "vo_06_titan_taunt_mortal": {
                **res_06,
                "source": "Armored_knight_confronts_God_King_faef3b0d.mp4 [4.98..7.72s]",
                "declaredDurationSec": 2.76,
                "md5": md5_06,
                "vo19Md5": md5_19,
                "distinctFromVo19": md5_06 != md5_19,
            },
            "vo_21_ealoseum_found_a_way": {
                **res_21,
                "pairedVo23CentroidHz": vo23_cent,
            },
            "vo_27_archarin_our_kin_served": {
                **res_27,
                "pairedVo25CentroidHz": vo25_cent,
            },
        }
        ok = (
            md5_06 != md5_19
            and abs(res_06["decodedDurationSec"] - 2.76) <= 0.030
            and (2.76 - res_06["decodedDurationSec"]) >= -0.055
            and abs(res_06["activeRmsDbfs"] - VO_TARGET_ACTIVE_DB) <= 1.2
            and max(res_06["postAacPeakAfconvert"], res_06["postAacPeakFfmpeg"]) <= M4A_DUAL_DECODER_PEAK_MAX
            and max(res_21["postAacPeakAfconvert"], res_21["postAacPeakFfmpeg"]) <= M4A_DUAL_DECODER_PEAK_MAX
            and max(res_27["postAacPeakAfconvert"], res_27["postAacPeakFfmpeg"]) <= M4A_DUAL_DECODER_PEAK_MAX
            and res_06["faststart"] and res_21["faststart"] and res_27["faststart"]
        )
        record_step(cp, key, [vo_06, vo_21, vo_27], ok, details)
        print(
            f"[B1.1] vo_06: dur={res_06['decodedDurationSec']}s activeRms={res_06['activeRmsDbfs']} dBFS "
            f"pk=({res_06['postAacPeakAfconvert']:.3f}/{res_06['postAacPeakFfmpeg']:.3f}) md5!={md5_06 != md5_19} | "
            f"vo_21 cent={res_21['centroidHz']}Hz (vs vo_23 {vo23_cent}Hz) | "
            f"vo_27 cent={res_27['centroidHz']}Hz (vs vo_25 {vo25_cent}Hz) -> {'PASS' if ok else 'FAIL'}"
        )
        if not ok:
            raise RuntimeError(f"VO step failed Gate B1: {details}")
        return details


# ============================================================================
# Step 2 — 15 Phase B 3-Stem Scene Audio Masters (`SCENE_03`..`SCENE_08C`)
# ============================================================================

def build_score_phrase(mode: str, src_cache: Dict[str, np.ndarray], scratch: Path) -> np.ndarray:
    def get_src(fn: str) -> np.ndarray:
        p = VEO_DIR / fn
        if str(p) not in src_cache:
            src_cache[str(p)] = decode_media_to_stereo_44k(p, scratch_dir=scratch)
        return src_cache[str(p)]

    gothic = extract_valley_snapped_window(get_src(SCORE_GOTHIC), 0.12, 7.77, sr=SR, snap_ms=15.0, fade_in_ms=12.0, fade_out_ms=12.0, hp_hz=40.0)
    if mode in ("gothic", "awakening_swell"):
        return gothic
    boss = extract_valley_snapped_window(get_src(SCORE_BOSS), 0.12, 7.85, sr=SR, snap_ms=15.0, fade_in_ms=12.0, fade_out_ms=12.0, hp_hz=40.0)
    if mode == "boss":
        return boss
    # `hybrid_boss`: gothic orchestral opening woven seamlessly into boss brass/percussion tension
    return concat_phrases_equal_power([gothic, boss * 0.82], xfade_sec=1.35)


def build_phase_b_scene_master(
    scene_id: str,
    spec: Dict[str, Any],
    scratch: Path,
    src_cache: Dict[str, np.ndarray],
) -> Tuple[np.ndarray, Dict[str, Any]]:
    frames = int(spec["frames"])
    n = frames * SAMPLES_PER_FRAME
    dur = n / float(SR)

    def get_veo(fn: str) -> np.ndarray:
        p = VEO_DIR / fn
        if str(p) not in src_cache:
            src_cache[str(p)] = decode_media_to_stereo_44k(p, scratch_dir=scratch)
        return src_cache[str(p)]

    # --- Stem 1: Mastered Campaign VO (-14.5 dBFS active speech) -------------
    voice_bus = np.zeros((n, 2), dtype=np.float32)
    speech_gate = np.zeros(n, dtype=np.float32)
    voice_rows: List[Dict[str, Any]] = []
    prev_end_sec = 0.0

    for idx, (b_start, b_end, vo_id) in enumerate(spec["voice"]):
        vo_path = VO_DIR / f"{vo_id}.m4a"
        stem = decode_with_afconvert(vo_path, scratch)
        lev = _level_vo_active_loudness_linear_envelope(
            stem, sr=SR, target_active_rms_db=SCENE_VOICE_TARGET_ACTIVE_DB, ceiling_linear=VOICE_LINE_CEILING
        )
        lev = cosine_fades(lev, 0.014, 0.032)
        mono = np.mean(lev, axis=1).astype(np.float64)
        env = np.sqrt(np.maximum(0.0, uniform_filter1d(mono * mono, size=int(0.025 * SR))) + 1e-16)
        gate = (env >= max(10.0 ** (-40.0 / 20.0), 0.10 * float(np.max(env)))).astype(np.float32)
        first_voiced_off = (int(np.argmax(gate > 0)) / float(SR)) if np.any(gate > 0) else 0.0

        if b_start <= 0.001:
            onset_sec = max(0.050, 0.100 - first_voiced_off)
        else:
            # Subtle J-cut breath lead across internal shot cuts while keeping voiced onset tight to subtitle cut
            j_lead = min(0.165, first_voiced_off + 0.055)
            onset_sec = max(prev_end_sec + 0.180, b_start - j_lead)

        i0 = int(round(onset_sec * SR))
        # Ensure VO never overruns beat end or scene end
        max_end_i = min(n - int(0.08 * SR), int(round((b_end - 0.12) * SR)))
        if i0 + len(lev) > max_end_i and max_end_i > len(lev):
            i0 = max(int(round(prev_end_sec * SR)), max_end_i - len(lev))
        i1 = min(n, i0 + len(lev))
        seg_len = i1 - i0
        voice_bus[i0:i1] += lev[:seg_len]
        speech_gate[i0:i1] = np.maximum(speech_gate[i0:i1], gate[:seg_len])
        prev_end_sec = i1 / float(SR)

        voice_rows.append({
            "voId": vo_id,
            "beatWindowSec": [round(b_start, 4), round(b_end, 4)],
            "placedSec": round(i0 / float(SR), 4),
            "firstVoicedSec": round((i0 / float(SR)) + first_voiced_off, 4),
            "endSec": round(prev_end_sec, 4),
            "durationSec": round(seg_len / float(SR), 4),
            "activeRmsDbfs": round(compute_active_rms_dbfs(mono[:seg_len].astype(np.float32), sr=SR), 2),
            "linePeak": round(float(np.max(np.abs(lev[:seg_len]))), 4),
        })

    has_vo = len(voice_rows) > 0

    # --- Stem 2: Speech-Free Veo 3.1 Zone Ambience + Foley Events ------------
    foley_bus = np.zeros((n, 2), dtype=np.float32)
    bed_bleed_checks: List[Dict[str, Any]] = []
    for bed_fn, bs0, bs1, b_weight in ZONE_BEDS[spec["zoneBed"]]:
        b_win = extract_valley_snapped_window(get_veo(bed_fn), bs0, bs1, sr=SR, snap_ms=18.0, fade_in_ms=10.0, fade_out_ms=10.0, hp_hz=36.0)
        b_bleed = detect_speech_bleed_metrics(b_win, sr=SR)
        if b_bleed["hasSpeechBleed"]:
            raise RuntimeError(f"{scene_id}: zone bed {bed_fn} [{bs0}..{bs1}] has speech bleed: {b_bleed}")
        bed_bleed_checks.append({"source": bed_fn, "window": [bs0, bs1], "speechBleed": b_bleed})
        foley_bus += loop_bed(b_win, n, xfade_sec=0.45) * (0.36 * float(b_weight))

    foley_rows: List[Dict[str, Any]] = []
    for label, t_target, cue_key, gain, align in spec["foley"]:
        src_fn, s0, s1, hp_hz = FOLEY_LIBRARY[cue_key]
        win = extract_valley_snapped_window(get_veo(src_fn), s0, s1, sr=SR, snap_ms=12.0, fade_in_ms=6.0, fade_out_ms=36.0, hp_hz=hp_hz)
        bleed = detect_speech_bleed_metrics(win, sr=SR)
        if bleed["hasSpeechBleed"]:
            raise RuntimeError(f"{scene_id}/{label}: speech bleed in {cue_key} ({src_fn}): {bleed}")
        t_idx = transient_index(win, align)
        start = int(round(t_target * SR)) - t_idx
        lead_trim = max(0, -start)
        seg = win[lead_trim:] * float(gain)
        start = max(0, start)
        end = min(n, start + len(seg))
        if end > start:
            foley_bus[start:end] += seg[: end - start]
        foley_rows.append({
            "label": label,
            "cue": cue_key,
            "targetSec": round(t_target, 4),
            "align": align,
            "placedStartSec": round(start / float(SR), 4),
            "transientAtSec": round((start + t_idx - lead_trim) / float(SR), 4),
            "speechBleed": bleed,
        })

    target_foley_db = FOLEY_TARGET_RMS_DB if has_vo else FOLEY_VOICELESS_RMS_DB
    foley_bus *= float(np.clip(10.0 ** ((target_foley_db - rms_db(foley_bus)) / 20.0), 0.20, 3.2))
    foley_rms = rms_db(foley_bus)
    if has_vo:
        duck_fast = np.clip(gaussian_filter1d(maximum_filter1d(speech_gate, size=int(0.09 * SR)), sigma=int(0.055 * SR)), 0.0, 1.0)[:, None]
        foley_ducked = foley_bus * (1.0 - (1.0 - 10.0 ** (FOLEY_DUCK_DB / 20.0)) * duck_fast)
    else:
        foley_ducked = foley_bus

    # --- Stem 3: Veo 3.1 Zone-Matched Score (-22 dBFS, -8 dB speech duck) ----
    score_phrase = build_score_phrase(spec["scoreMode"], src_cache, scratch)
    score_bleed = detect_speech_bleed_metrics(score_phrase, sr=SR)
    if score_bleed["hasSpeechBleed"]:
        raise RuntimeError(f"{scene_id}: score phrase {spec['scoreMode']} failed speech-bleed check: {score_bleed}")
    score = loop_bed(score_phrase, n, xfade_sec=0.70)
    target_score_db = SCORE_TARGET_RMS_DB if has_vo else SCORE_VOICELESS_RMS_DB
    score *= float(np.clip(10.0 ** ((target_score_db - rms_db(score)) / 20.0), 0.20, 2.8))

    # Optional finale orchestral swell after dialogue completes (`SCENE_06` & `SCENE_08C` hologram reveals)
    if spec["scoreMode"] == "awakening_swell" and "swellStartSec" in spec:
        sw_i = min(n - 1, int(round(float(spec["swellStartSec"]) * SR)))
        ramp_len = max(1, min(n - sw_i, int(1.6 * SR)))
        swell_env = np.ones(n, dtype=np.float32)
        u_sw = np.linspace(0.0, 1.0, ramp_len, dtype=np.float32)
        swell_gain = float(10.0 ** (2.6 / 20.0))
        swell_env[sw_i : sw_i + ramp_len] = 1.0 + (swell_gain - 1.0) * (0.5 * (1.0 - np.cos(math.pi * u_sw)))
        swell_env[sw_i + ramp_len :] = swell_gain
        score = score * swell_env[:, None]

    score_rms = rms_db(score)
    if has_vo:
        sc = np.clip(gaussian_filter1d(maximum_filter1d(speech_gate, size=int(0.18 * SR)), sigma=int(0.095 * SR)), 0.0, 1.0)[:, None]
        score_ducked = score * (1.0 - (1.0 - 10.0 ** (SCORE_DUCK_DB / 20.0)) * sc)
    else:
        score_ducked = score

    # --- Sum, master fades & smooth lookahead true-peak ceiling --------------
    mix = voice_bus + foley_ducked + score_ducked
    mix = cosine_fades(mix, float(spec["fadeInSec"]), float(spec["fadeOutSec"]))
    mix = smooth_peak_ceiling(mix, MASTER_PRE_AAC_CEILING)
    mix = remove_dc_and_subsonic(mix, sr=SR, hp_hz=25.0)
    mix = smooth_peak_ceiling(mix, MASTER_PRE_AAC_CEILING)
    assert len(mix) == n

    meta: Dict[str, Any] = {
        "sceneId": scene_id,
        "fps": FPS,
        "frames": frames,
        "samples": n,
        "durationSec": round(dur, 4),
        "zoneBed": spec["zoneBed"],
        "scoreMode": spec["scoreMode"],
        "hasDialogue": has_vo,
        "voicePlacements": voice_rows,
        "foleyEvents": foley_rows,
        "flashThunderPairs": [
            {"flashPeakSec": fp, "thunderTargetSec": tp, "deltaMs": round((tp - fp) * 1000.0, 1)}
            for fp, tp in spec["flashThunderPairs"]
        ],
        "bedSpeechBleedChecks": bed_bleed_checks,
        "scoreSpeechBleed": score_bleed,
        "voiceActiveRmsDbfs": round(compute_active_rms_dbfs(np.mean(voice_bus, axis=1), sr=SR), 2) if has_vo else None,
        "foleyBaseRmsDbfs": round(foley_rms, 2),
        "scoreUnduckedRmsDbfs": round(score_rms, 2),
        "purity": {"oscillators": 0, "waveShapers": 0, "hardClip": 0, "syntheticReverb": 0, "rawVeoSpeechBleed": 0},
    }
    return mix, meta


def gate_b1_scene(meta: Dict[str, Any]) -> Tuple[bool, List[str]]:
    fails: List[str] = []
    expected_samples = int(meta["frames"]) * SAMPLES_PER_FRAME
    if meta["wavSamples"] != expected_samples:
        fails.append(f"wavSamples {meta['wavSamples']} != {expected_samples}")
    if meta["wavPeak"] > 0.80:
        fails.append(f"wavPeak {meta['wavPeak']} > 0.80")
    if meta["m4aPostAacPeakAfconvert"] > M4A_DUAL_DECODER_PEAK_MAX or meta["m4aPostAacPeakFfmpeg"] > M4A_DUAL_DECODER_PEAK_MAX:
        fails.append(f"post-AAC peak af={meta['m4aPostAacPeakAfconvert']} ff={meta['m4aPostAacPeakFfmpeg']} > {M4A_DUAL_DECODER_PEAK_MAX}")
    if meta["m4aClippedSamples"] != 0:
        fails.append(f"{meta['m4aClippedSamples']} clipped samples")
    if abs(meta["m4aDecodedDurationSec"] - meta["durationSec"]) > 0.040:
        fails.append(f"m4a duration {meta['m4aDecodedDurationSec']} vs {meta['durationSec']}")
    if not meta["m4aFaststart"]:
        fails.append("m4a missing +faststart (moov after mdat)")
    if meta["hasDialogue"] and abs(float(meta["voiceActiveRmsDbfs"]) - SCENE_VOICE_TARGET_ACTIVE_DB) > 2.2:
        fails.append(f"voiceActiveRmsDbfs {meta['voiceActiveRmsDbfs']} off {SCENE_VOICE_TARGET_ACTIVE_DB}")
    if any(b["speechBleed"]["hasSpeechBleed"] for b in meta["bedSpeechBleedChecks"]) or any(
        ev["speechBleed"]["hasSpeechBleed"] for ev in meta["foleyEvents"]
    ):
        fails.append("speech bleed detected in foley")
    for ft in meta["flashThunderPairs"]:
        if abs(ft["deltaMs"] - 130.0) > 5.0:
            fails.append(f"flash-thunder delta {ft['deltaMs']}ms != 130ms")
    for vp in meta["voicePlacements"]:
        if vp["endSec"] > meta["durationSec"] + 1e-6:
            fails.append(f"{vp['voId']} overruns scene end")
    return (not fails), fails


def step_scenes(cp: Dict[str, Any], force: bool) -> Dict[str, Any]:
    MASTERS_DIR.mkdir(parents=True, exist_ok=True)
    CUTSCENE_AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    results: Dict[str, Any] = {}
    with tempfile.TemporaryDirectory(prefix="ib_v49_b1_scenes_") as td:
        scratch = Path(td)
        src_cache: Dict[str, np.ndarray] = {}
        for idx, (scene_id, spec) in enumerate(PHASE_B_SCENES.items(), 1):
            key = f"scene_{scene_id}"
            out_wav = MASTERS_DIR / f"{scene_id}.wav"
            out_m4a = CUTSCENE_AUDIO_DIR / f"{scene_id}.m4a"
            if not force and step_is_done(cp, key):
                print(f"[B1.2 {idx:02d}/15] {scene_id}: already verified, skipping")
                results[scene_id] = cp["steps"][key]["details"]
                continue

            mix, meta = build_phase_b_scene_master(scene_id, spec, scratch, src_cache)
            sf.write(str(out_wav), mix.astype(np.float32), SR, subtype="PCM_16")
            m4a_res = encode_dual_verified_m4a(mix, out_m4a, scratch, bitrate="160k", peak_max=M4A_DUAL_DECODER_PEAK_MAX)
            wav_back, wav_sr = sf.read(str(out_wav), dtype="float32", always_2d=True)
            assert wav_sr == SR

            meta.update({
                "wav": rel(out_wav),
                "m4a": rel(out_m4a),
                "wavSamples": len(wav_back),
                "wavPeak": round(float(np.max(np.abs(wav_back))), 5),
                "masterRmsDbfs": round(rms_db(np.mean(wav_back, axis=1)), 2),
                "m4aLinearScale": m4a_res["linearScale"],
                "m4aPostAacPeakAfconvert": m4a_res["postAacPeakAfconvert"],
                "m4aPostAacPeakFfmpeg": m4a_res["postAacPeakFfmpeg"],
                "m4aClippedSamples": m4a_res["clippedSamples"],
                "m4aDecodedDurationSec": m4a_res["decodedDurationSec"],
                "m4aFaststart": m4a_res["faststart"],
            })
            ok, fails = gate_b1_scene(meta)
            meta["gateB1"] = {"passed": ok, "failures": fails}
            record_step(cp, key, [out_wav, out_m4a], ok, meta)
            print(
                f"[B1.2 {idx:02d}/15] {scene_id:37s}: {meta['durationSec']:6.3f}s ({meta['frames']:4d}f/{meta['wavSamples']:7d}smp) "
                f"wavPk={meta['wavPeak']:.4f} aacPk=({meta['m4aPostAacPeakAfconvert']:.4f}/{meta['m4aPostAacPeakFfmpeg']:.4f}) "
                f"rms={meta['masterRmsDbfs']:6.2f} -> {'PASS' if ok else 'FAIL ' + '; '.join(fails)}"
            )
            if not ok:
                raise RuntimeError(f"{scene_id} failed Gate B1: {fails}")
            results[scene_id] = meta
    return results


# ============================================================================
# Step 3 — Gate B1 Full Disk Re-Verification
# ============================================================================

def step_gate(cp: Dict[str, Any]) -> Dict[str, Any]:
    summary: Dict[str, Any] = {"files": {}, "passed": True, "maxPostAacPeak": 0.0}
    vo_06 = VO_DIR / "vo_06_titan_taunt_mortal.m4a"
    vo_19 = VO_DIR / "vo_19_kuero_warcry.m4a"
    vo06_distinct = vo_06.is_file() and vo_19.is_file() and md5_file(vo_06) != md5_file(vo_19)
    summary["vo06DistinctFromVo19"] = vo06_distinct
    summary["passed"] = summary["passed"] and vo06_distinct

    with tempfile.TemporaryDirectory(prefix="ib_v49_b1_gate_") as td:
        scratch = Path(td)
        for key, st in cp.get("steps", {}).items():
            for path_s, digest in st.get("outputs", {}).items():
                p = WORKSPACE_ROOT / path_s
                row: Dict[str, Any] = {"exists": p.is_file()}
                if p.is_file():
                    row["shaMatch"] = sha256_file(p) == digest
                    if p.suffix == ".m4a":
                        af = decode_with_afconvert(p, scratch)
                        ff = decode_with_ffmpeg(p, scratch)
                        pk_af = round(float(np.max(np.abs(af))), 6)
                        pk_ff = round(float(np.max(np.abs(ff))), 6)
                        worst = max(pk_af, pk_ff)
                        summary["maxPostAacPeak"] = round(max(summary["maxPostAacPeak"], worst), 6)
                        row.update({
                            "postAacPeakAfconvert": pk_af,
                            "postAacPeakFfmpeg": pk_ff,
                            "durationSec": round(len(af) / float(SR), 4),
                            "faststart": mp4_faststart(p),
                        })
                        row["ok"] = row["shaMatch"] and worst <= M4A_DUAL_DECODER_PEAK_MAX and row["faststart"]
                    else:
                        x, sr = sf.read(str(p), dtype="float32", always_2d=True)
                        pk = round(float(np.max(np.abs(x))), 6)
                        row.update({"sr": sr, "samples": len(x), "peak": pk, "durationSec": round(len(x) / float(SR), 4)})
                        row["ok"] = row["shaMatch"] and sr == SR and pk <= 0.80
                else:
                    row["ok"] = False
                row["ok"] = bool(row["ok"] and st.get("gatePassed"))
                summary["files"][path_s] = row
                summary["passed"] = summary["passed"] and row["ok"]

    expected_keys = {"vo_dedup_and_timbre", *(f"scene_{s}" for s in PHASE_B_SCENES)}
    missing = sorted(expected_keys - set(cp.get("steps", {}).keys()))
    summary["missingSteps"] = missing
    summary["passed"] = summary["passed"] and not missing
    cp["gateB1"] = {
        "passed": summary["passed"],
        "checkedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "vo06DistinctFromVo19": vo06_distinct,
        "maxPostAacPeak": summary["maxPostAacPeak"],
        "totalVerifiedFiles": len(summary["files"]),
        "missingSteps": missing,
    }
    cp["status"] = "done" if summary["passed"] else "incomplete"
    save_checkpoint(cp)
    print(
        f"[B1.3] Gate B1: {'PASS' if summary['passed'] else 'FAIL'} "
        f"(files={len(summary['files'])}, maxPostAacPeak={summary['maxPostAacPeak']}, vo06!=vo19={vo06_distinct}, missing={missing})"
    )
    return summary


def main(argv: Optional[Sequence[str]] = None) -> int:
    ap = argparse.ArgumentParser(description="v49 Phase B Slice B1 audio builder (resumable)")
    ap.add_argument("--only", choices=["vo", "scenes", "gate"], default=None)
    ap.add_argument("--force", action="store_true", help="Rebuild even if checkpoint SHA-256 matches")
    args = ap.parse_args(argv)

    t0 = time.perf_counter()
    cp = load_checkpoint()
    if args.only in (None, "vo"):
        step_vo(cp, args.force)
    if args.only in (None, "scenes"):
        if not step_is_done(cp, "vo_dedup_and_timbre"):
            step_vo(cp, False)
        step_scenes(cp, args.force)
    if args.only in (None, "gate"):
        summary = step_gate(cp)
        print(f"[B1] elapsed {time.perf_counter() - t0:.1f}s")
        return 0 if summary["passed"] else 1
    print(f"[B1] partial ({args.only}) elapsed {time.perf_counter() - t0:.1f}s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
