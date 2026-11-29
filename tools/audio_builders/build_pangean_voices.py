#!/usr/bin/env python3
"""
Infinity Blade (2010, v1.0-v1.4) — 4-Formant Klatt Pangean Spoken Voiceover Synthesizer
Reads all 33 canonical voiceLines and 9 voiceProfiles from public/assets/data/voice_lines.json
and synthesizes expressive helmet-resonant spoken Pangean .m4a files (incl. "Padre, vego vonzé!")
into public/assets/audio/vo/<line_id>.m4a.
"""

from concurrent.futures import ThreadPoolExecutor
import json
import math
import os
import subprocess
import numpy as np
from scipy import signal
import soundfile as sf

ROOT = "/Users/connor/Coding/Personal/Games/Infinity Blade"
JSON_PATH = os.path.join(ROOT, "public/assets/data/voice_lines.json")
OUT_DIR = os.path.join(ROOT, "public/assets/audio/vo")
TMP_DIR = os.path.join(ROOT, "build/audio_tmp/vo")
FFMPEG = "/opt/homebrew/bin/ffmpeg"
SR = 44100

os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(TMP_DIR, exist_ok=True)


def resonator_coeffs(fc, bw):
    """2nd-order Klatt digital formant resonator (impulse-invariant mapping)."""
    fc = float(np.clip(fc, 80.0, SR * 0.44))
    bw = float(np.clip(bw, 40.0, 1200.0))
    r = math.exp(-math.pi * bw / SR)
    theta = 2.0 * math.pi * fc / SR
    a = np.array([1.0, -2.0 * r * math.cos(theta), r * r], dtype=np.float64)
    b = np.array([1.0 - 2.0 * r * math.cos(theta) + r * r], dtype=np.float64)
    return b, a


def rosenberg_glottal_source(f0_contour, voiced_mask, breathiness, rng):
    """Generates natural Rosenberg glottal flow derivative + aspiration breathiness."""
    n = len(f0_contour)
    phase = np.cumsum(np.clip(f0_contour, 40.0, 400.0) / SR) % 1.0
    # Open phase Oq = 0.62, speed quotient asymmetry for chest-voice warmth
    oq = 0.62
    pulse = np.where(
        phase < oq,
        0.5 * (1.0 - np.cos(np.pi * phase / (oq * 0.72))) * np.where(phase < oq * 0.72, 1.0, np.cos(0.5 * np.pi * (phase - oq * 0.72) / (oq * 0.28))),
        0.0,
    )
    # First derivative approximates lip-radiated glottal excitation (+6 dB/oct spectral tilt)
    glottal = np.diff(pulse, prepend=pulse[0]) * SR * 0.0025
    asp = rng.standard_normal(n) * breathiness * (0.4 + 0.6 * pulse)
    return (glottal + asp) * voiced_mask


def apply_space_reverb(mono, preset):
    taps = {
        "throne_sanctuary": [(21.0, 0.28), (43.0, -0.21), (79.0, 0.15), (137.0, -0.10)],
        "citadel_stone": [(16.0, 0.22), (35.0, -0.16), (68.0, 0.10)],
        "dungeon_soul_cell": [(29.0, 0.34), (61.0, -0.26), (113.0, 0.19), (181.0, -0.12)],
        "rebirth_lab": [(11.0, 0.26), (23.0, -0.19), (47.0, 0.12)],
    }.get(preset, [(18.0, 0.20), (41.0, -0.14)])

    left = mono.copy()
    right = mono.copy()
    for ms, g in taps:
        s = int(SR * ms / 1000.0)
        if s < len(mono):
            left[s:] += g * mono[:-s]
            right[s:] -= g * 0.92 * mono[:-s]
    return np.stack([left, right], axis=-1)


def synthesize_line(idx, line_spec, profiles):
    rng = np.random.default_rng(9000 + idx * 53)
    prof = profiles.get(line_spec["speakerProfileId"], list(profiles.values())[0])
    cues = line_spec.get("klattCues", [])

    # Build sample-accurate parameter trajectories across all phoneme cues
    seg_f0, seg_f1, seg_f2, seg_f3, seg_f4, seg_v, seg_fric, seg_plos = [], [], [], [], [], [], [], []
    for cue in cues:
        n_samp = max(64, int((cue["durationMs"] / 1000.0) * SR))
        t_local = np.arange(n_samp) / SR
        vib = 1.0 + 0.009 * np.sin(2 * np.pi * 4.9 * t_local)
        seg_f0.append(np.full(n_samp, float(cue["f0Hz"])) * vib)
        seg_f1.append(np.full(n_samp, float(cue["f1Hz"])))
        seg_f2.append(np.full(n_samp, float(cue["f2Hz"])))
        seg_f3.append(np.full(n_samp, float(cue["f3Hz"])))
        seg_f4.append(np.full(n_samp, float(cue["f4Hz"])))

        v_env = np.ones(n_samp) if cue.get("voiced", True) else np.zeros(n_samp)
        fade = min(int(0.012 * SR), n_samp // 3)
        if fade > 1 and cue.get("voiced", True):
            v_env[:fade] *= np.linspace(0.15, 1.0, fade)
            v_env[-fade:] *= np.linspace(1.0, 0.20, fade)
        seg_v.append(v_env)
        seg_fric.append(np.full(n_samp, float(cue.get("fricativeMix", 0.0))))

        plos = np.zeros(n_samp)
        p_ms = float(cue.get("plosiveBurstMs", 0))
        if p_ms > 0:
            pn = min(n_samp, int((p_ms / 1000.0) * SR))
            if pn > 4:
                plos[:pn] = rng.standard_normal(pn) * np.exp(-np.linspace(0, 4.0, pn)) * 0.42
        seg_plos.append(plos)

    # Pad 180ms tail for natural helmet/stone reverb decay
    tail_n = int(0.18 * SR)
    f0 = np.concatenate(seg_f0 + [np.full(tail_n, prof["f0BaseHz"])])
    f1 = np.concatenate(seg_f1 + [np.full(tail_n, 500.0)])
    f2 = np.concatenate(seg_f2 + [np.full(tail_n, 1500.0)])
    f3 = np.concatenate(seg_f3 + [np.full(tail_n, 2500.0)])
    f4 = np.concatenate(seg_f4 + [np.full(tail_n, 3400.0)])
    voiced = np.concatenate(seg_v + [np.zeros(tail_n)])
    fric_mix = np.concatenate(seg_fric + [np.zeros(tail_n)])
    plosive = np.concatenate(seg_plos + [np.zeros(tail_n)])

    # Smooth formant trajectories (18ms boxcar) so vocal tract articulates fluidly
    win = np.ones(int(0.018 * SR)) / int(0.018 * SR)
    f1 = np.convolve(f1, win, mode="same")
    f2 = np.convolve(f2, win, mode="same")
    f3 = np.convolve(f3, win, mode="same")
    f4 = np.convolve(f4, win, mode="same")

    source = rosenberg_glottal_source(f0, voiced, float(prof.get("breathiness", 0.08)), rng)

    # Time-varying 4-formant cascade filter in 8ms blocks with continuous filter state (zi)
    hop = 352
    vocal = np.zeros_like(source)
    z1 = np.zeros(2)
    z2 = np.zeros(2)
    z3 = np.zeros(2)
    z4 = np.zeros(2)
    bws = [85.0, 115.0, 165.0, 240.0]

    for i0 in range(0, len(source), hop):
        i1 = min(len(source), i0 + hop)
        mid = (i0 + i1) // 2
        b1, a1 = resonator_coeffs(f1[mid], bws[0])
        b2, a2 = resonator_coeffs(f2[mid], bws[1])
        b3, a3 = resonator_coeffs(f3[mid], bws[2])
        b4, a4 = resonator_coeffs(f4[mid], bws[3])

        s_seg = source[i0:i1]
        s_seg, z1 = signal.lfilter(b1, a1, s_seg, zi=z1)
        s_seg, z2 = signal.lfilter(b2, a2, s_seg, zi=z2)
        s_seg, z3 = signal.lfilter(b3, a3, s_seg, zi=z3)
        s_seg, z4 = signal.lfilter(b4, a4, s_seg, zi=z4)
        vocal[i0:i1] = s_seg

    # Add sibilant fricatives (2.6-6.8 kHz) & plosive bursts
    b_fr, a_fr = signal.butter(2, [2600.0 / (SR * 0.5), 6800.0 / (SR * 0.5)], btype="band")
    fric_sig = signal.lfilter(b_fr, a_fr, rng.standard_normal(len(source))) * fric_mix * 0.55
    speech = vocal + fric_sig + plosive

    # Character Helmet Cavity Resonance (gives knights & Raidriar authentic armored visor weight!)
    helm_hz = float(prof.get("helmResonanceHz", 1200.0))
    helm_db = float(prof.get("helmResonanceGainDb", 3.5))
    if helm_db > 0:
        bh, ah = signal.iirpeak(helm_hz, 3.2, fs=SR)
        speech = speech + (10.0 ** (helm_db / 20.0) - 1.0) * 0.45 * signal.lfilter(bh, ah, speech)

    # Subtle Deathless / Zero Mech ring-modulation overtone
    ring_hz = float(prof.get("ringModHz", 0.0))
    if ring_hz > 0:
        t_all = np.arange(len(speech)) / SR
        mod_mix = 0.42 if ring_hz >= 80 else 0.16
        speech = speech * (1.0 - mod_mix) + (speech * np.cos(2 * np.pi * ring_hz * t_all)) * mod_mix

    stereo = apply_space_reverb(speech, prof.get("reverbPreset", "citadel_stone"))
    stereo = stereo - np.mean(stereo, axis=0, keepdims=True)
    mx = np.max(np.abs(stereo)) + 1e-9
    stereo = np.tanh((stereo / mx) * 1.3) / np.tanh(1.3)
    stereo = (stereo * (10.0 ** (-1.8 / 20.0) / (np.max(np.abs(stereo)) + 1e-9))).astype(np.float32)

    line_id = line_spec["id"]
    wav_path = os.path.join(TMP_DIR, f"{line_id}.wav")
    m4a_path = os.path.join(OUT_DIR, f"{line_id}.m4a")
    sf.write(wav_path, stereo, SR, subtype="PCM_16")
    subprocess.run(
        [FFMPEG, "-y", "-loglevel", "error", "-i", wav_path, "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", m4a_path],
        check=True,
    )
    os.remove(wav_path)
    return line_id


def main():
    with open(JSON_PATH, "r", encoding="utf-8") as f:
        data = json.load(f)
    profiles = data["voiceProfiles"]
    lines = list(data["voiceLines"].values())

    with ThreadPoolExecutor(max_workers=8) as pool:
        done = list(pool.map(lambda p: synthesize_line(p[0], p[1], profiles), enumerate(lines)))
    print(f"Synthesized all {len(done)} spoken Pangean Klatt voiceover .m4a files in {OUT_DIR}")


if __name__ == "__main__":
    main()
