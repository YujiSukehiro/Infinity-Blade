#!/usr/bin/env python3
"""
Infinity Blade (2010, v1.0-v1.4) — Physical-Modeled Combat, Magic, Novelty & UI SFX Builder
Generates all 37 canonical stereo 44.1 kHz .m4a cues in public/assets/audio/sfx/*.m4a
matching public/js/audio/webaudio_mixer.js (IB1_SFX_MANIFEST) 1:1.
"""

from concurrent.futures import ThreadPoolExecutor
import math
import os
import subprocess
import numpy as np
from scipy import signal
import soundfile as sf

ROOT = "/Users/connor/Coding/Personal/Games/Infinity Blade"
OUT_DIR = os.path.join(ROOT, "public/assets/audio/sfx")
TMP_DIR = os.path.join(ROOT, "build/audio_tmp/sfx")
FFMPEG = "/opt/homebrew/bin/ffmpeg"
SR = 44100

os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(TMP_DIR, exist_ok=True)


def make_rng(seed):
    return np.random.default_rng(seed)


def env_exp(t, attack_s, decay_t60_s):
    att = np.clip(t / max(1e-4, attack_s), 0.0, 1.0)
    dec = np.exp(-6.907755 * np.maximum(0.0, t - attack_s) / max(1e-3, decay_t60_s))
    return att * dec


def stereo_widen(mono, delay_ms=6.5, mix=0.28):
    d = int(SR * delay_ms / 1000.0)
    side = np.zeros_like(mono)
    if d < len(mono):
        side[d:] = mono[:-d]
    left = mono + mix * side
    right = mono - mix * side
    return np.stack([left, right], axis=-1)


def stone_early_reflections(stereo, room="courtyard"):
    presets = {
        "courtyard": [(17.0, 0.24), (31.0, -0.19), (53.0, 0.13), (89.0, -0.08)],
        "cathedral": [(23.0, 0.30), (47.0, -0.25), (79.0, 0.19), (131.0, -0.14), (197.0, 0.09)],
        "tight": [(9.0, 0.18), (21.0, -0.11)],
    }
    out = stereo.copy()
    for ms, gain in presets.get(room, presets["courtyard"]):
        s = int(SR * ms / 1000.0)
        if s < len(out):
            out[s:, 0] += gain * stereo[:-s, 1]
            out[s:, 1] += gain * stereo[:-s, 0]
    return out


def master_stereo(stereo, peak_db=-3.0):
    # Remove DC, soft-saturate peaks, and normalize cleanly to peak_db with post-AAC true-peak headroom
    stereo = stereo - np.mean(stereo, axis=0, keepdims=True)
    mx = np.max(np.abs(stereo)) + 1e-9
    stereo = np.tanh((stereo / mx) * 1.25) / np.tanh(1.25)
    stereo = stereo - np.mean(stereo, axis=0, keepdims=True)
    target = 10.0 ** (peak_db / 20.0)
    stereo = stereo * (target / (np.max(np.abs(stereo)) + 1e-9))
    # Short 4ms fade-out to prevent frame truncation clicks, then re-zero DC
    fade_n = min(int(0.004 * SR), len(stereo) // 4)
    if fade_n > 1:
        stereo[-fade_n:] *= np.linspace(1.0, 0.0, fade_n)[:, None]
    stereo = stereo - np.mean(stereo, axis=0, keepdims=True)
    return stereo.astype(np.float32)


def swept_bandpass_noise(rng, dur, f_waypoints, q=3.2):
    n = int(SR * dur)
    noise = rng.standard_normal(n)
    # Pink-ish tilt
    b_pink, a_pink = signal.butter(1, 1800.0 / (SR * 0.5), btype="low")
    noise = signal.lfilter(b_pink, a_pink, noise) + 0.35 * noise

    hop = 256
    out = np.zeros(n, dtype=np.float64)
    zi = np.zeros(2)
    t_norm = np.linspace(0.0, 1.0, (n + hop - 1) // hop)
    wp_x = np.linspace(0.0, 1.0, len(f_waypoints))
    freqs = np.interp(t_norm, wp_x, f_waypoints)

    for idx, fc in enumerate(freqs):
        i0 = idx * hop
        i1 = min(n, i0 + hop)
        fc_clamped = float(np.clip(fc, 55.0, SR * 0.44))
        b, a = signal.iirpeak(fc_clamped, q, fs=SR)
        seg, zi = signal.lfilter(b, a, noise[i0:i1], zi=zi)
        out[i0:i1] = seg
    return out


def euler_bernoulli_sword(rng, dur, base_hz=940.0, modes=12, t60=0.58, strike_hardness=1.0):
    n = int(SR * dur)
    t = np.arange(n) / float(SR)
    sig = np.zeros(n, dtype=np.float64)

    # Forged steel impact transient (hammer click)
    click_env = env_exp(t, 0.0006, 0.012)
    b_hp, a_hp = signal.butter(2, 900.0 / (SR * 0.5), btype="high")
    sig += signal.lfilter(b_hp, a_hp, rng.standard_normal(n)) * click_env * 0.85 * strike_hardness

    # Inharmonic flexural + torsional steel beam modes with slight pitch-glide chirp on strike
    ratios = [1.000, 1.482, 1.914, 2.567, 3.188, 3.941, 4.712, 5.580, 6.495, 7.420, 8.390, 9.510]
    for m in range(min(modes, len(ratios))):
        f = base_hz * ratios[m] * rng.uniform(0.992, 1.008)
        if f >= SR * 0.45:
            continue
        chirp = 1.0 + 0.012 * strike_hardness * np.exp(-t / 0.015)
        phase = 2.0 * np.pi * f * np.cumsum(chirp) / SR + rng.uniform(0, 2 * np.pi)
        mode_t60 = t60 * ((1.0 / (1.0 + 0.28 * m)) ** 0.85)
        amp = (1.0 / (1.0 + 0.32 * m)) * (strike_hardness ** (0.15 * m))
        sig += amp * np.sin(phase) * env_exp(t, 0.0008, mode_t60)
    return sig


def build_cue(cue_id, seed):
    rng = make_rng(seed)

    if cue_id == "slash_whoosh":
        dur = 0.28
        t = np.arange(int(SR * dur)) / SR
        w = swept_bandpass_noise(rng, dur, [340, 1920, 520], q=2.6) * env_exp(t, 0.045, 0.22)
        whistle = np.sin(2 * np.pi * (2650 + 450 * np.sin(t * 18)) * t) * env_exp(t, 0.05, 0.14) * 0.12
        st = stereo_widen(w + whistle, 4.2, 0.35)
        return stone_early_reflections(st, "tight")

    if cue_id == "titan_whoosh_light":
        dur = 0.30
        t = np.arange(int(SR * dur)) / SR
        w = swept_bandpass_noise(rng, dur, [480, 2450, 640], q=3.0) * env_exp(t, 0.035, 0.24)
        return stone_early_reflections(stereo_widen(w, 5.0, 0.4), "courtyard")

    if cue_id == "titan_whoosh_heavy":
        dur = 0.52
        t = np.arange(int(SR * dur)) / SR
        sub = swept_bandpass_noise(rng, dur, [80, 540, 110], q=1.8) * env_exp(t, 0.09, 0.42)
        sub_boom = np.sin(2 * np.pi * np.cumsum(np.linspace(115, 48, len(t))) / SR) * env_exp(t, 0.04, 0.36) * 0.65
        chain = euler_bernoulli_sword(rng, dur, 2250.0, modes=6, t60=0.14, strike_hardness=0.5) * 0.22
        return stone_early_reflections(stereo_widen(sub + sub_boom + chain, 8.0, 0.38), "courtyard")

    if cue_id == "parry_clang":
        dur = 0.68
        s1 = euler_bernoulli_sword(rng, dur, 1120.0, modes=12, t60=0.62, strike_hardness=1.25)
        s2 = euler_bernoulli_sword(rng, dur, 1490.0, modes=10, t60=0.48, strike_hardness=1.10) * 0.75
        return stone_early_reflections(stereo_widen(s1 + s2, 6.0, 0.36), "courtyard")

    if cue_id == "parry_break_chord":
        dur = 1.18
        n = int(SR * dur)
        t = np.arange(n) / SR
        clang = euler_bernoulli_sword(rng, dur, 1060.0, modes=12, t60=0.95, strike_hardness=1.4)
        sub = np.sin(2 * np.pi * np.cumsum(np.linspace(92, 42, n)) / SR) * env_exp(t, 0.004, 0.65) * 1.15
        # Resonant D-fifth stagger brass/anvil chord (D3, A3, D4, A4)
        chord = sum(
            amp * (0.65 * np.sin(2 * np.pi * f * t) + 0.35 * signal.sawtooth(2 * np.pi * f * t))
            for f, amp in [(146.83, 0.55), (220.0, 0.45), (293.66, 0.40), (440.0, 0.25)]
        )
        b_lp, a_lp = signal.butter(2, 1650.0 / (SR * 0.5), btype="low")
        chord = signal.lfilter(b_lp, a_lp, chord) * env_exp(t, 0.018, 1.05)
        return stone_early_reflections(stereo_widen(clang * 0.8 + sub + chord * 0.75, 9.5, 0.42), "cathedral")

    if cue_id == "clash_lock_tick":
        dur = 0.38
        n = int(SR * dur)
        t = np.arange(n) / SR
        scrape = euler_bernoulli_sword(rng, dur, 1680.0, modes=9, t60=0.32, strike_hardness=1.15)
        am = 0.65 + 0.35 * np.sin(2 * np.pi * 38.0 * t)
        sparks = swept_bandpass_noise(rng, dur, [4200, 2600], q=4.5) * env_exp(t, 0.004, 0.24) * 0.45
        return stone_early_reflections(stereo_widen(scrape * am + sparks, 5.5, 0.32), "tight")

    if cue_id == "shield_block_thud":
        dur = 0.40
        n = int(SR * dur)
        t = np.arange(n) / SR
        oak = sum(
            a * np.sin(2 * np.pi * f * t * (1 + 0.08 * np.exp(-t / 0.02))) * env_exp(t, 0.002, t60)
            for f, a, t60 in [(88, 1.0, 0.18), (154, 0.65, 0.13), (268, 0.45, 0.09)]
        )
        boss = euler_bernoulli_sword(rng, dur, 780.0, modes=7, t60=0.22, strike_hardness=0.8) * 0.55
        return stone_early_reflections(stereo_widen(oak + boss, 5.0, 0.28), "courtyard")

    if cue_id == "shield_shatter":
        dur = 1.05
        n = int(SR * dur)
        t = np.arange(n) / SR
        sub_gong = np.sin(2 * np.pi * np.cumsum(np.linspace(110, 44, n)) / SR) * env_exp(t, 0.003, 0.85) * 1.2
        iron_crash = euler_bernoulli_sword(rng, dur, 620.0, modes=12, t60=0.78, strike_hardness=1.5) * 0.8
        # Wood splinter crackle bursts
        splinters = np.zeros(n)
        for burst_t in [0.0, 0.035, 0.082, 0.145, 0.22]:
            idx = int(burst_t * SR)
            ln = min(int(0.09 * SR), n - idx)
            if ln > 0:
                bt = np.arange(ln) / SR
                splinters[idx:idx + ln] += swept_bandpass_noise(rng, ln / SR, [2200, 950], q=2.4)[:ln] * env_exp(bt, 0.001, 0.06)
        return stone_early_reflections(stereo_widen(sub_gong + iron_crash + splinters * 0.85, 11.0, 0.46), "cathedral")

    if cue_id == "dodge_evade":
        dur = 0.28
        t = np.arange(int(SR * dur)) / SR
        cloth = swept_bandpass_noise(rng, dur, [780, 1450, 420], q=1.9) * env_exp(t, 0.02, 0.20)
        scuff = swept_bandpass_noise(rng, dur, [2600, 1800], q=2.5) * env_exp(t, 0.005, 0.08) * 0.45
        return stone_early_reflections(stereo_widen(cloth + scuff, 4.5, 0.30), "tight")

    if cue_id in ("hit_flesh_armor", "hit_huge", "hit_mega", "hit_ultra"):
        tier = {"hit_flesh_armor": 0, "hit_huge": 1, "hit_mega": 2, "hit_ultra": 3}[cue_id]
        dur = [0.36, 0.72, 0.98, 1.32][tier]
        n = int(SR * dur)
        t = np.arange(n) / SR
        punch_f0 = [115, 76, 56, 42][tier]
        punch = np.sin(2 * np.pi * np.cumsum(np.linspace(punch_f0 * 2.1, punch_f0 * 0.58, n)) / SR) * env_exp(t, 0.0018, 0.24 + tier * 0.22)
        sub_shock = np.zeros(n)
        if tier >= 1:
            # Escalating dark-fantasy sub-bass shockwave + forged anvil harmonic ring for HUGE / MEGA / ULTRA!
            sub_shock = np.sin(2 * np.pi * np.cumsum(np.linspace(98 - tier * 10, 34, n)) / SR) * env_exp(t, 0.004, 0.42 + tier * 0.22) * (0.65 + 0.28 * tier)
            whoosh_tail = swept_bandpass_noise(rng, dur, [2800 + tier * 400, 520, 190], q=2.1) * env_exp(t, 0.008, 0.35 + tier * 0.18) * (0.35 + 0.15 * tier)
            sub_shock += whoosh_tail
        if tier >= 2:
            # Heroic resonant D-fifth brass/bell impact accent on MEGA & ULTRA finishers
            chord_freqs = [(146.83, 0.40), (220.0, 0.34), (293.66, 0.30)] if tier == 2 else [(73.42, 0.55), (146.83, 0.48), (220.0, 0.42), (440.0, 0.30), (587.33, 0.22)]
            chord = sum(a * (0.6 * np.sin(2 * np.pi * f * t) + 0.4 * signal.sawtooth(2 * np.pi * f * t)) for f, a in chord_freqs)
            b_lp, a_lp = signal.butter(2, (1500.0 + tier * 350.0) / (SR * 0.5), btype="low")
            sub_shock += signal.lfilter(b_lp, a_lp, chord) * env_exp(t, 0.012, 0.65 + tier * 0.24) * 0.62
        cut = swept_bandpass_noise(rng, dur, [3600, 1050], q=2.7) * env_exp(t, 0.0015, 0.16 + tier * 0.04) * 0.82
        plate = euler_bernoulli_sword(rng, dur, 940.0 - tier * 75, modes=10, t60=0.24 + tier * 0.20, strike_hardness=1.15 + 0.18 * tier) * 0.68
        if tier == 3:
            plate += euler_bernoulli_sword(rng, dur, 1410.0, modes=10, t60=0.78, strike_hardness=1.45) * 0.48
        room = "cathedral" if tier >= 1 else "courtyard"
        return stone_early_reflections(stereo_widen(punch * (1.0 + 0.35 * tier) + sub_shock + cut + plate, 7.5 + tier * 2.5, 0.44), room)

    if cue_id == "stab_pierce":
        dur = 0.56
        n = int(SR * dur)
        t = np.arange(n) / SR
        pierce = euler_bernoulli_sword(rng, dur, 1820.0, modes=10, t60=0.42, strike_hardness=1.35) * 0.75
        gut = np.sin(2 * np.pi * np.cumsum(np.linspace(155, 58, n)) / SR) * env_exp(t, 0.002, 0.32) * 0.95
        slice_n = swept_bandpass_noise(rng, dur, [4600, 1600], q=3.4) * env_exp(t, 0.001, 0.16) * 0.65
        return stone_early_reflections(stereo_widen(pierce + gut + slice_n, 6.0, 0.38), "courtyard")

    if cue_id in ("super_ready", "magic_ready", "ui_mastered"):
        dur = 0.95 if cue_id == "ui_mastered" else 0.72
        n = int(SR * dur)
        t = np.arange(n) / SR
        notes = {
            "super_ready": [(587.33, 0.0), (880.0, 0.07), (1174.66, 0.14)],
            "magic_ready": [(659.25, 0.0), (987.77, 0.06), (1318.51, 0.12)],
            "ui_mastered": [(293.66, 0.0), (440.0, 0.0), (587.33, 0.05), (739.99, 0.10), (880.0, 0.15)],
        }[cue_id]
        sig = np.zeros(n)
        for freq, onset in notes:
            idx = int(onset * SR)
            lt = np.arange(n - idx) / SR
            tone = (np.sin(2 * np.pi * freq * lt) + 0.35 * np.sin(2 * np.pi * freq * 2.003 * lt)) * env_exp(lt, 0.005, dur * 0.85)
            sig[idx:] += tone
        if cue_id == "ui_mastered":
            sig += euler_bernoulli_sword(rng, dur, 1174.66, modes=6, t60=0.55, strike_hardness=0.9) * 0.35
        return stone_early_reflections(stereo_widen(sig, 10.5, 0.45), "cathedral")

    if cue_id == "super_burst":
        dur = 1.25
        n = int(SR * dur)
        t = np.arange(n) / SR
        riser_len = int(0.18 * SR)
        sig = np.zeros(n)
        rt = np.arange(riser_len) / SR
        sig[:riser_len] = swept_bandpass_noise(rng, 0.18, [300, 3800], q=4.0)[:riser_len] * (rt / 0.18) ** 2 * 0.8
        bt = np.arange(n - riser_len) / SR
        boom = np.sin(2 * np.pi * np.cumsum(np.linspace(125, 36, len(bt))) / SR) * env_exp(bt, 0.002, 0.92) * 1.35
        roar = swept_bandpass_noise(rng, dur - 0.18, [2600, 420, 180], q=1.8)[:len(bt)] * env_exp(bt, 0.005, 0.78) * 0.85
        chord = (np.sin(2 * np.pi * 293.66 * bt) + np.sin(2 * np.pi * 440.0 * bt) + np.sin(2 * np.pi * 587.33 * bt)) * env_exp(bt, 0.01, 0.95) * 0.35
        sig[riser_len:] += boom + roar + chord
        return stone_early_reflections(stereo_widen(sig, 12.0, 0.48), "cathedral")

    if cue_id == "magic_canvas_hum":
        dur = 1.85
        n = int(SR * dur)
        t = np.arange(n) / SR
        pad = sum(
            a * np.sin(2 * np.pi * f * t + 0.4 * np.sin(2 * np.pi * 3.2 * t))
            for f, a in [(146.83, 0.45), (220.0, 0.40), (329.63, 0.30), (587.33, 0.22), (1174.66, 0.12)]
        )
        env = np.sin(np.pi * t / dur) ** 0.55
        return stone_early_reflections(stereo_widen(pad * env, 14.0, 0.50), "cathedral")

    if cue_id.startswith("magic_cast_"):
        elem = cue_id.replace("magic_cast_", "")
        dur = 0.96
        n = int(SR * dur)
        t = np.arange(n) / SR
        if elem == "fire":
            roar = swept_bandpass_noise(rng, dur, [220, 1150, 320], q=1.5) * env_exp(t, 0.03, 0.82)
            sub = np.sin(2 * np.pi * np.cumsum(np.linspace(110, 48, n)) / SR) * env_exp(t, 0.01, 0.55) * 0.85
            sig = roar + sub
        elif elem == "ice":
            crystals = sum(
                np.sin(2 * np.pi * f * t + 2.2 * np.sin(2 * np.pi * (f * 1.414) * t) * np.exp(-t / 0.15)) * env_exp(t, 0.002, 0.52) * 0.25
                for f in [1760, 2489, 3322, 4698]
            )
            frost = swept_bandpass_noise(rng, dur, [3800, 1200], q=2.6) * env_exp(t, 0.01, 0.60) * 0.55
            sig = crystals + frost
        elif elem == "shock":
            zap = signal.sawtooth(2 * np.pi * np.cumsum(np.linspace(640, 95, n)) / SR) * (0.5 + 0.5 * np.sin(2 * np.pi * 58 * t))
            crack = swept_bandpass_noise(rng, dur, [4800, 800], q=2.2) * env_exp(t, 0.001, 0.38)
            sig = zap * env_exp(t, 0.002, 0.62) * 0.55 + crack * 0.85
        elif elem == "poison":
            bubbles = swept_bandpass_noise(rng, dur, [450, 1650, 620], q=5.5) * (0.55 + 0.45 * np.sin(2 * np.pi * 22 * t))
            drone = np.sin(2 * np.pi * 92.5 * t) * env_exp(t, 0.04, 0.78) * 0.5
            sig = bubbles * env_exp(t, 0.02, 0.78) + drone
        elif elem == "light":
            solar = sum(
                np.sin(2 * np.pi * f * t) * env_exp(t, 0.008, 0.86) * a
                for f, a in [(293.66, 0.4), (440.0, 0.35), (659.25, 0.35), (880.0, 0.30), (1760.0, 0.20)]
            )
            flare = swept_bandpass_noise(rng, dur, [5200, 1800], q=3.0) * env_exp(t, 0.003, 0.35) * 0.35
            sig = solar + flare
        elif elem == "dark":
            void = np.sin(2 * np.pi * np.cumsum(np.linspace(135, 34, n)) / SR) * env_exp(t, 0.015, 0.88) * 1.2
            cluster = (signal.sawtooth(2 * np.pi * 110 * t) + signal.sawtooth(2 * np.pi * 116.54 * t)) * env_exp(t, 0.03, 0.78) * 0.28
            b_lp, a_lp = signal.butter(2, 680.0 / (SR * 0.5), btype="low")
            sig = void + signal.lfilter(b_lp, a_lp, cluster)
        elif elem == "heal":
            arp_notes = [293.66, 369.99, 440.0, 587.33, 739.99, 880.0]
            sig = np.zeros(n)
            for i, f in enumerate(arp_notes):
                idx = int(i * 0.075 * SR)
                lt = np.arange(n - idx) / SR
                sig[idx:] += np.sin(2 * np.pi * f * lt) * env_exp(lt, 0.008, 0.65) * 0.35
        else:  # shield
            lock = euler_bernoulli_sword(rng, dur, 520.0, modes=8, t60=0.55, strike_hardness=1.1) * 0.65
            aura = (np.sin(2 * np.pi * 196.0 * t) + np.sin(2 * np.pi * 293.66 * t)) * env_exp(t, 0.02, 0.80) * 0.45
            sig = lock + aura
        return stone_early_reflections(stereo_widen(sig, 10.0, 0.45), "cathedral")

    if cue_id == "magic_fizzle":
        dur = 0.38
        n = int(SR * dur)
        t = np.arange(n) / SR
        puff = swept_bandpass_noise(rng, dur, [520, 125], q=2.5) * env_exp(t, 0.01, 0.28)
        drop = np.sin(2 * np.pi * np.cumsum(np.linspace(340, 95, n)) / SR) * env_exp(t, 0.01, 0.24) * 0.45
        return stereo_widen(puff + drop, 5.0, 0.3)

    if cue_id == "infinity_blade_swing":
        dur = 0.44
        n = int(SR * dur)
        t = np.arange(n) / SR
        plasma = (signal.sawtooth(2 * np.pi * 146.83 * t) + signal.sawtooth(2 * np.pi * 294.5 * t)) * 0.35
        b_bp, a_bp = signal.butter(2, [120 / (SR * 0.5), 1400 / (SR * 0.5)], btype="band")
        plasma = signal.lfilter(b_bp, a_bp, plasma) * env_exp(t, 0.025, 0.36)
        shimmer = np.sin(2 * np.pi * (3320 + 480 * np.sin(2 * np.pi * 14 * t)) * t) * env_exp(t, 0.02, 0.32) * 0.28
        whoosh = swept_bandpass_noise(rng, dur, [420, 2200, 620], q=2.8) * env_exp(t, 0.03, 0.30) * 0.7
        return stone_early_reflections(stereo_widen(plasma + shimmer + whoosh, 6.5, 0.44), "courtyard")

    if cue_id == "balloon_of_war_squeak":
        dur = 0.28
        n = int(SR * dur)
        t = np.arange(n) / SR
        f_curve = 860 + 740 * np.sin(np.pi * np.clip(t / 0.16, 0, 1))
        fm = np.sin(2 * np.pi * np.cumsum(f_curve) / SR + 2.4 * np.sin(2 * np.pi * 95 * t)) * env_exp(t, 0.004, 0.18)
        boing = np.sin(2 * np.pi * np.cumsum(np.linspace(240, 165, n)) / SR) * env_exp(t, 0.002, 0.20) * 0.55
        return stereo_widen(fm * 0.75 + boing, 4.0, 0.32)

    if cue_id == "lady_finger_clack":
        dur = 0.24
        sig = euler_bernoulli_sword(rng, dur, 680.0, modes=5, t60=0.11, strike_hardness=0.95)
        return stone_early_reflections(stereo_widen(sig, 3.5, 0.28), "tight")

    if cue_id == "touch_of_death_chime":
        dur = 0.68
        n = int(SR * dur)
        t = np.arange(n) / SR
        bell = (np.sin(2 * np.pi * 523.25 * t) + 0.7 * np.sin(2 * np.pi * 739.99 * t)) * env_exp(t, 0.005, 0.62) * 0.5
        whisper = swept_bandpass_noise(rng, dur, [2400, 920], q=3.8) * env_exp(t, 0.03, 0.52) * 0.45
        return stone_early_reflections(stereo_widen(bell + whisper, 9.0, 0.45), "cathedral")

    if cue_id == "loot_gold":
        dur = 0.55
        n = int(SR * dur)
        sig = np.zeros(n)
        for onset, f0 in [(0.0, 2650.0), (0.055, 3120.0), (0.115, 2890.0), (0.18, 3480.0)]:
            idx = int(onset * SR)
            sig[idx:] += euler_bernoulli_sword(rng, (n - idx) / SR, f0, modes=5, t60=0.22, strike_hardness=0.8)[:n - idx]
        return stone_early_reflections(stereo_widen(sig, 5.0, 0.35), "courtyard")

    if cue_id == "loot_chest":
        dur = 0.88
        n = int(SR * dur)
        t = np.arange(n) / SR
        creak = np.sin(2 * np.pi * np.cumsum(np.linspace(195, 310, n)) / SR + 1.5 * np.sin(2 * np.pi * 34 * t)) * env_exp(t, 0.04, 0.32) * 0.35
        shine = sum(np.sin(2 * np.pi * f * t) * env_exp(t, 0.08, 0.78) * 0.3 for f in [440.0, 554.37, 659.25, 880.0])
        return stone_early_reflections(stereo_widen(creak + shine, 9.5, 0.42), "cathedral")

    if cue_id == "loot_potion":
        dur = 0.52
        n = int(SR * dur)
        t = np.arange(n) / SR
        cork = np.sin(2 * np.pi * np.cumsum(np.linspace(280, 780, int(0.06 * SR))) / SR) * np.hanning(int(0.06 * SR))
        sig = np.zeros(n)
        sig[:len(cork)] += cork * 0.8
        shimmer = (np.sin(2 * np.pi * 880 * t) + np.sin(2 * np.pi * 1318.5 * t)) * env_exp(t, 0.05, 0.44) * 0.35
        return stone_early_reflections(stereo_widen(sig + shimmer, 6.0, 0.38), "tight")

    if cue_id == "ui_tap":
        dur = 0.14
        n = int(SR * dur)
        t = np.arange(n) / SR
        stone_click = np.sin(2 * np.pi * np.cumsum(np.linspace(540, 160, n)) / SR) * env_exp(t, 0.001, 0.065)
        tick = euler_bernoulli_sword(rng, dur, 1950.0, modes=4, t60=0.07, strike_hardness=0.7) * 0.45
        return stereo_widen(stone_click + tick, 2.5, 0.22)

    # ui_equip
    dur = 0.42
    latch = euler_bernoulli_sword(rng, dur, 920.0, modes=7, t60=0.28, strike_hardness=1.0)
    return stone_early_reflections(stereo_widen(latch, 4.5, 0.30), "tight")


ALL_37_CUES = [
    "slash_whoosh", "titan_whoosh_light", "titan_whoosh_heavy",
    "parry_clang", "parry_break_chord", "clash_lock_tick",
    "shield_block_thud", "shield_shatter", "dodge_evade",
    "hit_flesh_armor", "hit_huge", "hit_mega", "hit_ultra",
    "stab_pierce", "super_ready", "super_burst",
    "magic_ready", "magic_canvas_hum",
    "magic_cast_fire", "magic_cast_ice", "magic_cast_shock", "magic_cast_poison",
    "magic_cast_light", "magic_cast_dark", "magic_cast_heal", "magic_cast_shield",
    "magic_fizzle", "infinity_blade_swing", "balloon_of_war_squeak",
    "lady_finger_clack", "touch_of_death_chime",
    "loot_gold", "loot_chest", "loot_potion",
    "ui_tap", "ui_equip", "ui_mastered",
]


def _measure_post_aac_true_peak(m4a_path: str, cue_id: str) -> float:
    af_wav = os.path.join(TMP_DIR, f"{cue_id}_chk_af.wav")
    ff_wav = os.path.join(TMP_DIR, f"{cue_id}_chk_ff.wav")
    peaks = []
    try:
        subprocess.run(
            ["/usr/bin/afconvert", "-f", "WAVE", "-d", f"LEF32@{SR}", m4a_path, af_wav],
            check=True,
            capture_output=True,
        )
        pcm_af, _ = sf.read(af_wav, dtype="float32")
        peaks.append(float(np.max(np.abs(pcm_af))))
    finally:
        if os.path.exists(af_wav):
            os.remove(af_wav)
    try:
        subprocess.run(
            [FFMPEG, "-y", "-loglevel", "error", "-i", m4a_path, "-c:a", "pcm_f32le", ff_wav],
            check=True,
            capture_output=True,
        )
        pcm_ff, _ = sf.read(ff_wav, dtype="float32")
        peaks.append(float(np.max(np.abs(pcm_ff))))
    finally:
        if os.path.exists(ff_wav):
            os.remove(ff_wav)
    return max(peaks) if peaks else 1.0


def render_one(idx_and_cue):
    idx, cue_id = idx_and_cue
    raw_stereo = build_cue(cue_id, 1000 + idx * 37)
    wav_path = os.path.join(TMP_DIR, f"{cue_id}.wav")
    tmp_m4a = os.path.join(TMP_DIR, f"{cue_id}.tmp.m4a")
    m4a_path = os.path.join(OUT_DIR, f"{cue_id}.m4a")

    peak_db = -3.0
    for _attempt in range(6):
        stereo = master_stereo(raw_stereo, peak_db=peak_db)
        sf.write(wav_path, stereo, SR, subtype="FLOAT")
        subprocess.run(
            [
                FFMPEG,
                "-y",
                "-loglevel",
                "error",
                "-i",
                wav_path,
                "-c:a",
                "aac",
                "-profile:a",
                "aac_low",
                "-b:a",
                "160k",
                "-movflags",
                "+faststart",
                tmp_m4a,
            ],
            check=True,
        )
        if os.path.exists(wav_path):
            os.remove(wav_path)
        post_peak = _measure_post_aac_true_peak(tmp_m4a, cue_id)
        if post_peak <= 0.92:
            break
        overshoot_db = 20.0 * math.log10(post_peak / 0.88)
        peak_db -= max(1.2, overshoot_db + 0.4)

    os.replace(tmp_m4a, m4a_path)
    return cue_id


def main():
    with ThreadPoolExecutor(max_workers=8) as pool:
        done = list(pool.map(render_one, enumerate(ALL_37_CUES)))
    print(f"Built {len(done)} physical-modeled combat/magic/UI SFX .m4a files in {OUT_DIR}")


if __name__ == "__main__":
    main()
