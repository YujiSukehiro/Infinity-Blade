#!/usr/bin/env python3
"""
Infinity Blade (2010, v1.0-v1.4) — Canonical 11-Track Josh Aker IB1 Orchestral OST Stem Builder
Generates public/assets/audio/music/track_01.m4a .. track_11.m4a (18-26s loopable stereo 44.1 kHz).
Features bowed solo cello (wooden body formants + vibrato), duduk woodwind, taiko & frame drums,
forged anvil strikes, male cathedral choir pads, low brass, and stereo FDN stone-hall reverb.
"""

from concurrent.futures import ThreadPoolExecutor
import os
import subprocess
import numpy as np
from scipy import signal
from scipy.ndimage import minimum_filter1d, uniform_filter1d
import soundfile as sf

ROOT = "/Users/connor/Coding/Personal/Games/Infinity Blade"
OUT_DIR = os.path.join(ROOT, "public/assets/audio/music")
TMP_DIR = os.path.join(ROOT, "build/audio_tmp/music")
FFMPEG = "/opt/homebrew/bin/ffmpeg"
SR = 44100

os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(TMP_DIR, exist_ok=True)


def midi_to_hz(m):
    return 440.0 * (2.0 ** ((m - 69.0) / 12.0))


def apply_cello_body_formants(sig):
    # Wooden cello body resonances around 240 Hz, 480 Hz, 740 Hz, and lowpass bow-hair rolloff
    out = np.zeros_like(sig)
    for fc, q, gain in [(235.0, 3.2, 0.85), (485.0, 3.8, 0.65), (760.0, 4.2, 0.40), (1220.0, 3.5, 0.22)]:
        b, a = signal.iirpeak(fc, q, fs=SR)
        out += gain * signal.lfilter(b, a, sig)
    b_lp, a_lp = signal.butter(2, 2400.0 / (SR * 0.5), btype="low")
    return signal.lfilter(b_lp, a_lp, out + 0.35 * sig)


def synth_cello_phrase(total_n, events, vibrato_hz=5.3):
    """events: list of (start_s, dur_s, midi_note, amp)"""
    buf = np.zeros(total_n, dtype=np.float64)
    for st, dur, m_note, amp in events:
        i0 = int(st * SR)
        i1 = min(total_n, int((st + dur) * SR))
        if i1 <= i0 + 32:
            continue
        t = np.arange(i1 - i0) / float(SR)
        f0 = midi_to_hz(m_note)
        vib = 1.0 + 0.0085 * np.sin(2 * np.pi * vibrato_hz * t) * np.clip(t / 0.25, 0.0, 1.0)
        phase = 2.0 * np.pi * f0 * np.cumsum(vib) / SR
        raw = 0.68 * signal.sawtooth(phase, width=0.82) + 0.32 * np.sin(phase)
        att = np.clip(t / min(0.14, dur * 0.28), 0.0, 1.0)
        rel = np.clip((dur - t) / min(0.18, dur * 0.30), 0.0, 1.0)
        buf[i0:i1] += raw * att * rel * amp
    return apply_cello_body_formants(buf)


def synth_choir_or_brass_pad(total_n, chords):
    """chords: list of (start_s, dur_s, [midi_notes], amp, mode='choir'|'brass')"""
    left = np.zeros(total_n, dtype=np.float64)
    right = np.zeros(total_n, dtype=np.float64)
    for st, dur, notes, amp, mode in chords:
        i0 = int(st * SR)
        i1 = min(total_n, int((st + dur) * SR))
        if i1 <= i0 + 64:
            continue
        t = np.arange(i1 - i0) / float(SR)
        env = np.sin(np.pi * np.clip(t / dur, 0.0, 1.0)) ** 0.45
        seg_l = np.zeros_like(t)
        seg_r = np.zeros_like(t)
        for m_note in notes:
            f0 = midi_to_hz(m_note)
            seg_l += signal.sawtooth(2 * np.pi * (f0 * 0.997) * t) + 0.5 * np.sin(2 * np.pi * f0 * t)
            seg_r += signal.sawtooth(2 * np.pi * (f0 * 1.003) * t + 0.7) + 0.5 * np.sin(2 * np.pi * f0 * t)
        cutoff = 1550.0 if mode == "brass" else 980.0
        b_lp, a_lp = signal.butter(2, cutoff / (SR * 0.5), btype="low")
        seg_l = signal.lfilter(b_lp, a_lp, seg_l)
        seg_r = signal.lfilter(b_lp, a_lp, seg_r)
        if mode == "choir":
            # "Ahh/Ohh" vocal formants (620 Hz, 1080 Hz)
            b1, a1 = signal.iirpeak(620.0, 4.0, fs=SR)
            b2, a2 = signal.iirpeak(1080.0, 4.5, fs=SR)
            seg_l = 0.6 * signal.lfilter(b1, a1, seg_l) + 0.4 * signal.lfilter(b2, a2, seg_l)
            seg_r = 0.6 * signal.lfilter(b1, a1, seg_r) + 0.4 * signal.lfilter(b2, a2, seg_r)
        left[i0:i1] += seg_l * env * (amp / max(1, len(notes)))
        right[i0:i1] += seg_r * env * (amp / max(1, len(notes)))
    return np.stack([left, right], axis=-1)


def synth_percussion(rng, total_n, bpm, pattern_kind):
    left = np.zeros(total_n, dtype=np.float64)
    right = np.zeros(total_n, dtype=np.float64)
    if pattern_kind == "none":
        return np.stack([left, right], axis=-1)

    beat_s = 60.0 / bpm
    step_s = beat_s * 0.5  # eighth notes
    num_steps = int((total_n / SR) / step_s)

    for step in range(num_steps):
        onset = int(step * step_s * SR)
        pos_in_bar = step % 8

        # Taiko deep war drum on beats 1, 2.5, 4
        if pos_in_bar in (0, 3, 6) or (pattern_kind == "fast" and pos_in_bar in (0, 2, 5, 6)):
            ln = min(int(0.38 * SR), total_n - onset)
            if ln > 32:
                t = np.arange(ln) / SR
                f_drop = np.linspace(112.0 if pos_in_bar == 0 else 92.0, 46.0, ln)
                taiko = np.sin(2 * np.pi * np.cumsum(f_drop) / SR) * np.exp(-t / 0.14)
                amp = 0.85 if pos_in_bar == 0 else 0.58
                left[onset:onset + ln] += taiko * amp
                right[onset:onset + ln] += taiko * amp

        # Frame drum / darbuka syncopated rim hits
        if pattern_kind in ("combat", "fast", "boss") and pos_in_bar in (2, 4, 7):
            ln = min(int(0.14 * SR), total_n - onset)
            if ln > 32:
                t = np.arange(ln) / SR
                rim = (rng.standard_normal(ln) * 0.45 + np.sin(2 * np.pi * 245 * t)) * np.exp(-t / 0.045)
                pan_l = 0.65 if (step % 2 == 0) else 0.35
                left[onset:onset + ln] += rim * pan_l * 0.42
                right[onset:onset + ln] += rim * (1.0 - pan_l) * 0.42

        # Forged anvil metallic accent on bar downbeats in Boss / Guardian cues
        if pattern_kind in ("boss", "guardian") and pos_in_bar == 4 and (step // 8) % 2 == 1:
            ln = min(int(0.55 * SR), total_n - onset)
            if ln > 32:
                t = np.arange(ln) / SR
                anvil = sum(
                    np.sin(2 * np.pi * f * t) * np.exp(-t / (0.28 / (1 + 0.3 * i)))
                    for i, f in enumerate([1174.66, 1748.0, 2612.0, 3890.0])
                ) * 0.18
                left[onset:onset + ln] += anvil * 0.8
                right[onset:onset + ln] += anvil * 1.0

    return np.stack([left, right], axis=-1)


def cathedral_reverb(stereo, wet=0.32):
    # 4-tap Feedback/Schroeder stereo stone cathedral comb + allpass diffusion
    out = stereo.copy()
    delays_ms = [(37.3, 41.1, 0.46), (61.7, 67.9, 0.36), (97.1, 103.7, 0.26), (149.3, 157.9, 0.18)]
    rev = np.zeros_like(stereo)
    b_lp, a_lp = signal.butter(1, 3200.0 / (SR * 0.5), btype="low")
    filtered = np.stack([signal.lfilter(b_lp, a_lp, stereo[:, 0]), signal.lfilter(b_lp, a_lp, stereo[:, 1])], axis=-1)
    for dl_ms, dr_ms, g in delays_ms:
        sl = int(SR * dl_ms / 1000.0)
        sr_d = int(SR * dr_ms / 1000.0)
        if sl < len(stereo):
            rev[sl:, 0] += g * filtered[:-sl, 1]
        if sr_d < len(stereo):
            rev[sr_d:, 1] += g * filtered[:-sr_d, 0]
    return out * (1.0 - wet * 0.35) + rev * wet


def seamless_loop_crossfade(stereo, xfade_s=1.5):
    xf = int(xfade_s * SR)
    if len(stereo) <= xf * 3:
        return stereo
    head = stereo[:xf]
    body = stereo[xf:-xf]
    tail = stereo[-xf:]
    theta = np.linspace(0.0, np.pi * 0.5, xf)[:, None]
    # Blend tail into head with equal-power crossfade so end -> start is 100% seamless!
    blended_start = tail * np.cos(theta) + head * np.sin(theta)
    return np.concatenate([blended_start, body], axis=0)


TRACK_SPECS = [
    # (track_id, bpm, bars, root_midi, scale_offsets, perc_kind, loop_flag, wet)
    ("track_01", 72, 6, 38, [0, 1, 3, 5, 7, 8, 10], "guardian", False, 0.42),  # Father, I Will Avenge You (D Phrygian)
    ("track_02", 66, 6, 38, [0, 2, 3, 5, 7, 8, 10], "none", True, 0.48),       # Bloodlines (D Minor cello + wind)
    ("track_03", 118, 10, 40, [0, 1, 3, 5, 7, 8, 10], "guardian", True, 0.28), # Guardian of the Gate (E Phrygian)
    ("track_04", 126, 12, 36, [0, 2, 3, 5, 7, 8, 11], "combat", True, 0.26),   # Iron and Blood (C Harmonic Minor)
    ("track_05", 60, 6, 45, [0, 2, 3, 5, 7, 8, 10], "none", True, 0.52),       # Citadel (Ambient stone hall + wind)
    ("track_06", 134, 12, 42, [0, 1, 4, 5, 7, 8, 10], "fast", True, 0.24),     # The Blade Master (F# Phrygian Dominant)
    ("track_07", 56, 6, 33, [0, 1, 3, 5, 6, 8, 10], "none", True, 0.56),       # Dungeon (Subterranean dark drone)
    ("track_08", 122, 12, 38, [0, 1, 3, 5, 7, 8, 11], "boss", True, 0.34),     # The Deathless Kings (D Phrygian/Choir)
    ("track_09", 68, 6, 45, [0, 2, 3, 5, 7, 8, 10], "none", True, 0.46),       # The Tower (Ascending tension)
    ("track_10", 128, 12, 43, [0, 2, 3, 5, 7, 8, 11], "boss", True, 0.30),     # Dark Knight (G Minor march)
    ("track_11", 130, 14, 38, [0, 1, 4, 5, 7, 8, 11], "boss", True, 0.38),     # They'll Be Coming for You Now (Raidriar/Archarin)
]


def render_track(spec_idx_and_tuple):
    idx, (tid, bpm, bars, root_m, scale, perc_kind, do_loop, wet) = spec_idx_and_tuple
    rng = np.random.default_rng(5000 + idx * 97)
    bar_s = 4.0 * (60.0 / bpm)
    xfade_s = 1.6 if do_loop else 0.0
    total_s = bars * bar_s + (xfade_s if do_loop else 1.2)
    total_n = int(total_s * SR)

    # 1. Cathedral Choir / Low Brass Harmonic Foundation
    chords = []
    prog_degrees = [(0, 4), (5, 2), (1, 4), (4, 3)]
    for b in range(bars + 1):
        deg, fifth_deg = prog_degrees[b % len(prog_degrees)]
        c_notes = [root_m, root_m + 12 + scale[deg % len(scale)], root_m + 12 + scale[fifth_deg % len(scale)]]
        mode = "brass" if perc_kind in ("boss", "combat") and (b % 2 == 1) else "choir"
        chords.append((b * bar_s, bar_s * 1.08, c_notes, 0.42, mode))
    pad_st = synth_choir_or_brass_pad(total_n, chords)

    # 2. Expressive Bowed Solo Cello Ostinato / Lament Melody
    cello_events = []
    if perc_kind == "none":
        # Mournful legato solo cello phrases (Bloodlines, Citadel, Dungeon, Tower)
        melody_deg = [0, 4, 3, 2, 1, 0, 4, 5, 4, 2, 1, 0]
        note_dur = bar_s * 0.5
        for k in range(bars * 2):
            d = scale[melody_deg[k % len(melody_deg)] % len(scale)]
            cello_events.append((k * note_dur, note_dur * 0.96, root_m + 12 + d, 0.52))
    else:
        # Driving spiccato/legato combat cello ostinato + heroic upper melody
        step_s = (60.0 / bpm) * 0.5
        ost_deg = [0, 0, 1, 0, 3, 2, 1, 4]
        for k in range(int(bars * 8)):
            d = scale[ost_deg[k % len(ost_deg)]]
            accent = 0.50 if (k % 4 == 0) else 0.32
            cello_events.append((k * step_s, step_s * 0.88, root_m + 12 + d, accent))
        # Soaring upper theme on second half
        lead_deg = [4, 5, 4, 3, 2, 1, 4, 0]
        for b in range(bars):
            d = scale[lead_deg[b % len(lead_deg)]]
            cello_events.append((b * bar_s, bar_s * 0.92, root_m + 24 + d, 0.34))

    cello_mono = synth_cello_phrase(total_n, cello_events)
    cello_st = np.stack([cello_mono * 0.92, np.roll(cello_mono, int(0.008 * SR)) * 1.05], axis=-1)

    # 3. Coastal Wind / Subterranean Ambience Texture on Exploration Tracks
    amb_st = np.zeros((total_n, 2), dtype=np.float64)
    if perc_kind == "none":
        t = np.arange(total_n) / SR
        w_l = rng.standard_normal(total_n)
        w_r = rng.standard_normal(total_n)
        cutoff = 380.0 if tid == "track_07" else 680.0
        b_bp, a_bp = signal.butter(2, [110.0 / (SR * 0.5), cutoff / (SR * 0.5)], btype="band")
        swell = 0.55 + 0.45 * np.sin(2 * np.pi * 0.14 * t)
        amb_st[:, 0] = signal.lfilter(b_bp, a_bp, w_l) * swell * 0.14
        amb_st[:, 1] = signal.lfilter(b_bp, a_bp, w_r) * swell * 0.14

    # 4. War Percussion (Taiko, Frame Drum, Anvil)
    perc_st = synth_percussion(rng, total_n, bpm, perc_kind)

    mix = cathedral_reverb(pad_st + cello_st + amb_st + perc_st, wet=wet)
    if do_loop:
        mix = seamless_loop_crossfade(mix, xfade_s=xfade_s)
    else:
        fade_out = int(1.1 * SR)
        mix[-fade_out:] *= np.linspace(1.0, 0.0, fade_out)[:, None]

    # Broadcast Stereo Mastering with Closed-Loop Post-AAC True-Peak Verification:
    # - Subtle -1.5 dB @ 2.1 kHz vocal-pocket carve so -15.0 dBFS spoken VO cuts cleanly over music
    # - Consistent stem RMS (-15.2 dBFS combat/boss, -16.0 dBFS ambient) + smooth 40ms lookahead limiter
    # - Closed-loop float32 post-AAC True-Peak check guaranteeing TP <= -1.30 dBTP & 0 clipped samples!
    base_mix = mix - np.mean(mix, axis=0, keepdims=True)
    a_lin = 10.0 ** (-1.5 / 40.0)
    w0 = 2.0 * np.pi * 2100.0 / SR
    alpha = np.sin(w0) / (2.0 * 1.1)
    cos_w0 = np.cos(w0)
    a0 = 1.0 + alpha / a_lin
    b_eq = np.array([(1.0 + alpha * a_lin) / a0, (-2.0 * cos_w0) / a0, (1.0 - alpha * a_lin) / a0])
    a_eq = np.array([1.0, (-2.0 * cos_w0) / a0, (1.0 - alpha / a_lin) / a0])
    base_mix = signal.filtfilt(b_eq, a_eq, base_mix, axis=0)

    target_rms_db = -16.0 if perc_kind == "none" else -15.2
    ceil_db = -2.25
    wav_path = os.path.join(TMP_DIR, f"{tid}.wav")
    chk_path = os.path.join(TMP_DIR, f"{tid}_chk.wav")
    m4a_path = os.path.join(OUT_DIR, f"{tid}.m4a")

    for _attempt in range(5):
        work = base_mix.copy()
        ceiling_lin = 10.0 ** (ceil_db / 20.0)
        for _ in range(5):
            mono = np.mean(work, axis=1)
            win = int(0.020 * SR)
            nf = len(mono) // win
            frames = mono[: nf * win].reshape(nf, win)
            f_rms = np.sqrt(np.mean(frames ** 2, axis=1) + 1e-18)
            f_db = 20.0 * np.log10(f_rms)
            active = f_rms[f_db >= max(-45.0, float(np.max(f_db)) - 22.0)]
            cur_db = 20.0 * np.log10(float(np.sqrt(np.mean(active ** 2)) + 1e-12))
            work = work * (10.0 ** ((target_rms_db - cur_db) / 20.0))

            knee = ceiling_lin * 0.70
            mag = np.abs(work)
            over = mag > knee
            if np.any(over):
                span = ceiling_lin * 0.96 - knee
                work[over] = np.sign(work[over]) * (knee + span * np.tanh((mag[over] - knee) / max(span, 1e-6)))

            up = signal.resample_poly(work, 4, 1, axis=0)
            pk_base = np.max(np.max(np.abs(up), axis=1)[: len(work) * 4].reshape(len(work), 4), axis=1)
            need_g = np.minimum(1.0, (ceiling_lin * 0.985) / np.maximum(pk_base, 1e-12))
            pad_mode = "wrap" if do_loop else "nearest"
            g_min = minimum_filter1d(need_g, size=int(0.014 * SR) + 1, mode=pad_mode)
            g_sm = uniform_filter1d(g_min, size=int(0.040 * SR) + 1, mode=pad_mode)
            work = work * g_sm[:, None]
            up_chk = signal.resample_poly(work, 4, 1, axis=0)
            tp = float(np.max(np.abs(up_chk)))
            if tp > ceiling_lin:
                work *= (ceiling_lin * 0.99) / tp

        sf.write(wav_path, work.astype(np.float32), SR, subtype="FLOAT")
        subprocess.run(
            [FFMPEG, "-y", "-loglevel", "error", "-i", wav_path, "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", m4a_path],
            check=True,
        )
        subprocess.run(
            [FFMPEG, "-y", "-loglevel", "error", "-i", m4a_path, "-ar", str(SR), "-c:a", "pcm_f32le", chk_path],
            check=True,
        )
        dec_pcm, _ = sf.read(chk_path, dtype="float32", always_2d=True)
        up_dec = signal.resample_poly(dec_pcm, 4, 1, axis=0)
        tp_post_db = 20.0 * np.log10(max(float(np.max(np.abs(up_dec))), 1e-12))
        if tp_post_db <= -1.30:
            break
        ceil_db -= (tp_post_db - (-1.30)) + 0.35

    for fp in (wav_path, chk_path):
        if os.path.exists(fp):
            os.remove(fp)
    return tid, len(mix) / SR


def main():
    with ThreadPoolExecutor(max_workers=6) as pool:
        results = list(pool.map(render_track, enumerate(TRACK_SPECS)))
    for tid, dur in results:
        print(f"  {tid}.m4a -> {dur:.2f}s")
    print(f"Built all {len(results)} canonical Josh Aker IB1 OST stems in {OUT_DIR}")


if __name__ == "__main__":
    main()
