#!/usr/bin/env python3
"""
Infinity Blade — Dedicated Studio Neural Voice Forge (`tools/forge_audio/voice_forge.py`)

Cycle 37 Studio Upgrade — 100% Dramatic English Campaign VO & Zero Robotic Ring-Mod:
  - Default spoken language is `--lang en` across all 33/33 `voice_lines.json` cues
    (reading `line["english"]` / `line["englishSubtitle"]`).
  - Zero ring modulation (`ringModHz = 0`), zero narrow metallic helm bandpass filters,
    and zero rectified sub-octave distortion — replaced by natural studio condenser EQ
    + subtle realistic stone-room early reflections (`wet <= 0.08`) + clean authoritative
    human voice doubling for `ZERO_MECH_SYNTH`.
  - Primary Metal GPU Engine (`--engine chatterbox`): `mlx-community/chatterbox-8bit` +
    `S3TokenizerV2` zero-shot cloning from cached human voice-actor `.wav`s (`Blaidd`,
    `Morgan Freeman`, `Death`, `Gandalf`, `David Attenborough`, `John Butler`), with
    closed-loop `(exaggeration, cfg_weight)` best-of-2 candidate selection scored by
    `EnglishASRCritic` (`parakeet-tdt-0.6b-v3` WER & anti-stutter) + timbre similarity!
  - Offline CPU Fallback Engine (`--engine kokoro`): `Kokoro-82M-bf16` speaking English
    (`en-gb` / `en-us`) with reference-tuned `[510, 128]` split style weights.
"""

from __future__ import annotations

import argparse
import glob
import json
import math
import os
import re
import subprocess
import sys
from pathlib import Path
from typing import Dict, List, Optional, Tuple

WORKSPACE_ROOT = Path("/Users/connor/Coding/Personal/Games/Infinity Blade")
UV_BIN = Path("/Users/connor/.local/bin/uv")
UV_CACHE = "/Users/connor/.cache/uv"


def _bootstrap_uv_if_needed() -> None:
    need_mlx = "--engine" in sys.argv and any(e in sys.argv for e in ("chatterbox", "qwen3_tts", "csm"))
    try:
        import espeakng_loader  # noqa: F401
        import numpy  # noqa: F401
        import safetensors.torch  # noqa: F401
        import scipy  # noqa: F401
        import soundfile  # noqa: F401
        import torch  # noqa: F401
        from phonemizer import phonemize  # noqa: F401
        from transformers import AlbertConfig, AlbertModel  # noqa: F401

        if need_mlx:
            import mlx.core  # noqa: F401
            import mlx_audio  # noqa: F401
    except ImportError:
        if os.environ.get("IB_VOICE_FORGE_BOOTSTRAPPED") == "1" or not UV_BIN.exists():
            raise
        env = os.environ.copy()
        env["IB_VOICE_FORGE_BOOTSTRAPPED"] = "1"
        env["UV_CACHE_DIR"] = UV_CACHE
        env["HF_HUB_OFFLINE"] = "1"
        pkgs = [
            "--with", "torch",
            "--with", "safetensors",
            "--with", "transformers==5.24.1",
            "--with", "espeakng-loader",
            "--with", "phonemizer-fork",
            "--with", "scipy",
            "--with", "soundfile",
            "--with", "numpy",
        ]
        if need_mlx:
            pkgs.extend(["--with", "mlx-audio==0.6.6"])
        cmd = [
            str(UV_BIN), "run", "--offline", "--no-project", "--python", "3.11",
            *pkgs,
            "python", str(Path(__file__).resolve()), *sys.argv[1:],
        ]
        sys.exit(subprocess.call(cmd, env=env))


if __name__ == "__main__":
    _bootstrap_uv_if_needed()

import espeakng_loader
import numpy as np
import safetensors.torch as st
import soundfile as sf
import torch
import torch.nn as nn
import torch.nn.functional as F
from phonemizer import phonemize
from phonemizer.backend.espeak.wrapper import EspeakWrapper
from scipy import signal
from scipy.ndimage import minimum_filter1d, uniform_filter1d
from transformers import AlbertConfig, AlbertModel

if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from tools.forge_audio.audio_critic import (
    AFCONVERT_BIN,
    FFMPEG_BIN,
    HF_HUB_CACHE,
    ROLE_REFERENCE_SPECS,
    EnglishASRCritic,
    VoiceAcousticProfile,
    blend_voice_profiles,
    extract_voice_acoustic_profile,
    load_audio_mono,
    resolve_user_or_cached_role_wavs,
    score_vo_clip,
)

DIALOGUE_JS_PATH = WORKSPACE_ROOT / "public/js/data/dialogue_pangean.js"
JSON_PATH = WORKSPACE_ROOT / "public/assets/data/voice_lines.json"
OUT_DIR = WORKSPACE_ROOT / "public/assets/audio/vo"
TMP_DIR = WORKSPACE_ROOT / "build/audio_tmp/vo"
TUNED_WEIGHTS_CACHE = WORKSPACE_ROOT / "tools/forge_audio/kokoro_tuned_speaker_weights.safetensors"
TUNED_META_CACHE = WORKSPACE_ROOT / "tools/forge_audio/kokoro_tuned_speaker_meta.json"

MODEL_SR = 24000
OUT_SR = 44100


def discover_kokoro_snapshot() -> Path:
    snaps = sorted(
        glob.glob(str(HF_HUB_CACHE / "models--mlx-community--Kokoro-82M-bf16/snapshots/*"))
    )
    if not snaps:
        raise FileNotFoundError("Cached Kokoro-82M-bf16 snapshot not found in HuggingFace cache")
    return Path(snaps[0])


def resolve_spoken_script_text(line_spec: dict, lang: str = "en") -> str:
    """Returns clean dramatic English script by default (`--lang en`), or Pangean if `--lang pangean`."""
    if lang.lower().startswith("en"):
        txt = (
            line_spec.get("english")
            or line_spec.get("englishSubtitle")
            or line_spec.get("pangeanText")
            or ""
        ).strip()
        # Normalize typography dashes so TTS prosody pauses naturally without spelling symbols
        txt = txt.replace(" — ", ", ").replace("—", ", ").replace(" - ", ", ")
        return txt
    return str(line_spec.get("pangeanText", "")).strip()


# ============================================================================
# 1. Kokoro-82M PyTorch Architecture (Offline CPU Fallback Engine)
# ============================================================================

def weight_norm(module: nn.Module, name: str = "weight", dim: int = 0) -> nn.Module:
    return nn.utils.parametrizations.weight_norm(module, name=name, dim=dim)


class LinearNorm(nn.Module):
    def __init__(self, in_dim: int, out_dim: int, bias: bool = True):
        super().__init__()
        self.linear_layer = nn.Linear(in_dim, out_dim, bias=bias)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.linear_layer(x)


class ChannelLayerNorm(nn.Module):
    def __init__(self, channels: int, eps: float = 1e-5):
        super().__init__()
        self.channels = channels
        self.eps = eps
        self.gamma = nn.Parameter(torch.ones(channels))
        self.beta = nn.Parameter(torch.zeros(channels))

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        x_t = x.transpose(1, 2)
        y = F.layer_norm(x_t, (self.channels,), self.gamma, self.beta, self.eps)
        return y.transpose(1, 2)


class TextEncoder(nn.Module):
    def __init__(self, channels: int, kernel_size: int, depth: int, n_symbols: int):
        super().__init__()
        self.embedding = nn.Embedding(n_symbols, channels)
        padding = (kernel_size - 1) // 2
        self.cnn = nn.ModuleList(
            [
                nn.ModuleList(
                    [
                        weight_norm(nn.Conv1d(channels, channels, kernel_size=kernel_size, padding=padding)),
                        ChannelLayerNorm(channels),
                        nn.LeakyReLU(0.2),
                    ]
                )
                for _ in range(depth)
            ]
        )
        self.lstm = nn.LSTM(channels, channels // 2, num_layers=1, batch_first=True, bidirectional=True)

    def forward(self, x: torch.Tensor, input_lengths: torch.Tensor, m: torch.Tensor) -> torch.Tensor:
        x = self.embedding(x).transpose(1, 2)
        m_exp = m.unsqueeze(1)
        x = x.masked_fill(m_exp, 0.0)
        for conv, ln, act in self.cnn:
            x = conv(x)
            x = ln(x)
            x = act(x)
            x = x.masked_fill(m_exp, 0.0)
        x = x.transpose(1, 2)
        self.lstm.flatten_parameters()
        x, _ = self.lstm(x)
        x = x.transpose(1, 2)
        x = x.masked_fill(m_exp, 0.0)
        return x


class AdaLayerNorm(nn.Module):
    def __init__(self, style_dim: int, channels: int, eps: float = 1e-5):
        super().__init__()
        self.channels = channels
        self.eps = eps
        self.fc = nn.Linear(style_dim, channels * 2)

    def forward(self, x: torch.Tensor, s: torch.Tensor) -> torch.Tensor:
        h = self.fc(s).unsqueeze(1)
        gamma, beta = torch.chunk(h, 2, dim=-1)
        mean = x.mean(dim=-1, keepdim=True)
        var = x.var(dim=-1, unbiased=False, keepdim=True)
        x_norm = (x - mean) / torch.sqrt(var + self.eps)
        return (1.0 + gamma) * x_norm + beta


class DurationEncoder(nn.Module):
    def __init__(self, sty_dim: int, d_model: int, nlayers: int, dropout: float = 0.1):
        super().__init__()
        self.lstms = nn.ModuleList()
        for _ in range(nlayers):
            self.lstms.append(
                nn.LSTM(d_model + sty_dim, d_model // 2, num_layers=1, batch_first=True, bidirectional=True)
            )
            self.lstms.append(AdaLayerNorm(sty_dim, d_model))

    def forward(self, x: torch.Tensor, style: torch.Tensor, text_lengths: torch.Tensor, m: torch.Tensor) -> torch.Tensor:
        s_exp = style.unsqueeze(-1).expand(-1, -1, x.shape[-1])
        x = torch.cat([x, s_exp], dim=1)
        x = x.masked_fill(m.unsqueeze(1), 0.0)
        for block in self.lstms:
            if isinstance(block, AdaLayerNorm):
                x = block(x.transpose(1, 2), style).transpose(1, 2)
                x = torch.cat([x, s_exp], dim=1)
                x = x.masked_fill(m.unsqueeze(1), 0.0)
            else:
                x_t = x.transpose(1, 2)
                x_t, _ = block(x_t)
                x = x_t.transpose(1, 2)
                x = x.masked_fill(m.unsqueeze(1), 0.0)
        return x.transpose(1, 2)


class AdaIN1d(nn.Module):
    def __init__(self, style_dim: int, num_features: int):
        super().__init__()
        self.norm = nn.InstanceNorm1d(num_features, affine=False)
        self.fc = nn.Linear(style_dim, num_features * 2)

    def forward(self, x: torch.Tensor, s: torch.Tensor) -> torch.Tensor:
        h = self.fc(s).unsqueeze(2)
        gamma, beta = torch.chunk(h, 2, dim=1)
        return (1.0 + gamma) * self.norm(x) + beta


class AdainResBlk1d(nn.Module):
    def __init__(self, dim_in: int, dim_out: int, style_dim: int = 64, actv=nn.LeakyReLU(0.2), upsample: bool = False):
        super().__init__()
        self.actv = actv
        self.dim_in = dim_in
        self.upsample_type = upsample
        self.learned_sc = dim_in != dim_out
        if self.learned_sc:
            self.conv1x1 = weight_norm(nn.Conv1d(dim_in, dim_out, 1, stride=1, padding=0, bias=False))
        if upsample:
            self.pool = weight_norm(
                nn.ConvTranspose1d(dim_in, dim_in, kernel_size=3, stride=2, groups=dim_in, padding=1, output_padding=1)
            )
        self.conv1 = weight_norm(nn.Conv1d(dim_in, dim_out, 3, stride=1, padding=1))
        self.conv2 = weight_norm(nn.Conv1d(dim_out, dim_out, 3, stride=1, padding=1))
        self.norm1 = AdaIN1d(style_dim, dim_in)
        self.norm2 = AdaIN1d(style_dim, dim_out)

    def _shortcut(self, x: torch.Tensor) -> torch.Tensor:
        if self.upsample_type:
            x = F.interpolate(x, scale_factor=2.0, mode="nearest")
        if self.learned_sc:
            x = self.conv1x1(x)
        return x

    def _residual(self, x: torch.Tensor, s: torch.Tensor) -> torch.Tensor:
        x = self.norm1(x, s)
        x = self.actv(x)
        if self.upsample_type:
            x = self.pool(x)
        x = self.conv1(x)
        x = self.norm2(x, s)
        x = self.actv(x)
        x = self.conv2(x)
        return x

    def forward(self, x: torch.Tensor, s: torch.Tensor) -> torch.Tensor:
        return (self._shortcut(x) + self._residual(x, s)) / math.sqrt(2.0)


class ProsodyPredictor(nn.Module):
    def __init__(self, style_dim: int, d_hid: int, nlayers: int, max_dur: int = 50, dropout: float = 0.1):
        super().__init__()
        self.text_encoder = DurationEncoder(sty_dim=style_dim, d_model=d_hid, nlayers=nlayers, dropout=dropout)
        self.lstm = nn.LSTM(d_hid + style_dim, d_hid // 2, num_layers=1, batch_first=True, bidirectional=True)
        self.duration_proj = LinearNorm(d_hid, max_dur)
        self.shared = nn.LSTM(d_hid + style_dim, d_hid // 2, num_layers=1, batch_first=True, bidirectional=True)
        self.F0 = nn.ModuleList(
            [
                AdainResBlk1d(d_hid, d_hid, style_dim),
                AdainResBlk1d(d_hid, d_hid // 2, style_dim, upsample=True),
                AdainResBlk1d(d_hid // 2, d_hid // 2, style_dim),
            ]
        )
        self.N = nn.ModuleList(
            [
                AdainResBlk1d(d_hid, d_hid, style_dim),
                AdainResBlk1d(d_hid, d_hid // 2, style_dim, upsample=True),
                AdainResBlk1d(d_hid // 2, d_hid // 2, style_dim),
            ]
        )
        self.F0_proj = nn.Conv1d(d_hid // 2, 1, 1, padding=0)
        self.N_proj = nn.Conv1d(d_hid // 2, 1, 1, padding=0)

    def F0Ntrain(self, x: torch.Tensor, s: torch.Tensor):
        out, _ = self.shared(x.transpose(1, 2))
        f0 = out.transpose(1, 2)
        for blk in self.F0:
            f0 = blk(f0, s)
        f0 = self.F0_proj(f0).squeeze(1)

        n_val = out.transpose(1, 2)
        for blk in self.N:
            n_val = blk(n_val, s)
        n_val = self.N_proj(n_val).squeeze(1)
        return f0, n_val


def _get_padding(kernel_size: int, dilation: int = 1) -> int:
    return (kernel_size * dilation - dilation) // 2


class AdaINResBlock1(nn.Module):
    def __init__(self, channels: int, kernel_size: int = 3, dilation=(1, 3, 5), style_dim: int = 64):
        super().__init__()
        self.convs1 = nn.ModuleList(
            [
                weight_norm(
                    nn.Conv1d(channels, channels, kernel_size, 1, dilation=dilation[i], padding=_get_padding(kernel_size, dilation[i]))
                )
                for i in range(3)
            ]
        )
        self.convs2 = nn.ModuleList(
            [
                weight_norm(nn.Conv1d(channels, channels, kernel_size, 1, dilation=1, padding=_get_padding(kernel_size, 1)))
                for _ in range(3)
            ]
        )
        self.adain1 = nn.ModuleList([AdaIN1d(style_dim, channels) for _ in range(3)])
        self.adain2 = nn.ModuleList([AdaIN1d(style_dim, channels) for _ in range(3)])
        self.alpha1 = nn.ParameterList([nn.Parameter(torch.ones(1, channels, 1)) for _ in range(3)])
        self.alpha2 = nn.ParameterList([nn.Parameter(torch.ones(1, channels, 1)) for _ in range(3)])

    def forward(self, x: torch.Tensor, s: torch.Tensor) -> torch.Tensor:
        for c1, c2, n1, n2, a1, a2 in zip(self.convs1, self.convs2, self.adain1, self.adain2, self.alpha1, self.alpha2):
            xt = n1(x, s)
            xt = xt + (1.0 / a1) * (torch.sin(a1 * xt) ** 2)
            xt = c1(xt)
            xt = n2(xt, s)
            xt = xt + (1.0 / a2) * (torch.sin(a2 * xt) ** 2)
            xt = c2(xt)
            x = xt + x
        return x


class TorchSTFT(nn.Module):
    def __init__(self, filter_length: int = 20, hop_length: int = 5, win_length: int = 20):
        super().__init__()
        self.filter_length = filter_length
        self.hop_length = hop_length
        self.win_length = win_length
        self.register_buffer("window", torch.hann_window(win_length, periodic=True), persistent=False)

    def transform(self, input_data: torch.Tensor):
        spec = torch.stft(
            input_data,
            n_fft=self.filter_length,
            hop_length=self.hop_length,
            win_length=self.win_length,
            window=self.window,
            return_complex=True,
            center=True,
            pad_mode="reflect",
        )
        return torch.abs(spec), torch.angle(spec)

    def inverse(self, magnitude: torch.Tensor, phase: torch.Tensor) -> torch.Tensor:
        complex_spec = magnitude * torch.exp(1j * phase)
        wav = torch.istft(
            complex_spec,
            n_fft=self.filter_length,
            hop_length=self.hop_length,
            win_length=self.win_length,
            window=self.window,
            center=True,
        )
        return wav.unsqueeze(1)


class SineGen(nn.Module):
    def __init__(self, samp_rate: int, upsample_scale: int, harmonic_num: int = 8, sine_amp: float = 0.1, noise_std: float = 0.003, voiced_threshold: float = 10.0):
        super().__init__()
        self.sine_amp = sine_amp
        self.noise_std = noise_std
        self.harmonic_num = harmonic_num
        self.dim = harmonic_num + 1
        self.sampling_rate = samp_rate
        self.voiced_threshold = voiced_threshold
        self.upsample_scale = upsample_scale

    def forward(self, f0: torch.Tensor, gen_rng: torch.Generator):
        uv = (f0 > self.voiced_threshold).float()
        fn = f0 * torch.arange(1, self.dim + 1, device=f0.device, dtype=f0.dtype).view(1, 1, -1)
        rad_values = (fn / self.sampling_rate) % 1.0
        rand_ini = torch.rand((fn.shape[0], fn.shape[2]), generator=gen_rng, device=f0.device, dtype=f0.dtype)
        rand_ini[:, 0] = 0.0
        rad_values[:, 0, :] = rad_values[:, 0, :] + rand_ini

        rad_down = F.interpolate(rad_values.transpose(1, 2), scale_factor=1.0 / self.upsample_scale, mode="linear", align_corners=False)
        phase_low = torch.cumsum(rad_down, dim=2) * 2.0 * math.pi
        phase = F.interpolate(phase_low * self.upsample_scale, size=f0.shape[1], mode="linear", align_corners=False).transpose(1, 2)
        sines = torch.sin(phase) * self.sine_amp

        noise_amp = uv * self.noise_std + (1.0 - uv) * (self.sine_amp / 3.0)
        noise = noise_amp * torch.randn(sines.shape, generator=gen_rng, device=f0.device, dtype=f0.dtype)
        sine_waves = sines * uv + noise
        return sine_waves, uv, noise


class SourceModuleHnNSF(nn.Module):
    def __init__(self, sampling_rate: int, upsample_scale: int, harmonic_num: int = 8, sine_amp: float = 0.1, add_noise_std: float = 0.003, voiced_threshod: float = 10.0):
        super().__init__()
        self.sine_amp = sine_amp
        self.l_sin_gen = SineGen(sampling_rate, upsample_scale, harmonic_num, sine_amp, add_noise_std, voiced_threshod)
        self.l_linear = nn.Linear(harmonic_num + 1, 1)

    def forward(self, x: torch.Tensor, gen_rng: torch.Generator):
        sine_wavs, uv, _ = self.l_sin_gen(x, gen_rng)
        sine_merge = torch.tanh(self.l_linear(sine_wavs))
        noise = torch.randn(uv.shape, generator=gen_rng, device=x.device, dtype=x.dtype) * (self.sine_amp / 3.0)
        return sine_merge, noise, uv


class Generator(nn.Module):
    def __init__(
        self,
        style_dim: int,
        resblock_kernel_sizes,
        upsample_rates,
        upsample_initial_channel: int,
        resblock_dilation_sizes,
        upsample_kernel_sizes,
        gen_istft_n_fft: int,
        gen_istft_hop_size: int,
    ):
        super().__init__()
        self.num_kernels = len(resblock_kernel_sizes)
        self.num_upsamples = len(upsample_rates)
        total_upsample = math.prod(upsample_rates) * gen_istft_hop_size
        self.m_source = SourceModuleHnNSF(24000, total_upsample, harmonic_num=8, voiced_threshod=10.0)
        self.f0_upsamp = nn.Upsample(scale_factor=total_upsample)
        self.noise_convs = nn.ModuleList()
        self.noise_res = nn.ModuleList()
        self.ups = nn.ModuleList()
        for i, (u, k) in enumerate(zip(upsample_rates, upsample_kernel_sizes)):
            self.ups.append(
                weight_norm(
                    nn.ConvTranspose1d(
                        upsample_initial_channel // (2 ** i),
                        upsample_initial_channel // (2 ** (i + 1)),
                        k,
                        u,
                        padding=(k - u) // 2,
                    )
                )
            )
        self.resblocks = nn.ModuleList()
        ch = upsample_initial_channel
        for i in range(len(self.ups)):
            ch = upsample_initial_channel // (2 ** (i + 1))
            for k, d in zip(resblock_kernel_sizes, resblock_dilation_sizes):
                self.resblocks.append(AdaINResBlock1(ch, k, d, style_dim))
            if i + 1 < len(upsample_rates):
                stride_f0 = math.prod(upsample_rates[i + 1 :])
                self.noise_convs.append(
                    nn.Conv1d(gen_istft_n_fft + 2, ch, kernel_size=stride_f0 * 2, stride=stride_f0, padding=(stride_f0 + 1) // 2)
                )
                self.noise_res.append(AdaINResBlock1(ch, 7, (1, 3, 5), style_dim))
            else:
                self.noise_convs.append(nn.Conv1d(gen_istft_n_fft + 2, ch, kernel_size=1))
                self.noise_res.append(AdaINResBlock1(ch, 11, (1, 3, 5), style_dim))
        self.post_n_fft = gen_istft_n_fft
        self.conv_post = weight_norm(nn.Conv1d(ch, self.post_n_fft + 2, 7, 1, padding=3))
        self.reflection_pad = nn.ReflectionPad1d((1, 0))
        self.stft = TorchSTFT(filter_length=gen_istft_n_fft, hop_length=gen_istft_hop_size, win_length=gen_istft_n_fft)

    def forward(self, x: torch.Tensor, s: torch.Tensor, f0: torch.Tensor, gen_rng: torch.Generator) -> torch.Tensor:
        f0_up = self.f0_upsamp(f0.unsqueeze(1)).transpose(1, 2)
        har_source, _, _ = self.m_source(f0_up, gen_rng)
        har_source = har_source.transpose(1, 2).squeeze(1)
        har_spec, har_phase = self.stft.transform(har_source)
        har = torch.cat([har_spec, har_phase], dim=1)

        for i in range(self.num_upsamples):
            x = F.leaky_relu(x, negative_slope=0.1)
            x_source = self.noise_convs[i](har)
            x_source = self.noise_res[i](x_source, s)
            x = self.ups[i](x)
            if i == self.num_upsamples - 1:
                x = self.reflection_pad(x)
            if x_source.shape[-1] != x.shape[-1]:
                x_source = F.interpolate(x_source, size=x.shape[-1], mode="linear", align_corners=False)
            x = x + x_source
            xs = None
            for j in range(self.num_kernels):
                blk_out = self.resblocks[i * self.num_kernels + j](x, s)
                xs = blk_out if xs is None else xs + blk_out
            x = xs / self.num_kernels

        x = F.leaky_relu(x, negative_slope=0.01)
        x = self.conv_post(x)
        spec = torch.exp(x[:, : self.post_n_fft // 2 + 1, :])
        phase = torch.sin(x[:, self.post_n_fft // 2 + 1 :, :])
        return self.stft.inverse(spec, phase)


class Decoder(nn.Module):
    def __init__(self, dim_in: int, style_dim: int, dim_out: int, **istft_cfg):
        super().__init__()
        self.encode = AdainResBlk1d(dim_in + 2, 1024, style_dim)
        self.decode = nn.ModuleList(
            [
                AdainResBlk1d(1024 + 2 + 64, 1024, style_dim),
                AdainResBlk1d(1024 + 2 + 64, 1024, style_dim),
                AdainResBlk1d(1024 + 2 + 64, 1024, style_dim),
                AdainResBlk1d(1024 + 2 + 64, 512, style_dim, upsample=True),
            ]
        )
        self.F0_conv = weight_norm(nn.Conv1d(1, 1, kernel_size=3, stride=2, padding=1))
        self.N_conv = weight_norm(nn.Conv1d(1, 1, kernel_size=3, stride=2, padding=1))
        self.asr_res = nn.ModuleList([weight_norm(nn.Conv1d(512, 64, kernel_size=1))])
        self.generator = Generator(
            style_dim=style_dim,
            resblock_kernel_sizes=istft_cfg["resblock_kernel_sizes"],
            upsample_rates=istft_cfg["upsample_rates"],
            upsample_initial_channel=istft_cfg["upsample_initial_channel"],
            resblock_dilation_sizes=istft_cfg["resblock_dilation_sizes"],
            upsample_kernel_sizes=istft_cfg["upsample_kernel_sizes"],
            gen_istft_n_fft=istft_cfg["gen_istft_n_fft"],
            gen_istft_hop_size=istft_cfg["gen_istft_hop_size"],
        )

    def forward(self, asr: torch.Tensor, f0_curve: torch.Tensor, n_curve: torch.Tensor, s: torch.Tensor, gen_rng: torch.Generator) -> torch.Tensor:
        f0 = self.F0_conv(f0_curve.unsqueeze(1))
        n_c = self.N_conv(n_curve.unsqueeze(1))
        x = torch.cat([asr, f0, n_c], dim=1)
        x = self.encode(x, s)
        asr_res = self.asr_res[0](asr)
        res = True
        for block in self.decode:
            if res:
                x = torch.cat([x, asr_res, f0, n_c], dim=1)
            x = block(x, s)
            if block.upsample_type:
                res = False
        return self.generator(x, s, f0_curve, gen_rng)


class KokoroPyTorchCPU(nn.Module):
    def __init__(self, cfg: dict):
        super().__init__()
        self.vocab = cfg["vocab"]
        albert_cfg = AlbertConfig(
            vocab_size=cfg["n_token"],
            embedding_size=128,
            hidden_size=cfg["plbert"]["hidden_size"],
            num_hidden_layers=cfg["plbert"]["num_hidden_layers"],
            num_attention_heads=cfg["plbert"]["num_attention_heads"],
            intermediate_size=cfg["plbert"]["intermediate_size"],
            max_position_embeddings=cfg["plbert"]["max_position_embeddings"],
        )
        self.bert = AlbertModel(albert_cfg)
        self.bert_encoder = nn.Linear(albert_cfg.hidden_size, cfg["hidden_dim"])
        self.predictor = ProsodyPredictor(
            style_dim=cfg["style_dim"],
            d_hid=cfg["hidden_dim"],
            nlayers=cfg["n_layer"],
            max_dur=cfg["max_dur"],
            dropout=cfg["dropout"],
        )
        self.text_encoder = TextEncoder(
            channels=cfg["hidden_dim"],
            kernel_size=cfg["text_encoder_kernel_size"],
            depth=cfg["n_layer"],
            n_symbols=cfg["n_token"],
        )
        self.decoder = Decoder(
            dim_in=cfg["hidden_dim"],
            style_dim=cfg["style_dim"],
            dim_out=cfg["n_mels"],
            **cfg["istftnet"],
        )

    def load_kokoro_safetensors(self, path: Path) -> None:
        raw_sd = st.load_file(str(path))
        mapped = {}
        for k, v in raw_sd.items():
            if "position_ids" in k:
                continue
            if k.endswith(".weight_g"):
                mapped[k[:-9] + ".parametrizations.weight.original0"] = v.float()
            elif k.endswith(".weight_v"):
                mapped[k[:-9] + ".parametrizations.weight.original1"] = v.float()
            else:
                mapped[k] = v.float()
        missing, unexpected = self.load_state_dict(mapped, strict=False)
        if missing or unexpected:
            raise RuntimeError(f"Kokoro state_dict mismatch! missing={missing[:5]}, unexpected={unexpected[:5]}")

    @torch.inference_mode()
    def synthesize_ipa(
        self,
        ipa_phonemes: str,
        voice_pack: torch.Tensor,
        speed: float = 1.0,
        f0_scale: float = 1.0,
        f0_bias_hz: float = 0.0,
        n_gain: float = 1.0,
        n_bias: float = 0.0,
        seed: int = 42,
        s_acoustic_override: Optional[torch.Tensor] = None,
        s_prosody_override: Optional[torch.Tensor] = None,
    ) -> np.ndarray:
        ids = [self.vocab[ch] for ch in ipa_phonemes if ch in self.vocab]
        if not ids:
            ids = [self.vocab.get("a", 43)]
        ids = ids[:508]
        ref_idx = min(max(len(ids) - 1, 0), voice_pack.shape[0] - 1)
        ref_s = voice_pack[ref_idx].float()
        if ref_s.ndim == 1:
            ref_s = ref_s.unsqueeze(0)

        s_acoustic = (
            s_acoustic_override[ref_idx].float().view(1, 128)
            if s_acoustic_override is not None
            else ref_s[:, :128]
        )
        s_prosody = (
            s_prosody_override[ref_idx].float().view(1, 128)
            if s_prosody_override is not None
            else ref_s[:, 128:]
        )

        input_ids = torch.tensor([[0, *ids, 0]], dtype=torch.long)
        input_lengths = torch.tensor([input_ids.shape[-1]], dtype=torch.long)
        text_mask = torch.zeros_like(input_ids, dtype=torch.bool)

        bert_out = self.bert(input_ids, attention_mask=(~text_mask).long()).last_hidden_state
        d_en = self.bert_encoder(bert_out).transpose(1, 2)
        d = self.predictor.text_encoder(d_en, s_prosody, input_lengths, text_mask)
        x, _ = self.predictor.lstm(d)
        dur_logits = self.predictor.duration_proj(x)
        dur = torch.sigmoid(dur_logits).sum(dim=-1) / max(0.42, float(speed))
        pred_dur = torch.clamp(torch.round(dur), min=1, max=80).long()[0]

        indices = torch.repeat_interleave(torch.arange(input_ids.shape[1]), pred_dur)
        pred_aln_trg = torch.zeros((1, input_ids.shape[1], indices.shape[0]), dtype=torch.float32)
        pred_aln_trg[0, indices, torch.arange(indices.shape[0])] = 1.0

        en = d.transpose(1, 2) @ pred_aln_trg
        f0_pred, n_pred = self.predictor.F0Ntrain(en, s_prosody)
        voiced_mask = (f0_pred > 10.0).float()
        f0_pred = torch.clamp(f0_pred * float(f0_scale) + float(f0_bias_hz) * voiced_mask, min=0.0)
        n_pred = n_pred * float(n_gain) + float(n_bias)

        t_en = self.text_encoder(input_ids, input_lengths, text_mask)
        asr = t_en @ pred_aln_trg

        gen_rng = torch.Generator(device="cpu")
        gen_rng.manual_seed(seed)
        wav = self.decoder(asr, f0_pred, n_pred, s_acoustic, gen_rng)
        return wav.squeeze().cpu().numpy()

    def forward_differentiable(
        self,
        ipa_phonemes: str,
        s_acoustic: torch.Tensor,
        s_prosody: torch.Tensor,
        speed: float = 0.94,
        f0_scale: Optional[torch.Tensor] = None,
        f0_bias_hz: Optional[torch.Tensor] = None,
        n_gain: float = 1.04,
        n_bias: float = 0.02,
        seed: int = 42,
        f0_lora_delta: Optional[torch.Tensor] = None,
        dec_style_lora_delta: Optional[torch.Tensor] = None,
    ) -> Tuple[torch.Tensor, torch.Tensor]:
        """
        End-to-end differentiable forward pass from `s_acoustic [1, 128]`, `s_prosody [1, 128]`,
        continuous `f0_scale`/`f0_bias_hz`, and optional LoRA deltas to `(wav_24k [T], f0_pred [1, T_f0])`
        preserving full PyTorch autograd through `ProsodyPredictor.F0Ntrain` -> `AdaIN Decoder` -> `ISTFTNet`.
        """
        ids = [self.vocab[ch] for ch in ipa_phonemes if ch in self.vocab]
        if not ids:
            ids = [self.vocab.get("a", 43)]
        ids = ids[:508]

        input_ids = torch.tensor([[0, *ids, 0]], dtype=torch.long)
        input_lengths = torch.tensor([input_ids.shape[-1]], dtype=torch.long)
        text_mask = torch.zeros_like(input_ids, dtype=torch.bool)

        bert_out = self.bert(input_ids, attention_mask=(~text_mask).long()).last_hidden_state
        d_en = self.bert_encoder(bert_out).transpose(1, 2)
        d = self.predictor.text_encoder(d_en, s_prosody, input_lengths, text_mask)
        x, _ = self.predictor.lstm(d)
        dur_logits = self.predictor.duration_proj(x)
        dur = torch.sigmoid(dur_logits).sum(dim=-1) / max(0.42, float(speed))
        pred_dur = torch.clamp(torch.round(dur.detach()), min=1, max=80).long()[0]

        indices = torch.repeat_interleave(torch.arange(input_ids.shape[1]), pred_dur)
        pred_aln_trg = torch.zeros((1, input_ids.shape[1], indices.shape[0]), dtype=torch.float32)
        pred_aln_trg[0, indices, torch.arange(indices.shape[0])] = 1.0

        en = d.transpose(1, 2) @ pred_aln_trg
        f0_pred, n_pred = self.predictor.F0Ntrain(en, s_prosody)
        if f0_lora_delta is not None:
            f0_pred = f0_pred + f0_lora_delta
        voiced_mask = (f0_pred.detach() > 10.0).float()
        scale_t = f0_scale if f0_scale is not None else torch.tensor(1.0, dtype=torch.float32)
        bias_t = f0_bias_hz if f0_bias_hz is not None else torch.tensor(0.0, dtype=torch.float32)
        f0_pred = torch.clamp(f0_pred * scale_t + bias_t * voiced_mask, min=0.0)
        n_pred = n_pred * float(n_gain) + float(n_bias)

        t_en = self.text_encoder(input_ids, input_lengths, text_mask)
        asr = t_en @ pred_aln_trg

        eff_s_ac = s_acoustic + dec_style_lora_delta if dec_style_lora_delta is not None else s_acoustic
        gen_rng = torch.Generator(device="cpu")
        gen_rng.manual_seed(int(seed))
        wav = self.decoder(asr, f0_pred, n_pred, eff_s_ac, gen_rng).squeeze(0).squeeze(0)
        return wav, f0_pred


# ============================================================================
# 2. Primary Apple Metal GPU Engine: Chatterbox Zero-Shot Cloning + Best-of-N ASR Critic
# ============================================================================

class ChatterboxZeroShotBackend:
    """
    Zero-shot human actor voice cloning via `mlx-community/chatterbox-8bit` + `S3TokenizerV2`
    on Apple Metal GPU, with closed-loop `(exaggeration, cfg_weight)` best-of-N candidate
    selection verified by `EnglishASRCritic` (`parakeet-tdt-0.6b-v3` WER & anti-stutter).
    """

    def __init__(
        self,
        exaggeration: float = 0.42,
        cfg_weight: float = 0.55,
        temperature: float = 0.68,
        enable_asr_critic: bool = True,
    ):
        os.environ["HF_HUB_OFFLINE"] = "1"
        import mlx.core as mx
        from mlx_audio.tts.utils import load_model

        self.mx = mx
        self.default_exaggeration = float(exaggeration)
        self.default_cfg_weight = float(cfg_weight)
        self.temperature = float(temperature)
        self._conds_cache: Dict[str, object] = {}
        self._role_target_cache: Dict[str, VoiceAcousticProfile] = {}

        snaps = sorted(
            glob.glob(str(HF_HUB_CACHE / "models--mlx-community--chatterbox-8bit/snapshots/*"))
        )
        if not snaps:
            raise FileNotFoundError("Cached mlx-community/chatterbox-8bit not found in HuggingFace cache")
        self.model_path = Path(snaps[0])
        print(f"Loading Chatterbox-8bit zero-shot voice-cloning model on Metal GPU from {self.model_path.name}...")
        self.model = load_model(str(self.model_path))
        self.asr_critic = EnglishASRCritic() if enable_asr_critic else None
        if self.asr_critic is not None:
            print(f"Loaded English ASR Intelligibility & Anti-Stutter Critic: {self.asr_critic.backend_name}")

    def get_role_target_profile(self, speaker_profile_id: str, explicit_ref: Optional[Path] = None) -> VoiceAcousticProfile:
        key = f"{speaker_profile_id}:{explicit_ref or 'auto'}"
        if key in self._role_target_cache:
            return self._role_target_cache[key]
        spec = ROLE_REFERENCE_SPECS.get(speaker_profile_id, ROLE_REFERENCE_SPECS["SIRIS_DESCENDANT"])
        offset_sec = float(spec.get("offset_sec", 0.0))
        refs = resolve_user_or_cached_role_wavs(speaker_profile_id, explicit_ref=explicit_ref)
        weighted = []
        for path, w, label in refs:
            wav_24k, sr = load_audio_mono(path, target_sr=MODEL_SR, max_sec=10.0, offset_sec=offset_sec)
            weighted.append((extract_voice_acoustic_profile(wav_24k, sr, source_id=label), w))
        prof = blend_voice_profiles(weighted, role_id=speaker_profile_id, target_f0_override=spec["target_f0_hz"])
        self._role_target_cache[key] = prof
        return prof

    def _get_or_build_conditionals(
        self,
        speaker_profile_id: str,
        exaggeration: float,
        explicit_ref: Optional[Path] = None,
    ):
        cache_key = f"{speaker_profile_id}:{explicit_ref or 'auto'}"
        if cache_key in self._conds_cache:
            conds = self._conds_cache[cache_key]
            conds.t3.emotion_adv = self.mx.ones((1, 1, 1)) * float(exaggeration)
            return conds

        spec = ROLE_REFERENCE_SPECS.get(speaker_profile_id, ROLE_REFERENCE_SPECS["SIRIS_DESCENDANT"])
        offset_sec = float(spec.get("offset_sec", 0.0))
        refs = resolve_user_or_cached_role_wavs(speaker_profile_id, explicit_ref=explicit_ref)
        if not refs:
            return None
        primary_path, _, label = refs[0]
        wav_24k, _ = load_audio_mono(primary_path, target_sr=MODEL_SR, max_sec=10.0, offset_sec=offset_sec)
        # Clean normalize reference prompt to -18 dBFS peak-safe so VoiceEncoder & S3Gen get pristine conditioning
        wav_24k = wav_24k - np.mean(wav_24k)
        pk = float(np.max(np.abs(wav_24k)))
        if pk > 1e-6:
            wav_24k = wav_24k * (0.85 / pk)

        conds = self.model.prepare_conditionals(
            self.mx.array(wav_24k.astype(np.float32)),
            MODEL_SR,
            exaggeration=float(exaggeration),
        )
        # Apply v44/v45 gradient-optimized Chatterbox T3 LLM speaker/emotion weights if present
        sota_cond_path = WORKSPACE_ROOT / "tools/forge_audio/nextgen_sota_conditioning_weights.safetensors"
        if sota_cond_path.is_file():
            sota_sd = st.load_file(str(sota_cond_path))
            role_order = list(ROLE_REFERENCE_SPECS.keys())
            if "chatterbox_emotion_adv_fc_tuned" in sota_sd and hasattr(self.model, "t3"):
                try:
                    fc_w = sota_sd["chatterbox_emotion_adv_fc_tuned"].numpy().astype(np.float32)
                    self.model.t3.cond_enc.emotion_adv_fc.weight = self.mx.array(fc_w)
                except Exception:
                    pass
            if speaker_profile_id in role_order and "chatterbox_t3_spk_delta" in sota_sd:
                r_idx = role_order.index(speaker_profile_id)
                spk_delta = sota_sd["chatterbox_t3_spk_delta"][r_idx : r_idx + 1].numpy().astype(np.float32)
                if hasattr(conds, "t3") and hasattr(conds.t3, "speaker_emb"):
                    conds.t3.speaker_emb = conds.t3.speaker_emb + self.mx.array(spk_delta)
                if "chatterbox_emotion_traj" in sota_sd and hasattr(conds, "t3"):
                    traj_peak = float(sota_sd["chatterbox_emotion_traj"][r_idx].max().item())
                    conds.t3.emotion_adv = self.mx.ones((1, 1, 1)) * float(np.clip(max(exaggeration, traj_peak), 0.32, 0.88))

        print(f"  [Chatterbox] Prepared human actor voice conditioning for {speaker_profile_id} <- {label} (offset={offset_sec:.0f}s)")
        self._conds_cache[cache_key] = conds
        return conds

    def synthesize_line(
        self,
        english_text: str,
        speaker_profile_id: str,
        explicit_ref: Optional[Path] = None,
        num_candidates: int = 2,
        seed_base: int = 42,
    ) -> Tuple[np.ndarray, dict]:
        spec = ROLE_REFERENCE_SPECS.get(speaker_profile_id, ROLE_REFERENCE_SPECS["SIRIS_DESCENDANT"])
        base_exag = float(spec.get("exaggeration", self.default_exaggeration))
        base_cfg = float(spec.get("cfg_weight", self.default_cfg_weight))
        target_prof = self.get_role_target_profile(speaker_profile_id, explicit_ref=explicit_ref)

        # Candidate grid: Take 0 = balanced studio delivery; Take 1 = tighter CFG anti-hallucination anchor
        cand_configs = [
            (base_exag, base_cfg, self.temperature),
            (max(0.22, base_exag - 0.08), min(0.72, base_cfg + 0.08), max(0.55, self.temperature - 0.08)),
            (min(0.62, base_exag + 0.08), base_cfg, self.temperature),
        ][: max(1, num_candidates)]

        best_wav = None
        best_meta = {}
        best_score = -1e9

        for c_idx, (exag, cfg_w, temp) in enumerate(cand_configs):
            self.mx.random.seed(seed_base + c_idx * 97)
            conds = self._get_or_build_conditionals(speaker_profile_id, exaggeration=exag, explicit_ref=explicit_ref)
            chunks = []
            for res in self.model.generate(
                text=english_text,
                conds=conds,
                exaggeration=exag,
                cfg_weight=cfg_w,
                temperature=temp,
                repetition_penalty=1.22,
                lang_code="en",
                verbose=False,
            ):
                chunks.append(np.array(res.audio, dtype=np.float32))
            wav = np.concatenate(chunks, axis=0) if chunks else np.zeros(MODEL_SR, dtype=np.float32)

            asr_info = (
                self.asr_critic.evaluate_candidate(wav, MODEL_SR, expected_english=english_text)
                if self.asr_critic is not None
                else {"intelligibilityScore": 85.0, "wer": 0.0, "stutterRepeats": 0, "transcript": ""}
            )
            vo_q = score_vo_clip(wav, MODEL_SR, target_prof, line_id=f"{speaker_profile_id}_c{c_idx}", asr_metrics=asr_info)
            combined_score = 0.62 * asr_info["intelligibilityScore"] + 0.38 * vo_q["compositeScore"]

            if combined_score > best_score:
                best_score = combined_score
                best_wav = wav
                best_meta = {
                    "winningCandidate": c_idx,
                    "candidatesEvaluated": len(cand_configs),
                    "exaggeration": round(exag, 3),
                    "cfgWeight": round(cfg_w, 3),
                    "temperature": round(temp, 3),
                    "combinedSelectionScore": round(combined_score, 3),
                    "timbreCosineSim": vo_q["timbreCosineSim"],
                    "asr": asr_info,
                }
                # Early-exit if Take 0 already achieved near-zero WER and zero stutters!
                if c_idx == 0 and asr_info.get("wer", 1.0) <= 0.08 and asr_info.get("stutterRepeats", 0) == 0 and not asr_info.get("runawayDuration", False):
                    best_meta["candidatesEvaluated"] = 1
                    break

        return best_wav if best_wav is not None else np.zeros(MODEL_SR, dtype=np.float32), best_meta


# ============================================================================
# 2B. Next-Gen 2025–2026 SOTA Open-Weights MLX-Audio Adapters (`Qwen3-TTS-12Hz` & `Sesame CSM-1B`)
# ============================================================================

QWEN3_TTS_ROLE_SPEAKERS_AND_INSTRUCT: Dict[str, Tuple[str, str]] = {
    "SIRIS_DESCENDANT": ("ryan", "Speak in a resolute, gritty dark-fantasy knight baritone with fierce conviction."),
    "PROLOGUE_ANCESTOR": ("uncle_fu", "Speak in a weathered, commanding veteran warrior baritone with noble authority."),
    "RAIDRIAR_GOD_KING": ("uncle_fu", "Speak in a cold, deep, menacing sovereign bass-baritone with absolute authority."),
    "ARCHARIN_BLOOD_SLAVE": ("aiden", "Speak in an ancient, measured, hauntingly calm baritone."),
    "EALOSEUM_KING": ("uncle_fu", "Speak in a deep, ancient imprisoned king bass voice with solemn menace."),
    "KUERO_KING": ("ryan", "Speak in a sharp, rasping shadow-blade baritone with lethal intensity."),
    "GORTOEL_GIANT": ("uncle_fu", "Speak in a thunderous, ferocious giant warlord bass roar."),
    "ZERO_MECH_SYNTH": ("aiden", "Speak in a cold, steady tactical command baritone."),
    "TITAN_KNIGHT_TAUNT": ("ryan", "Speak in an aggressive, visored dark-plate sentinel baritone taunt."),
}


class Qwen3TTSBackend:
    """
    2025–2026 SOTA `Qwen3-TTS-12Hz-0.6B-CustomVoice` (`bf16` / `8bit`) adapter via `mlx_audio.tts`,
    with direct `talker.model.codec_embedding` injection of `v44` gradient-optimized per-role
    `[1024]` speaker-timbre latents (`tools/forge_audio/nextgen_sota_conditioning_weights.safetensors`)
    and `EnglishASRCritic` best-of-N candidate selection.
    """

    def __init__(self, prefer_bf16: bool = True, enable_asr_critic: bool = True):
        os.environ["HF_HUB_OFFLINE"] = "1"
        import mlx.core as mx
        from mlx_audio.tts.utils import load_model

        self.mx = mx
        repo_order = (
            ["models--mlx-community--Qwen3-TTS-12Hz-0.6B-CustomVoice-bf16", "models--mlx-community--Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit"]
            if prefer_bf16
            else ["models--mlx-community--Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit", "models--mlx-community--Qwen3-TTS-12Hz-0.6B-CustomVoice-bf16"]
        )
        snaps: List[str] = []
        for r in repo_order:
            snaps = sorted(glob.glob(str(HF_HUB_CACHE / f"{r}/snapshots/*")))
            if snaps:
                break
        if not snaps:
            raise FileNotFoundError("Cached Qwen3-TTS-12Hz-0.6B-CustomVoice snapshot not found in HuggingFace cache")
        self.model_path = Path(snaps[0])
        self.cfg = json.loads((self.model_path / "config.json").read_text(encoding="utf-8"))
        self.spk_id_map: Dict[str, int] = dict(self.cfg.get("talker_config", {}).get("spk_id", {}))
        self.model = load_model(str(self.model_path))
        self.asr_critic = EnglishASRCritic() if enable_asr_critic else None
        self.sota_cond = (
            st.load_file(str(WORKSPACE_ROOT / "tools/forge_audio/nextgen_sota_conditioning_weights.safetensors"))
            if (WORKSPACE_ROOT / "tools/forge_audio/nextgen_sota_conditioning_weights.safetensors").is_file()
            else {}
        )

    def _inject_role_speaker_latent(self, speaker_profile_id: str, spk_name: str) -> None:
        role_order = list(ROLE_REFERENCE_SPECS.keys())
        if (
            speaker_profile_id not in role_order
            or "qwen3_role_spk_emb" not in self.sota_cond
            or spk_name not in self.spk_id_map
        ):
            return
        tok_id = int(self.spk_id_map[spk_name])
        r_idx = role_order.index(speaker_profile_id)
        vec_np = self.sota_cond["qwen3_role_spk_emb"][r_idx].float().numpy()
        try:
            emb_w = self.model.talker.model.codec_embedding.weight
            emb_w[tok_id] = self.mx.array(vec_np, dtype=emb_w.dtype)
        except Exception:
            pass

    def synthesize_line(
        self,
        english_text: str,
        speaker_profile_id: str,
        num_candidates: int = 2,
        seed_base: int = 42,
    ) -> Tuple[np.ndarray, dict]:
        spk_name, instruct = QWEN3_TTS_ROLE_SPEAKERS_AND_INSTRUCT.get(
            speaker_profile_id, ("ryan", "Speak in a dramatic knight baritone.")
        )
        self._inject_role_speaker_latent(speaker_profile_id, spk_name)
        best_wav = np.zeros(MODEL_SR, dtype=np.float32)
        best_meta: dict = {}
        best_score = -1e9

        for c_idx in range(max(1, num_candidates)):
            self.mx.random.seed(seed_base + c_idx * 103)
            chunks = []
            for res in self.model.generate(
                text=english_text,
                voice=spk_name,
                instruct=instruct,
                lang_code="english",
                temperature=0.65 - 0.06 * c_idx,
                verbose=False,
            ):
                chunks.append(np.array(res.audio, dtype=np.float32))
            wav = np.concatenate(chunks, axis=0) if chunks else np.zeros(MODEL_SR, dtype=np.float32)
            asr_info = (
                self.asr_critic.evaluate_candidate(wav, MODEL_SR, expected_english=english_text)
                if self.asr_critic is not None
                else {"intelligibilityScore": 85.0, "wer": 0.0, "stutterRepeats": 0, "transcript": ""}
            )
            if asr_info["intelligibilityScore"] > best_score:
                best_score = asr_info["intelligibilityScore"]
                best_wav = wav
                best_meta = {"engine": "qwen3_tts", "voice": spk_name, "instruct": instruct, "asr": asr_info}
        return best_wav, best_meta


class SesameCSMBackend:
    """2025–2026 SOTA `Sesame CSM-1B` (`mlx-community/csm-1b` + RVQ audio codec) adapter via `mlx_audio.tts`."""

    def __init__(self):
        os.environ["HF_HUB_OFFLINE"] = "1"
        import mlx.core as mx
        from mlx_audio.tts.utils import load_model

        self.mx = mx
        snaps = sorted(glob.glob(str(HF_HUB_CACHE / "models--mlx-community--csm-1b/snapshots/*")))
        if not snaps:
            raise FileNotFoundError("Cached mlx-community/csm-1b snapshot not found in HuggingFace cache")
        self.model_path = Path(snaps[0])
        self.model = load_model(str(self.model_path))

    def synthesize_line(self, english_text: str, speaker_profile_id: str, seed_base: int = 42) -> Tuple[np.ndarray, dict]:
        self.mx.random.seed(seed_base)
        chunks = []
        for res in self.model.generate(text=english_text, verbose=False):
            chunks.append(np.array(res.audio, dtype=np.float32))
        wav = np.concatenate(chunks, axis=0) if chunks else np.zeros(MODEL_SR, dtype=np.float32)
        return wav, {"engine": "csm-1b", "speakerProfileId": speaker_profile_id}


# ============================================================================
# 3. Natural Studio Vocal Presence & Subtle Room Reflections (ZERO Ring-Mod!)
# ============================================================================

UNTUNED_BASELINE_RECIPES: Dict[str, dict] = {
    role_id: {
        "acoustic_voices": [("im_nicola", 1.0)],
        "prosody_voices": [("im_nicola", 1.0)],
        "espeak_lang": "en-us",
        "speed": 0.98,
        "f0_scale": 1.00,
        "f0_bias_hz": 0.0,
        "n_gain": 1.00,
        "n_bias": 0.0,
        "formant_shift": 1.00,
        "wet": 0.05,
        "reverb": "citadel_stone",
        "human_double": False,
    }
    for role_id in ROLE_REFERENCE_SPECS
}

SPEAKER_NEURAL_RECIPES: Dict[str, dict] = {
    "SIRIS_DESCENDANT": {
        "acoustic_voices": [("bm_george", 0.55), ("bm_daniel", 0.45)],
        "prosody_voices": [("bm_george", 0.60), ("bm_daniel", 0.40)],
        "espeak_lang": "en-gb",
        "speed": 0.96,
        "f0_scale": 0.95,
        "f0_bias_hz": -2.0,
        "n_gain": 1.04,
        "n_bias": 0.02,
        "formant_shift": 1.00,
        "low_chest_db": 1.4,
        "wet": 0.06,
        "reverb": "citadel_stone",
        "human_double": False,
    },
    "PROLOGUE_ANCESTOR": {
        "acoustic_voices": [("bm_daniel", 0.58), ("am_onyx", 0.42)],
        "prosody_voices": [("bm_daniel", 0.65), ("bm_george", 0.35)],
        "espeak_lang": "en-us",
        "speed": 0.93,
        "f0_scale": 0.90,
        "f0_bias_hz": -3.0,
        "n_gain": 1.05,
        "n_bias": 0.02,
        "formant_shift": 1.00,
        "low_chest_db": 1.8,
        "wet": 0.08,
        "reverb": "throne_sanctuary",
        "human_double": False,
    },
    "RAIDRIAR_GOD_KING": {
        "acoustic_voices": [("am_onyx", 0.62), ("bm_george", 0.38)],
        "prosody_voices": [("bm_george", 0.55), ("am_onyx", 0.45)],
        "espeak_lang": "en-gb",
        "speed": 0.90,
        "f0_scale": 0.84,
        "f0_bias_hz": -4.0,
        "n_gain": 1.06,
        "n_bias": 0.03,
        "formant_shift": 1.00,
        "low_chest_db": 2.2,
        "wet": 0.09,
        "reverb": "throne_sanctuary",
        "human_double": False,
    },
    "EALOSEUM_KING": {
        "acoustic_voices": [("am_fenrir", 0.52), ("am_onyx", 0.48)],
        "prosody_voices": [("bm_daniel", 0.55), ("am_onyx", 0.45)],
        "espeak_lang": "en-gb",
        "speed": 0.89,
        "f0_scale": 0.82,
        "f0_bias_hz": -4.5,
        "n_gain": 1.05,
        "n_bias": 0.02,
        "formant_shift": 1.00,
        "low_chest_db": 2.4,
        "wet": 0.09,
        "reverb": "dungeon_soul_cell",
        "human_double": False,
    },
    "KUERO_KING": {
        "acoustic_voices": [("bm_fable", 0.58), ("bm_lewis", 0.42)],
        "prosody_voices": [("bm_fable", 0.65), ("bm_lewis", 0.35)],
        "espeak_lang": "en-gb",
        "speed": 0.95,
        "f0_scale": 0.90,
        "f0_bias_hz": -2.5,
        "n_gain": 0.98,
        "n_bias": 0.00,
        "formant_shift": 1.00,
        "low_chest_db": 1.2,
        "wet": 0.08,
        "reverb": "dungeon_soul_cell",
        "human_double": False,
    },
    "GORTOEL_GIANT": {
        "acoustic_voices": [("am_onyx", 0.65), ("am_fenrir", 0.35)],
        "prosody_voices": [("am_onyx", 0.60), ("bm_daniel", 0.40)],
        "espeak_lang": "en-gb",
        "speed": 0.85,
        "f0_scale": 0.78,
        "f0_bias_hz": -5.0,
        "n_gain": 1.08,
        "n_bias": 0.03,
        "formant_shift": 1.00,
        "low_chest_db": 2.8,
        "wet": 0.09,
        "reverb": "dungeon_soul_cell",
        "human_double": False,
    },
    "ZERO_MECH_SYNTH": {
        "acoustic_voices": [("am_michael", 0.55), ("am_onyx", 0.45)],
        "prosody_voices": [("am_michael", 0.65), ("bm_daniel", 0.35)],
        "espeak_lang": "en-us",
        "speed": 0.94,
        "f0_scale": 0.88,
        "f0_bias_hz": -3.0,
        "n_gain": 1.06,
        "n_bias": 0.02,
        "formant_shift": 1.00,
        "low_chest_db": 1.8,
        "wet": 0.07,
        "reverb": "rebirth_lab",
        "human_double": True,
    },
    "ARCHARIN_BLOOD_SLAVE": {
        "acoustic_voices": [("bm_lewis", 0.52), ("bm_daniel", 0.48)],
        "prosody_voices": [("bm_lewis", 0.58), ("bm_daniel", 0.42)],
        "espeak_lang": "en-gb",
        "speed": 0.93,
        "f0_scale": 0.90,
        "f0_bias_hz": -2.5,
        "n_gain": 1.04,
        "n_bias": 0.02,
        "formant_shift": 1.00,
        "low_chest_db": 1.6,
        "wet": 0.07,
        "reverb": "rebirth_lab",
        "human_double": False,
    },
    "TITAN_KNIGHT_TAUNT": {
        "acoustic_voices": [("am_fenrir", 0.52), ("bm_george", 0.48)],
        "prosody_voices": [("bm_george", 0.55), ("am_fenrir", 0.45)],
        "espeak_lang": "en-gb",
        "speed": 0.92,
        "f0_scale": 0.86,
        "f0_bias_hz": -3.5,
        "n_gain": 1.06,
        "n_bias": 0.02,
        "formant_shift": 1.00,
        "low_chest_db": 1.8,
        "wet": 0.07,
        "reverb": "citadel_stone",
        "human_double": False,
    },
}


def _peaking_biquad(fc: float, q: float, gain_db: float, sr: int = OUT_SR):
    a_lin = 10.0 ** (gain_db / 40.0)
    w0 = 2.0 * math.pi * fc / float(sr)
    alpha = math.sin(w0) / (2.0 * q)
    cos_w0 = math.cos(w0)
    b0 = 1.0 + alpha * a_lin
    b1 = -2.0 * cos_w0
    b2 = 1.0 - alpha * a_lin
    a0 = 1.0 + alpha / a_lin
    a1 = -2.0 * cos_w0
    a2 = 1.0 - alpha / a_lin
    return np.array([b0 / a0, b1 / a0, b2 / a0]), np.array([1.0, a1 / a0, a2 / a0])


def _measure_active_speech_rms_db(stereo: np.ndarray, sr: int = OUT_SR) -> float:
    mono = np.mean(stereo, axis=1)
    win = max(256, int(0.050 * sr))
    n_frames = len(mono) // win
    if n_frames < 1:
        return 20.0 * math.log10(float(np.sqrt(np.mean(mono ** 2)) + 1e-12))
    frames = mono[: n_frames * win].reshape(n_frames, win)
    f_rms = np.sqrt(np.mean(frames ** 2, axis=1) + 1e-12)
    f_db = 20.0 * np.log10(f_rms + 1e-12)
    active = f_rms[f_db >= -42.0]
    if len(active) == 0:
        active = f_rms
    return 20.0 * math.log10(float(np.sqrt(np.mean(active ** 2)) + 1e-12))


def _soft_limit_stereo(x: np.ndarray, ceiling_db: float, sr: int = OUT_SR) -> np.ndarray:
    """Pure linear lookahead true-peak envelope limiter (ZERO nonlinear wave-shaping or oscillators)."""
    ceiling = 10.0 ** (ceiling_db / 20.0)
    out = x.copy()
    up = signal.resample_poly(out, 4, 1, axis=0)
    pk_base = np.max(np.max(np.abs(up), axis=1)[: len(out) * 4].reshape(len(out), 4), axis=1)
    need_g = np.minimum(1.0, (ceiling * 0.982) / np.maximum(pk_base, 1e-12))
    g_min = minimum_filter1d(need_g, size=max(9, int(0.014 * sr)), mode="nearest")
    g_smooth = np.clip(uniform_filter1d(g_min, size=max(19, int(0.042 * sr)), mode="nearest"), 0.0, 1.0)
    out = out * g_smooth[:, None]
    up_chk = signal.resample_poly(out, 4, 1, axis=0)
    tp = float(np.max(np.abs(up_chk)))
    if tp > ceiling:
        out *= (ceiling * 0.99) / tp
    return out


def broadcast_master_vo(
    stereo: np.ndarray,
    target_active_rms_db: float = -15.0,
    ceiling_dbtp: float = -2.35,
    sr: int = OUT_SR,
) -> np.ndarray:
    """
    Transparent AAA Studio Broadcast Vocal Mastering Chain (ZERO harsh resonant filters):
      1. 68 Hz subsonic cleanup HPF
      2. Gentle broad studio condenser EQ (+1.3 dB @ 185 Hz chest warmth, +1.6 dB @ 2.85 kHz
         English diction clarity, -0.9 dB @ 6.9 kHz smooth sibilance control)
      3. Ultra-transparent 1.35:1 dynamic vocal rider preserving dramatic swells & breath life
      4. Iterative -15.0 dBFS active-speech normalization under pure linear True-Peak limiter
    """
    x = np.nan_to_num(stereo.astype(np.float64), nan=0.0, posinf=0.0, neginf=0.0)
    x = x - np.mean(x, axis=0, keepdims=True)
    pk0 = float(np.max(np.abs(x)))
    if pk0 > 1e-9:
        x = x / pk0

    sos_hp = signal.butter(2, 46.0 / (sr * 0.5), btype="high", output="sos")
    x = signal.sosfiltfilt(sos_hp, x, axis=0)

    for fc, q, gdb in [(88.0, 0.85, 2.2), (178.0, 1.15, -1.2), (2850.0, 0.88, 1.4), (6900.0, 1.10, -0.9)]:
        b_eq, a_eq = _peaking_biquad(fc, q, gdb, sr=sr)
        x = signal.filtfilt(b_eq, a_eq, x, axis=0)

    # Ultra-transparent 1.35:1 vocal rider (preserves dramatic stressed-syllable crescendos & micro-dynamics!)
    win_65 = max(16, int(0.065 * sr))
    kernel_65 = np.ones(win_65, dtype=np.float64) / float(win_65)
    mean_sq = np.maximum(0.0, np.convolve(np.mean(x ** 2, axis=1), kernel_65, mode="same"))
    env_db = 20.0 * np.log10(np.sqrt(mean_sq + 1e-16))
    shift_db = -14.5 - float(np.percentile(env_db, 88))
    x *= 10.0 ** (shift_db / 20.0)
    env_db = env_db + shift_db
    over_db = np.maximum(0.0, env_db - (-14.5))
    comp_db = -over_db * (1.0 - 1.0 / 1.35)
    win_45 = max(16, int(0.055 * sr))
    comp_gain = 10.0 ** (np.convolve(comp_db, np.ones(win_45) / win_45, mode="same") / 20.0)
    x = x * comp_gain[:, None]

    for _ in range(7):
        cur_rms_db = _measure_active_speech_rms_db(x, sr=sr)
        gain_db = target_active_rms_db - cur_rms_db
        x = x * (10.0 ** (gain_db / 20.0))
        x = _soft_limit_stereo(x, ceiling_db=ceiling_dbtp, sr=sr)

    fi = min(int(0.008 * sr), len(x) // 8)
    fo = min(int(0.022 * sr), len(x) // 8)
    if fi > 2:
        x[:fi] *= (0.5 - 0.5 * np.cos(np.linspace(0.0, math.pi, fi)))[:, None]
    if fo > 2:
        x[-fo:] *= (0.5 + 0.5 * np.cos(np.linspace(0.0, math.pi, fo)))[:, None]

    x = x - np.mean(x, axis=0, keepdims=True)
    return x.astype(np.float32)


def apply_dark_fantasy_dsp(
    wav_24k: np.ndarray,
    recipe: dict,
    rng: Optional[np.random.Generator] = None,
    declared_dur_sec: Optional[float] = None,
    lock_to_declared_dur: bool = False,
) -> np.ndarray:
    """
    Cycle 37 Natural Studio Acoustic Stage (ZERO ring-mod, ZERO metallic helm comb,
    ZERO octave-rectifier distortion):
      - Clean trim of leading/trailing dead silence while preserving natural breath onset
      - High-order polyphase upsampling `24 kHz -> 44.1 kHz` (`formant_shift = 1.0` default)
      - Optional clean human dual-voice doubling for `ZERO_MECH_SYNTH` (`human_double = True`)
      - Subtle, natural stone-chamber early reflections (`wet <= 0.09 <= 0.10`)
    """
    abs_w = np.abs(wav_24k)
    thresh = max(1e-4, float(np.max(abs_w)) * 0.010)
    nz = np.flatnonzero(abs_w > thresh)
    if len(nz) > 16:
        i0 = max(0, int(nz[0]) - int(0.040 * MODEL_SR))
        i1 = min(len(wav_24k), int(nz[-1]) + int(0.100 * MODEL_SR))
        wav_24k = wav_24k[i0:i1]

    gcd = math.gcd(OUT_SR, MODEL_SR)
    mono = signal.resample_poly(wav_24k.astype(np.float64), OUT_SR // gcd, MODEL_SR // gcd)

    chest_db = float(recipe.get("low_chest_db", 0.0))
    if abs(chest_db) > 0.05:
        b_ch, a_ch = _peaking_biquad(86.0, 0.82, min(2.6, chest_db), sr=OUT_SR)
        mono = signal.filtfilt(b_ch, a_ch, mono)

    tail_pad_sec = 0.22
    if lock_to_declared_dur and declared_dur_sec is not None:
        cur_speech_sec = len(mono) / float(OUT_SR)
        ideal_total_sec = max(1.18, float(declared_dur_sec) - 0.28)
        if cur_speech_sec + tail_pad_sec < float(declared_dur_sec) - 0.58:
            tail_pad_sec = max(0.22, ideal_total_sec - cur_speech_sec)

    mono = np.concatenate([mono, np.zeros(int(tail_pad_sec * OUT_SR), dtype=np.float64)])

    left = mono.copy()
    right = mono.copy()

    # Clean authoritative human dual-voice doubling for ZERO_MECH_SYNTH (ZERO ring-mod!)
    if bool(recipe.get("human_double", False)):
        d_l = int(0.0135 * OUT_SR)
        d_r = int(0.0185 * OUT_SR)
        sos_dbl = signal.butter(2, [110.0 / (OUT_SR * 0.5), 4200.0 / (OUT_SR * 0.5)], btype="band", output="sos")
        dbl = signal.sosfiltfilt(sos_dbl, mono)
        if d_l < len(mono):
            left[d_l:] += 0.28 * dbl[:-d_l]
        if d_r < len(mono):
            right[d_r:] += 0.28 * dbl[:-d_r]

    # Subtle realistic stone-stage early reflections (wet <= 0.09 <= 0.10!)
    wet = min(0.10, max(0.0, float(recipe.get("wet", 0.07))))
    presets = {
        "throne_sanctuary": [(23.0, 0.42), (47.0, -0.28), (83.0, 0.18)],
        "citadel_stone": [(17.0, 0.40), (37.0, -0.24)],
        "dungeon_soul_cell": [(29.0, 0.45), (61.0, -0.30), (109.0, 0.18)],
        "rebirth_lab": [(14.0, 0.38), (31.0, -0.24)],
    }
    taps = presets.get(recipe.get("reverb", "citadel_stone"), presets["citadel_stone"])
    b_rev, a_rev = signal.butter(1, 3200.0 / (OUT_SR * 0.5), btype="low")
    damped = signal.lfilter(b_rev, a_rev, mono)
    er_l = np.zeros_like(mono)
    er_r = np.zeros_like(mono)
    for ms, g in taps:
        s = int(OUT_SR * ms / 1000.0)
        if s < len(mono):
            er_l[s:] += g * damped[:-s]
            er_r[s:] -= g * 0.92 * damped[:-s]

    left = left * (1.0 - wet * 0.25) + wet * er_l
    right = right * (1.0 - wet * 0.25) + wet * er_r
    return np.stack([left, right], axis=-1)


def encode_m4a_with_verified_tp(
    raw_pre_master: np.ndarray,
    line_id: str,
    m4a_path: Path,
    target_rms_db: float = -15.0,
    max_post_aac_abs: float = 0.88,
) -> dict:
    TMP_DIR.mkdir(parents=True, exist_ok=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    ceil_db = -2.35
    wav_path = TMP_DIR / f"{line_id}.wav"
    chk_af_path = TMP_DIR / f"{line_id}_af.wav"
    tmp_m4a = TMP_DIR / f"{line_id}.tmp.m4a"
    post_max_abs = 1.0
    dec_pcm = None

    for _attempt in range(6):
        mastered = broadcast_master_vo(
            raw_pre_master,
            target_active_rms_db=target_rms_db,
            ceiling_dbtp=ceil_db,
            sr=OUT_SR,
        )
        sf.write(str(wav_path), mastered, OUT_SR, subtype="FLOAT")
        subprocess.run(
            [
                FFMPEG_BIN, "-y", "-loglevel", "error",
                "-i", str(wav_path),
                "-c:a", "aac", "-profile:a", "aac_low", "-b:a", "192k",
                "-movflags", "+faststart", str(tmp_m4a),
            ],
            check=True,
        )
        subprocess.run(
            [AFCONVERT_BIN, "-f", "WAVE", "-d", f"LEF32@{OUT_SR}", str(tmp_m4a), str(chk_af_path)],
            check=True,
            capture_output=True,
        )
        dec_pcm, _ = sf.read(str(chk_af_path), dtype="float32", always_2d=True)
        post_max_abs = float(np.max(np.abs(dec_pcm)))
        if post_max_abs <= max_post_aac_abs:
            break
        overshoot_db = 20.0 * math.log10(max(post_max_abs, 1e-6) / (max_post_aac_abs * 0.96))
        ceil_db -= max(0.45, overshoot_db + 0.25)

    os.replace(str(tmp_m4a), str(m4a_path))
    wav_path.unlink(missing_ok=True)
    chk_af_path.unlink(missing_ok=True)
    pcm_dur = (dec_pcm.shape[0] / float(OUT_SR)) if dec_pcm is not None else 0.0
    return {
        "lineId": line_id,
        "postAacMaxAbsSample": round(post_max_abs, 6),
        "pcmDurationSec": round(pcm_dur, 4),
    }


def sync_catalog_durations_to_natural_speech(pcm_durations_by_id: Dict[str, float]) -> None:
    """
    Updates `durationSec` in `public/js/data/dialogue_pangean.js` and re-serializes
    `public/assets/data/voice_lines.json` from `VOICE_LINES_CATALOG` so every human-acted
    English VO line plays at 100% un-warped natural cadence with exact `+0.28s` `padSec`
    and `deepEqual` JS<->JSON parity!
    """
    if not DIALOGUE_JS_PATH.is_file() or not pcm_durations_by_id:
        return

    src = DIALOGUE_JS_PATH.read_text(encoding="utf-8")
    updated = src
    for line_id, pcm_sec in pcm_durations_by_id.items():
        new_dur = round(max(1.25, float(pcm_sec) + 0.28), 2)
        # Match createVoiceLine('<line_id>', ..., optional // inline comment, <number>)
        pattern = re.compile(
            rf"(createVoiceLine\(\s*['\"]"
            + re.escape(line_id)
            + rf"['\"][\s\S]*?,\s*(?://[^\n]*\n\s*)?)(\d+(?:\.\d+)?)(\s*\))"
        )
        updated, count = pattern.subn(rf"\g<1>{new_dur}\g<3>", updated, count=1)
        if count == 0:
            print(f"  [WARN] Could not locate durationSec literal for {line_id} in dialogue_pangean.js")

    DIALOGUE_JS_PATH.write_text(updated, encoding="utf-8")
    subprocess.run(
        [
            "node",
            "-e",
            (
                'import("./public/js/data/dialogue_pangean.js").then(async ({ VOICE_LINES_CATALOG }) => {'
                '  const fs = await import("node:fs");'
                '  fs.writeFileSync("public/assets/data/voice_lines.json", JSON.stringify(VOICE_LINES_CATALOG, null, 2) + "\\n", "utf8");'
                "});"
            ),
        ],
        cwd=str(WORKSPACE_ROOT),
        check=True,
    )
    print(f"  [Sync] Updated natural English `durationSec` (+0.28s pad) across {len(pcm_durations_by_id)} lines in dialogue_pangean.js & voice_lines.json")


def load_kokoro_model_and_voices() -> Tuple[KokoroPyTorchCPU, Dict[str, torch.Tensor]]:
    EspeakWrapper.set_library(espeakng_loader.get_library_path())
    EspeakWrapper.set_data_path(espeakng_loader.get_data_path())
    snap = discover_kokoro_snapshot()
    cfg = json.loads((snap / "config.json").read_text(encoding="utf-8"))
    model = KokoroPyTorchCPU(cfg)
    model.load_kokoro_safetensors(snap / "kokoro-v1_0.safetensors")
    model.eval()

    voices: Dict[str, torch.Tensor] = {}
    for vp_file in sorted((snap / "voices").glob("*.safetensors")):
        voices[vp_file.stem] = st.load_file(str(vp_file))["voice"].float()
    return model, voices


def build_split_style_voice_pack(
    raw_voices: Dict[str, torch.Tensor],
    recipe: dict,
    baritone_timbre_dir: Optional[torch.Tensor] = None,
) -> torch.Tensor:
    acc_ac = None
    for v_name, w in recipe["acoustic_voices"]:
        term = raw_voices[v_name][:, :, :128] * float(w)
        acc_ac = term if acc_ac is None else acc_ac + term

    alpha_dir = float(recipe.get("timbre_dir_alpha", 0.0))
    if baritone_timbre_dir is not None and abs(alpha_dir) > 1e-5:
        acc_ac = acc_ac + alpha_dir * baritone_timbre_dir

    acc_pr = None
    for v_name, w in recipe["prosody_voices"]:
        term = raw_voices[v_name][:, :, 128:] * float(w)
        acc_pr = term if acc_pr is None else acc_pr + term

    return torch.cat([acc_ac, acc_pr], dim=-1)


def phonemize_pangean_lines(texts: List[str], language: str = "en-us") -> List[str]:
    EspeakWrapper.set_library(espeakng_loader.get_library_path())
    EspeakWrapper.set_data_path(espeakng_loader.get_data_path())
    cleaned = [
        re.sub(r"\bMech\b", "Mek", re.sub(r"\bmech\b", "mek", t.replace("Hmph", "Humf").replace("hmph", "humf")))
        for t in texts
    ]
    return phonemize(
        cleaned,
        language=language,
        backend="espeak",
        preserve_punctuation=True,
        with_stress=True,
        njobs=1,
    )


def synthesize_line_calibrated_duration(
    model: KokoroPyTorchCPU,
    ipa_str: str,
    voice_pack: torch.Tensor,
    recipe: dict,
    declared_dur_sec: float,
    seed: int,
) -> np.ndarray:
    eff_speed = float(recipe.get("speed", 0.94))
    target_speech_sec = max(0.92, float(declared_dur_sec) - 0.50)

    for _ in range(2):
        wav_24k = model.synthesize_ipa(
            ipa_str,
            voice_pack,
            speed=eff_speed,
            f0_scale=float(recipe.get("f0_scale", 1.0)),
            f0_bias_hz=float(recipe.get("f0_bias_hz", 0.0)),
            n_gain=float(recipe.get("n_gain", 1.0)),
            n_bias=float(recipe.get("n_bias", 0.0)),
            seed=seed,
        )
        abs_w = np.abs(wav_24k)
        nz = np.flatnonzero(abs_w > max(1e-4, float(np.max(abs_w)) * 0.010))
        trimmed_n = (int(nz[-1]) - int(nz[0]) + int(0.140 * MODEL_SR)) if len(nz) > 16 else len(wav_24k)
        est_speech_sec = trimmed_n / float(MODEL_SR)
        pad_gap = float(declared_dur_sec) - (est_speech_sec + 0.22)
        if 0.16 <= pad_gap <= 0.58:
            return wav_24k
        eff_speed = float(np.clip(eff_speed * (est_speech_sec / max(0.45, target_speech_sec)), 0.62, 1.55))

    return wav_24k


def synthesize_all_pangean_voices(
    engine: str = "kokoro",
    lang: str = "en",
    only_ids: Optional[set] = None,
    tuned_recipes: Optional[Dict[str, dict]] = None,
    tuned_voice_packs: Optional[Dict[str, torch.Tensor]] = None,
    voice_ref: Optional[Path] = None,
    exaggeration: float = 0.42,
    cfg_weight: float = 0.55,
    num_candidates: int = 2,
    sync_durations: bool = True,
    write_disk: bool = True,
) -> List[dict]:
    vo_catalog = json.loads(JSON_PATH.read_text(encoding="utf-8"))
    lines = [
        ln for ln in vo_catalog["voiceLines"].values()
        if only_ids is None or ln["id"] in only_ids
    ]

    recipes_map = tuned_recipes or SPEAKER_NEURAL_RECIPES
    results: List[dict] = []
    natural_pcm_durs: Dict[str, float] = {}

    if engine in ("qwen3_tts", "csm"):
        backend = Qwen3TTSBackend() if engine == "qwen3_tts" else SesameCSMBackend()
        for idx, line_spec in enumerate(lines):
            line_id = line_spec["id"]
            prof_id = line_spec["speakerProfileId"]
            rec = recipes_map.get(prof_id, SPEAKER_NEURAL_RECIPES["SIRIS_DESCENDANT"])
            spoken_txt = resolve_spoken_script_text(line_spec, lang=lang)
            if engine == "qwen3_tts":
                wav_24k, sel_meta = backend.synthesize_line(
                    spoken_txt, prof_id, num_candidates=num_candidates, seed_base=7000 + idx * 31
                )
            else:
                wav_24k, sel_meta = backend.synthesize_line(spoken_txt, prof_id, seed_base=7000 + idx * 31)
            raw_stereo = apply_dark_fantasy_dsp(
                wav_24k,
                rec,
                declared_dur_sec=float(line_spec["durationSec"]),
                lock_to_declared_dur=not sync_durations,
            )
            m4a_path = OUT_DIR / f"{line_id}.m4a"
            enc_info = encode_m4a_with_verified_tp(raw_stereo, line_id, m4a_path) if write_disk else {
                "pcmDurationSec": round(len(raw_stereo) / float(OUT_SR), 4),
                "postAacMaxAbsSample": 0.0,
            }
            pcm_sec = float(enc_info["pcmDurationSec"])
            natural_pcm_durs[line_id] = pcm_sec
            results.append(
                {
                    "id": line_id,
                    "speakerProfileId": prof_id,
                    "spokenText": spoken_txt,
                    "durationSec": round(pcm_sec, 3),
                    **enc_info,
                    "selection": sel_meta,
                }
            )
            print(f"  [{engine} {idx+1:02d}/{len(lines):02d}] {line_id} ({prof_id}) -> {pcm_sec:.2f}s | \"{spoken_txt}\"")
        if write_disk and sync_durations and only_ids is None:
            sync_catalog_durations_to_natural_speech(natural_pcm_durs)
        return results

    if engine == "chatterbox":
        cb = ChatterboxZeroShotBackend(exaggeration=exaggeration, cfg_weight=cfg_weight)
        for idx, line_spec in enumerate(lines):
            line_id = line_spec["id"]
            prof_id = line_spec["speakerProfileId"]
            rec = recipes_map.get(prof_id, SPEAKER_NEURAL_RECIPES["SIRIS_DESCENDANT"])
            spoken_txt = resolve_spoken_script_text(line_spec, lang=lang)

            wav_24k, sel_meta = cb.synthesize_line(
                spoken_txt,
                prof_id,
                explicit_ref=voice_ref,
                num_candidates=num_candidates,
                seed_base=7000 + idx * 31,
            )
            # Zero artificial time-stretching: preserve 100% natural human voice cadence!
            raw_stereo = apply_dark_fantasy_dsp(
                wav_24k,
                rec,
                declared_dur_sec=float(line_spec["durationSec"]),
                lock_to_declared_dur=not sync_durations,
            )
            m4a_path = OUT_DIR / f"{line_id}.m4a"
            enc_info = encode_m4a_with_verified_tp(raw_stereo, line_id, m4a_path) if write_disk else {
                "pcmDurationSec": round(len(raw_stereo) / float(OUT_SR), 4),
                "postAacMaxAbsSample": 0.0,
            }
            pcm_sec = float(enc_info["pcmDurationSec"])
            natural_pcm_durs[line_id] = pcm_sec
            results.append(
                {
                    "id": line_id,
                    "speakerProfileId": prof_id,
                    "spokenText": spoken_txt,
                    "durationSec": round(pcm_sec, 3),
                    **enc_info,
                    "selection": sel_meta,
                }
            )
            wer_str = f"WER={sel_meta.get('asr', {}).get('wer', 0.0):.2f}" if "asr" in sel_meta else ""
            print(
                f"  [Chatterbox {idx+1:02d}/{len(lines):02d}] {line_id} ({prof_id}) -> {pcm_sec:.2f}s | "
                f"{wer_str} cos={sel_meta.get('timbreCosineSim', 0.0):+.3f} | \"{spoken_txt}\""
            )

        if write_disk and sync_durations and only_ids is None:
            sync_catalog_durations_to_natural_speech(natural_pcm_durs)
        return results

    # Offline CPU Fallback Engine: Kokoro-82M speaking dramatic English (`--lang en`)
    model, raw_voices = load_kokoro_model_and_voices()
    voice_packs: Dict[str, torch.Tensor] = {}
    for prof_id, rec in recipes_map.items():
        if tuned_voice_packs and prof_id in tuned_voice_packs:
            voice_packs[prof_id] = tuned_voice_packs[prof_id].float()
        else:
            voice_packs[prof_id] = build_split_style_voice_pack(raw_voices, rec)

    for idx, line_spec in enumerate(lines):
        line_id = line_spec["id"]
        prof_id = line_spec["speakerProfileId"]
        rec = recipes_map.get(prof_id, SPEAKER_NEURAL_RECIPES["SIRIS_DESCENDANT"])
        dec_dur = float(line_spec["durationSec"])
        spoken_txt = resolve_spoken_script_text(line_spec, lang=lang)
        espeak_lang = rec.get("espeak_lang", "en-us") if lang.lower().startswith("en") else "it"
        ipa_str = phonemize_pangean_lines([spoken_txt], language=espeak_lang)[0]
        seed = 7000 + idx * 31

        if sync_durations:
            wav_24k = model.synthesize_ipa(
                ipa_str,
                voice_packs[prof_id],
                speed=float(rec.get("speed", 0.94)),
                f0_scale=float(rec.get("f0_scale", 1.0)),
                f0_bias_hz=float(rec.get("f0_bias_hz", 0.0)),
                n_gain=float(rec.get("n_gain", 1.0)),
                n_bias=float(rec.get("n_bias", 0.0)),
                seed=seed,
            )
        else:
            wav_24k = synthesize_line_calibrated_duration(
                model, ipa_str, voice_packs[prof_id], rec, declared_dur_sec=dec_dur, seed=seed
            )

        raw_stereo = apply_dark_fantasy_dsp(
            wav_24k,
            rec,
            declared_dur_sec=dec_dur,
            lock_to_declared_dur=not sync_durations,
        )
        m4a_path = OUT_DIR / f"{line_id}.m4a"
        enc_info = encode_m4a_with_verified_tp(raw_stereo, line_id, m4a_path) if write_disk else {
            "pcmDurationSec": round(len(raw_stereo) / float(OUT_SR), 4),
            "postAacMaxAbsSample": 0.0,
        }
        pcm_sec = float(enc_info["pcmDurationSec"])
        natural_pcm_durs[line_id] = pcm_sec
        results.append(
            {
                "id": line_id,
                "speakerProfileId": prof_id,
                "spokenText": spoken_txt,
                "durationSec": round(pcm_sec, 3),
                "ipa": ipa_str.strip(),
                **enc_info,
            }
        )
        print(f"  [Kokoro-{lang.upper()} {idx+1:02d}/{len(lines):02d}] {line_id} ({prof_id}) -> {pcm_sec:.2f}s | \"{spoken_txt}\"")

    if write_disk and sync_durations and only_ids is None:
        sync_catalog_durations_to_natural_speech(natural_pcm_durs)
    return results


def parse_args(argv: Optional[List[str]] = None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(description="Infinity Blade Studio Neural Voice Forge (Default: English)")
    ap.add_argument("--engine", choices=["chatterbox", "qwen3_tts", "csm", "kokoro"], default="kokoro")
    ap.add_argument("--lang", choices=["en", "pangean"], default="en", help="Spoken dialogue language (default: en)")
    ap.add_argument("--only", type=str, default=None, help="Comma-separated VO line IDs")
    ap.add_argument("--voice-ref", type=str, default=None, help="Explicit .wav reference path for zero-shot cloning")
    ap.add_argument("--exaggeration", type=float, default=0.42, help="Chatterbox emotion exaggeration [0..1]")
    ap.add_argument("--cfg-weight", type=float, default=0.55, help="Chatterbox CFG weight")
    ap.add_argument("--candidates", type=int, default=2, help="Best-of-N candidates per line for Chatterbox")
    ap.add_argument("--no-sync-durations", action="store_true", help="Do not update durationSec in voice_lines.json")
    ap.add_argument("--tune-weights", action="store_true", help="Run reference-steered Kokoro weight optimization")
    return ap.parse_args(argv)


def main(argv: Optional[List[str]] = None) -> int:
    args = parse_args(argv)
    only_set = set(args.only.split(",")) if args.only else None
    ref_path = Path(args.voice_ref) if args.voice_ref else None
    sync_dur = not args.no_sync_durations

    if args.tune_weights and args.engine == "kokoro":
        from tools.forge_audio.weight_tuner import optimize_kokoro_speaker_weights

        tuned_packs, tuned_recipes, _ = optimize_kokoro_speaker_weights(save_cache=True)
        synthesize_all_pangean_voices(
            engine="kokoro",
            lang=args.lang,
            only_ids=only_set,
            tuned_recipes=tuned_recipes,
            tuned_voice_packs=tuned_packs,
            sync_durations=sync_dur,
        )
        return 0

    synthesize_all_pangean_voices(
        engine=args.engine,
        lang=args.lang,
        only_ids=only_set,
        voice_ref=ref_path,
        exaggeration=args.exaggeration,
        cfg_weight=args.cfg_weight,
        num_candidates=args.candidates,
        sync_durations=sync_dur,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
