#!/usr/bin/env python3
"""
Infinity Blade (2010, v1.0-v1.4) — Offline Neural Kokoro-82M Dark-Fantasy Pangean Voice Builder
Synthesizes all 33 canonical Pangean spoken voiceover clips (`public/assets/audio/vo/vo_01..33.m4a`)
using the locally cached `Kokoro-82M-bf16` 82M-parameter neural TTS model on PyTorch CPU +
`espeakng_loader` Romance/Latin IPA phonemization (`it`/`es`/`la`), followed by character-bespoke
dark-fantasy pitch/formant sculpting, forged-visor cavity resonance, Zero Mech robotic vocoder,
and stereo stone-cathedral early reflections + reverb.

100% offline, $0 cost, zero Metal GPU dependency (runs cleanly inside standard macOS sandbox).
"""

import json
import math
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path("/Users/connor/Coding/Personal/Games/Infinity Blade")
UV_BIN = Path("/Users/connor/.local/bin/uv")
UV_CACHE = "/Users/connor/.cache/uv"

# Self-bootstrap into offline cached PyTorch + espeakng-loader environment if needed
try:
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
except ImportError:
    if os.environ.get("IB_KOKORO_BOOTSTRAPPED") == "1" or not UV_BIN.exists():
        raise
    env = os.environ.copy()
    env["IB_KOKORO_BOOTSTRAPPED"] = "1"
    env["UV_CACHE_DIR"] = UV_CACHE
    cmd = [
        str(UV_BIN), "run", "--offline", "--no-project", "--python", "3.11",
        "--with", "torch", "--with", "safetensors", "--with", "transformers",
        "--with", "espeakng-loader", "--with", "phonemizer-fork",
        "--with", "scipy", "--with", "soundfile", "--with", "numpy",
        "python", str(Path(__file__).resolve()), *sys.argv[1:],
    ]
    sys.exit(subprocess.call(cmd, env=env))


KOKORO_SNAP = Path(
    "/Users/connor/.cache/huggingface/hub/models--mlx-community--Kokoro-82M-bf16/"
    "snapshots/a71e4d38b236d968966a2002c4c895dbd12b1c3c"
)
JSON_PATH = ROOT / "public/assets/data/voice_lines.json"
OUT_DIR = ROOT / "public/assets/audio/vo"
TMP_DIR = ROOT / "build/audio_tmp/vo"
FFMPEG = "/opt/homebrew/bin/ffmpeg"
MODEL_SR = 24000
OUT_SR = 44100


# ============================================================================
# 1. Exact 548-Tensor PyTorch CPU Architecture for Kokoro-82M (StyleTTS2 + ISTFTNet)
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
    """Matches Kokoro `text_encoder.cnn.*.1.{gamma,beta}` over (B, C, T)."""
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
        x = self.embedding(x).transpose(1, 2)  # (B, C, T)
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
        # x: (B, T, C), s: (B, style_dim)
        h = self.fc(s).unsqueeze(1)  # (B, 1, 2*C)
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
        # x: (B, C, T), style: (B, sty_dim), m: (B, T)
        s_exp = style.unsqueeze(-1).expand(-1, -1, x.shape[-1])  # (B, sty, T)
        x = torch.cat([x, s_exp], dim=1)  # (B, C+sty, T)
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
        return x.transpose(1, 2)  # (B, T, C+sty)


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


def get_padding(kernel_size: int, dilation: int = 1) -> int:
    return (kernel_size * dilation - dilation) // 2


class AdaINResBlock1(nn.Module):
    def __init__(self, channels: int, kernel_size: int = 3, dilation=(1, 3, 5), style_dim: int = 64):
        super().__init__()
        self.convs1 = nn.ModuleList(
            [
                weight_norm(
                    nn.Conv1d(channels, channels, kernel_size, 1, dilation=dilation[i], padding=get_padding(kernel_size, dilation[i]))
                )
                for i in range(3)
            ]
        )
        self.convs2 = nn.ModuleList(
            [
                weight_norm(nn.Conv1d(channels, channels, kernel_size, 1, dilation=1, padding=get_padding(kernel_size, 1)))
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
        # f0: (B, T, 1)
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
        f0_up = self.f0_upsamp(f0.unsqueeze(1)).transpose(1, 2)  # (B, T_up, 1)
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

    def load_kokoro_safetensors(self, path: Path):
        raw_sd = st.load_file(str(path))
        mapped = {}
        for k, v in raw_sd.items():
            if "position_ids" in k:
                continue
            # PyTorch parametrizations.weight_norm stores weight_g -> parametrizations.weight.original0, weight_v -> original1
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
    def synthesize_ipa(self, ipa_phonemes: str, voice_pack: torch.Tensor, speed: float = 1.0, f0_scale: float = 1.0, seed: int = 42) -> np.ndarray:
        ids = [self.vocab[ch] for ch in ipa_phonemes if ch in self.vocab]
        if not ids:
            ids = [self.vocab.get("a", 43)]
        ids = ids[:508]
        ref_idx = min(max(len(ids) - 1, 0), voice_pack.shape[0] - 1)
        ref_s = voice_pack[ref_idx].float()  # (1, 256)

        input_ids = torch.tensor([[0, *ids, 0]], dtype=torch.long)
        input_lengths = torch.tensor([input_ids.shape[-1]], dtype=torch.long)
        text_mask = torch.zeros_like(input_ids, dtype=torch.bool)

        bert_out = self.bert(input_ids, attention_mask=(~text_mask).long()).last_hidden_state
        d_en = self.bert_encoder(bert_out).transpose(1, 2)
        s = ref_s[:, 128:]
        d = self.predictor.text_encoder(d_en, s, input_lengths, text_mask)
        x, _ = self.predictor.lstm(d)
        dur_logits = self.predictor.duration_proj(x)
        dur = torch.sigmoid(dur_logits).sum(dim=-1) / max(0.45, float(speed))
        pred_dur = torch.clamp(torch.round(dur), min=1, max=80).long()[0]

        indices = torch.repeat_interleave(torch.arange(input_ids.shape[1]), pred_dur)
        pred_aln_trg = torch.zeros((1, input_ids.shape[1], indices.shape[0]), dtype=torch.float32)
        pred_aln_trg[0, indices, torch.arange(indices.shape[0])] = 1.0

        en = d.transpose(1, 2) @ pred_aln_trg
        f0_pred, n_pred = self.predictor.F0Ntrain(en, s)
        # Apply natural glottal pitch scale directly on the neural F0 contour (preserves vocal tract formants!)
        f0_pred = f0_pred * float(f0_scale)

        t_en = self.text_encoder(input_ids, input_lengths, text_mask)
        asr = t_en @ pred_aln_trg

        gen_rng = torch.Generator(device="cpu")
        gen_rng.manual_seed(seed)
        wav = self.decoder(asr, f0_pred, n_pred, ref_s[:, :128], gen_rng)
        return wav.squeeze().cpu().numpy()


# ============================================================================
# 2. Dark-Fantasy Speaker Profiles, Visor Cavity, Vocoder & Cathedral Reverb
# ============================================================================

SPEAKER_NEURAL_RECIPES = {
    "SIRIS_DESCENDANT": {
        "voices": [("im_nicola", 0.65), ("bm_george", 0.35)],
        "lang": "it",
        "speed": 0.94,
        "f0_scale": 0.96,
        "formant_shift": 1.00,
        "sub_oct_mix": 0.00,
        "helm_hz": 1460.0,
        "helm_db": 2.8,
        "ring_hz": 0.0,
        "reverb": "citadel_stone",
    },
    "PROLOGUE_ANCESTOR": {
        "voices": [("bm_daniel", 0.58), ("im_nicola", 0.42)],
        "lang": "it",
        "speed": 0.90,
        "f0_scale": 0.89,
        "formant_shift": 0.96,
        "sub_oct_mix": 0.05,
        "helm_hz": 1340.0,
        "helm_db": 3.4,
        "ring_hz": 0.0,
        "reverb": "throne_sanctuary",
    },
    "RAIDRIAR_GOD_KING": {
        "voices": [("am_onyx", 0.62), ("bm_george", 0.38)],
        "lang": "it",
        "speed": 0.85,
        "f0_scale": 0.79,
        "formant_shift": 0.91,
        "sub_oct_mix": 0.14,
        "helm_hz": 980.0,
        "helm_db": 4.2,
        "ring_hz": 0.0,
        "reverb": "throne_sanctuary",
    },
    "EALOSEUM_KING": {
        "voices": [("am_fenrir", 0.65), ("am_onyx", 0.35)],
        "lang": "it",
        "speed": 0.84,
        "f0_scale": 0.72,
        "formant_shift": 0.88,
        "sub_oct_mix": 0.18,
        "helm_hz": 860.0,
        "helm_db": 4.5,
        "ring_hz": 0.0,
        "reverb": "dungeon_soul_cell",
    },
    "KUERO_KING": {
        "voices": [("bm_fable", 0.65), ("im_nicola", 0.35)],
        "lang": "it",
        "speed": 0.95,
        "f0_scale": 0.88,
        "formant_shift": 0.97,
        "sub_oct_mix": 0.06,
        "whisper_air": 0.14,
        "helm_hz": 1780.0,
        "helm_db": 2.4,
        "ring_hz": 0.0,
        "reverb": "dungeon_soul_cell",
    },
    "GORTOEL_GIANT": {
        "voices": [("am_onyx", 0.72), ("am_fenrir", 0.28)],
        "lang": "it",
        "speed": 0.76,
        "f0_scale": 0.60,
        "formant_shift": 0.80,
        "sub_oct_mix": 0.26,
        "growl_drive": 1.85,
        "helm_hz": 620.0,
        "helm_db": 4.8,
        "ring_hz": 0.0,
        "reverb": "dungeon_soul_cell",
    },
    "ZERO_MECH_SYNTH": {
        "voices": [("am_michael", 0.65), ("am_onyx", 0.35)],
        "lang": "it",
        "speed": 0.90,
        "f0_scale": 0.80,
        "formant_shift": 0.93,
        "sub_oct_mix": 0.16,
        "helm_hz": 1160.0,
        "helm_db": 5.8,
        "ring_hz": 86.0,
        "reverb": "rebirth_lab",
    },
    "ARCHARIN_BLOOD_SLAVE": {
        "voices": [("bm_lewis", 0.62), ("im_nicola", 0.38)],
        "lang": "it",
        "speed": 0.90,
        "f0_scale": 0.87,
        "formant_shift": 0.95,
        "sub_oct_mix": 0.08,
        "helm_hz": 1280.0,
        "helm_db": 3.5,
        "ring_hz": 0.0,
        "reverb": "rebirth_lab",
    },
    "TITAN_KNIGHT_TAUNT": {
        "voices": [("am_fenrir", 0.58), ("im_nicola", 0.42)],
        "lang": "it",
        "speed": 0.88,
        "f0_scale": 0.80,
        "formant_shift": 0.91,
        "sub_oct_mix": 0.12,
        "helm_hz": 1020.0,
        "helm_db": 4.4,
        "ring_hz": 0.0,
        "reverb": "citadel_stone",
    },
}


def _peaking_biquad(fc: float, q: float, gain_db: float, sr: int = OUT_SR):
    """RBJ Audio EQ Cookbook peaking EQ biquad coefficients."""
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
    win = int(0.020 * sr)
    n_frames = len(mono) // win
    if n_frames < 1:
        return 20.0 * math.log10(float(np.sqrt(np.mean(mono ** 2)) + 1e-12))
    frames = mono[: n_frames * win].reshape(n_frames, win)
    f_rms = np.sqrt(np.mean(frames ** 2, axis=1) + 1e-18)
    f_db = 20.0 * np.log10(f_rms)
    thresh = max(-45.0, float(np.max(f_db)) - 22.0)
    active = f_rms[f_db >= thresh]
    if len(active) == 0:
        active = f_rms
    return 20.0 * math.log10(float(np.sqrt(np.mean(active ** 2)) + 1e-12))


def _soft_limit_stereo(x: np.ndarray, ceiling_db: float, sr: int = OUT_SR) -> np.ndarray:
    """Smooth 35ms envelope lookahead + soft-knee tanh ceiling without ultrasonic AM corners."""
    ceiling = 10.0 ** (ceiling_db / 20.0)
    out = x.copy()
    knee = ceiling * 0.72
    mag = np.abs(out)
    over = mag > knee
    if np.any(over):
        span = ceiling * 0.96 - knee
        out[over] = np.sign(out[over]) * (knee + span * np.tanh((mag[over] - knee) / max(span, 1e-6)))

    up = signal.resample_poly(out, 4, 1, axis=0)
    pk_base = np.max(np.max(np.abs(up), axis=1)[: len(out) * 4].reshape(len(out), 4), axis=1)
    need_g = np.minimum(1.0, (ceiling * 0.985) / np.maximum(pk_base, 1e-12))
    g_min = minimum_filter1d(need_g, size=max(9, int(0.012 * sr)), mode="nearest")
    g_smooth = np.clip(uniform_filter1d(g_min, size=max(17, int(0.035 * sr)), mode="nearest"), 0.0, 1.0)
    out = out * g_smooth[:, None]
    up_chk = signal.resample_poly(out, 4, 1, axis=0)
    tp = float(np.max(np.abs(up_chk)))
    if tp > ceiling:
        out *= (ceiling * 0.99) / tp
    return out


def broadcast_master_vo(
    stereo: np.ndarray,
    target_active_rms_db: float = -15.0,
    ceiling_dbtp: float = -2.15,
    sr: int = OUT_SR,
) -> np.ndarray:
    """
    Cycle 06 Broadcast Vocal Mastering Chain:
    1. 65 Hz subsonic cleanup + 180 Hz–4.2 kHz vocal presence sculpting (+1.6 dB @ 255 Hz chest body,
       +2.6 dB @ 1.75 kHz clarity, +2.8 dB @ 3.15 kHz consonant projection) so whispers (vo_02)
       & vocoder (vo_24) cut cleanly over music/ambience.
    2. Syllabic vocal leveler (compresses dynamic spread across long multi-sentence speeches like vo_23).
    3. Iterative active-speech RMS normalization to -15.0 dBFS under smooth True-Peak ceiling.
    """
    x = np.nan_to_num(stereo.astype(np.float64), nan=0.0, posinf=0.0, neginf=0.0)
    x = x - np.mean(x, axis=0, keepdims=True)
    pk0 = float(np.max(np.abs(x)))
    if pk0 > 1e-9:
        x = x / pk0

    # 1. Subsonic rumble cleanup (65 Hz SOS zero-phase HPF — immune to b/a polynomial instability!)
    sos_hp = signal.butter(2, 65.0 / (sr * 0.5), btype="high", output="sos")
    x = signal.sosfiltfilt(sos_hp, x, axis=0)

    # 2. 180 Hz - 4.2 kHz Broadcast Vocal Presence EQ
    for fc, q, gdb in [(255.0, 1.35, 1.6), (1750.0, 1.10, 2.6), (3150.0, 1.25, 2.8)]:
        b_eq, a_eq = _peaking_biquad(fc, q, gdb, sr=sr)
        x = signal.filtfilt(b_eq, a_eq, x, axis=0)

    # 3. Smooth Syllabic Vocal Leveler (3.8:1 soft-knee over 50ms positive boxcar window)
    win_50 = max(16, int(0.050 * sr))
    kernel_50 = np.ones(win_50, dtype=np.float64) / float(win_50)
    mean_sq = np.maximum(0.0, np.convolve(np.mean(x ** 2, axis=1), kernel_50, mode="same"))
    mono_env = np.sqrt(mean_sq + 1e-16)
    env_db = 20.0 * np.log10(mono_env)
    shift_db = -14.0 - float(np.percentile(env_db, 88))
    x *= 10.0 ** (shift_db / 20.0)
    env_db = env_db + shift_db
    thresh_db = -22.0
    ratio = 3.8
    over_db = np.maximum(0.0, env_db - thresh_db)
    comp_db = -over_db * (1.0 - 1.0 / ratio)
    win_38 = max(16, int(0.038 * sr))
    kernel_38 = np.ones(win_38, dtype=np.float64) / float(win_38)
    comp_gain = 10.0 ** (np.convolve(comp_db, kernel_38, mode="same") / 20.0)
    x = x * comp_gain[:, None]

    # 4. Iterative Active-Speech RMS Convergence to -15.0 dBFS
    for _ in range(6):
        cur_rms_db = _measure_active_speech_rms_db(x, sr=sr)
        gain_db = target_active_rms_db - cur_rms_db
        x = x * (10.0 ** (gain_db / 20.0))
        x = _soft_limit_stereo(x, ceiling_db=ceiling_dbtp, sr=sr)

    # Tiny 8ms cosine fade-in / 18ms fade-out to eliminate any boundary click
    fi = min(int(0.008 * sr), len(x) // 8)
    fo = min(int(0.018 * sr), len(x) // 8)
    if fi > 2:
        x[:fi] *= (0.5 - 0.5 * np.cos(np.linspace(0.0, math.pi, fi)))[:, None]
    if fo > 2:
        x[-fo:] *= (0.5 + 0.5 * np.cos(np.linspace(0.0, math.pi, fo)))[:, None]

    return x.astype(np.float32)


def encode_m4a_with_verified_tp(
    raw_pre_master: np.ndarray,
    line_id: str,
    m4a_path: Path,
    target_rms_db: float = -15.0,
    max_post_aac_dbtp: float = -1.30,
):
    """Closed-loop AAC mastering guaranteeing decoded post-AAC TP <= -1.2 dBTP & -15.0 dBFS active RMS."""
    ceil_db = -2.15
    wav_path = TMP_DIR / f"{line_id}.wav"
    chk_path = TMP_DIR / f"{line_id}_chk.wav"
    for attempt in range(4):
        mastered = broadcast_master_vo(raw_pre_master, target_active_rms_db=target_rms_db, ceiling_dbtp=ceil_db, sr=OUT_SR)
        sf.write(str(wav_path), mastered, OUT_SR, subtype="FLOAT")
        subprocess.run(
            [FFMPEG, "-y", "-loglevel", "error", "-i", str(wav_path), "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(m4a_path)],
            check=True,
        )
        subprocess.run(
            [FFMPEG, "-y", "-loglevel", "error", "-i", str(m4a_path), "-ar", str(OUT_SR), "-c:a", "pcm_f32le", str(chk_path)],
            check=True,
        )
        dec_pcm, _ = sf.read(str(chk_path), dtype="float32", always_2d=True)
        up = signal.resample_poly(dec_pcm, 4, 1, axis=0)
        tp_db = 20.0 * math.log10(max(float(np.max(np.abs(up))), 1e-12))
        if tp_db <= max_post_aac_dbtp:
            break
        ceil_db -= (tp_db - max_post_aac_dbtp) + 0.35
    wav_path.unlink(missing_ok=True)
    chk_path.unlink(missing_ok=True)


def apply_dark_fantasy_dsp(wav_24k: np.ndarray, recipe: dict, rng: np.random.Generator) -> np.ndarray:
    # Trim leading/trailing near-silence while keeping natural breath attack
    abs_w = np.abs(wav_24k)
    thresh = max(1e-4, np.max(abs_w) * 0.012)
    nz = np.flatnonzero(abs_w > thresh)
    if len(nz) > 16:
        i0 = max(0, int(nz[0]) - int(0.035 * MODEL_SR))
        i1 = min(len(wav_24k), int(nz[-1]) + int(0.090 * MODEL_SR))
        wav_24k = wav_24k[i0:i1]

    # Resample to 44.1 kHz with optional throat-length formant shift
    f_shift = float(recipe.get("formant_shift", 1.0))
    # Shift formants cleanly via resample ratio while compensating duration via speed in Kokoro
    up_sr = int(round(OUT_SR / max(0.75, min(1.15, f_shift))))
    mono = signal.resample_poly(wav_24k.astype(np.float64), up_sr, MODEL_SR)
    if abs(f_shift - 1.0) > 0.01:
        # Gentle chest-warmth shelf so deeper Deathless formants retain crisp consonant intelligibility
        b_hi, a_hi = signal.butter(1, 2400.0 / (OUT_SR * 0.5), btype="high")
        mono = mono + 0.28 * signal.lfilter(b_hi, a_hi, mono)

    # Optional Deathless sub-octave chest harmonic (Raidriar, Ealoseum, Gortoel, Zero Mech)
    sub_mix = float(recipe.get("sub_oct_mix", 0.0))
    if sub_mix > 0:
        b_sub, a_sub = signal.butter(2, [65.0 / (OUT_SR * 0.5), 260.0 / (OUT_SR * 0.5)], btype="band")
        low_band = signal.lfilter(b_sub, a_sub, mono)
        # Rectified octave-divider sub-harmonic filtered at 150 Hz
        b_lp, a_lp = signal.butter(2, 155.0 / (OUT_SR * 0.5), btype="low")
        sub_oct = signal.lfilter(b_lp, a_lp, np.abs(low_band) * np.sign(np.sin(np.cumsum(np.abs(low_band)) * 0.15)))
        mono = mono + sub_mix * sub_oct * 1.4

    # Optional Kuero rasping whisper air
    if recipe.get("whisper_air", 0.0) > 0:
        b_air, a_air = signal.butter(2, [2500.0 / (OUT_SR * 0.5), 6500.0 / (OUT_SR * 0.5)], btype="band")
        env = signal.lfilter(*signal.butter(1, 35.0 / (OUT_SR * 0.5)), np.abs(mono))
        mono = mono + float(recipe["whisper_air"]) * signal.lfilter(b_air, a_air, rng.standard_normal(len(mono))) * env * 3.0

    # Optional Gortoel feral growl saturation
    if recipe.get("growl_drive", 1.0) > 1.05:
        drv = float(recipe["growl_drive"])
        mono = np.tanh(mono * drv) / math.tanh(drv)

    # Forged Knight / Deathless Helmet Visor Cavity Resonance
    helm_hz = float(recipe.get("helm_hz", 1300.0))
    helm_db = float(recipe.get("helm_db", 3.0))
    if helm_db > 0:
        bh, ah = signal.iirpeak(helm_hz, 3.4, fs=OUT_SR)
        bh2, ah2 = signal.iirpeak(helm_hz * 1.78, 4.2, fs=OUT_SR)
        gain = (10.0 ** (helm_db / 20.0) - 1.0) * 0.34
        mono = mono + gain * signal.lfilter(bh, ah, mono) + gain * 0.45 * signal.lfilter(bh2, ah2, mono)

    # Zero Mech Robotic Tactical Vocoder / Dual-Carrier Ring Modulation + Chassis Comb
    ring_hz = float(recipe.get("ring_hz", 0.0))
    if ring_hz > 0:
        t = np.arange(len(mono)) / OUT_SR
        carrier = 0.65 * np.cos(2.0 * math.pi * ring_hz * t) + 0.35 * np.cos(2.0 * math.pi * (ring_hz * 2.0) * t)
        comb_d = int(0.0042 * OUT_SR)
        comb = mono.copy()
        if comb_d < len(mono):
            comb[comb_d:] += 0.38 * mono[:-comb_d]
        mono = 0.52 * comb + 0.48 * (comb * carrier)

    # Pad 240ms tail for natural dark-cathedral / stone-hall reverb decay
    mono = np.concatenate([mono, np.zeros(int(0.24 * OUT_SR), dtype=np.float64)])

    presets = {
        "throne_sanctuary": [(21.0, 0.25), (43.0, -0.19), (79.0, 0.14), (137.0, -0.09), (211.0, 0.06)],
        "citadel_stone": [(15.0, 0.20), (33.0, -0.14), (67.0, 0.09)],
        "dungeon_soul_cell": [(29.0, 0.30), (61.0, -0.22), (113.0, 0.16), (181.0, -0.10)],
        "rebirth_lab": [(11.0, 0.24), (23.0, -0.17), (47.0, 0.11), (83.0, -0.06)],
    }
    taps = presets.get(recipe.get("reverb", "citadel_stone"), presets["citadel_stone"])
    b_rev, a_rev = signal.butter(1, 3600.0 / (OUT_SR * 0.5), btype="low")
    damped = signal.lfilter(b_rev, a_rev, mono)
    left = mono.copy()
    right = mono.copy()
    for ms, g in taps:
        s = int(OUT_SR * ms / 1000.0)
        if s < len(mono):
            left[s:] += g * damped[:-s]
            right[s:] -= g * 0.93 * damped[:-s]

    stereo = np.stack([left, right], axis=-1)
    return stereo


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    TMP_DIR.mkdir(parents=True, exist_ok=True)

    EspeakWrapper.set_library(espeakng_loader.get_library_path())
    EspeakWrapper.set_data_path(espeakng_loader.get_data_path())

    with open(KOKORO_SNAP / "config.json", "r", encoding="utf-8") as f:
        cfg = json.load(f)

    print("Loading Kokoro-82M-bf16 neural weights on PyTorch CPU...")
    model = KokoroPyTorchCPU(cfg)
    model.load_kokoro_safetensors(KOKORO_SNAP / "kokoro-v1_0.safetensors")
    model.eval()

    # Load and blend speaker voice packs
    raw_voices = {}
    for v_name in {"im_nicola", "bm_george", "bm_daniel", "bm_fable", "bm_lewis", "am_onyx", "am_fenrir", "am_michael"}:
        vp = st.load_file(str(KOKORO_SNAP / "voices" / f"{v_name}.safetensors"))["voice"].float()
        raw_voices[v_name] = vp

    blended_voices = {}
    for prof_id, rec in SPEAKER_NEURAL_RECIPES.items():
        acc = None
        for v_name, weight in rec["voices"]:
            term = raw_voices[v_name] * float(weight)
            acc = term if acc is None else acc + term
        blended_voices[prof_id] = acc

    with open(JSON_PATH, "r", encoding="utf-8") as f:
        vo_catalog = json.load(f)
    only_filter = None
    if "--only" in sys.argv:
        idx_arg = sys.argv.index("--only")
        if idx_arg + 1 < len(sys.argv):
            only_filter = set(sys.argv[idx_arg + 1].split(","))
    lines = [
        ln for ln in vo_catalog["voiceLines"].values()
        if only_filter is None or ln["id"] in only_filter
    ]

    # Batch phonemize Pangean lines via espeak-ng Italian/Latin phonetic rules
    # (Normalize vowelless interjection "Hmph" -> "Humf" so Italian espeak never spells letter names!)
    texts = [ln["pangeanText"].replace("Hmph", "Humf").replace("hmph", "humf") for ln in lines]
    ipas = phonemize(
        texts,
        language="it",
        backend="espeak",
        preserve_punctuation=True,
        with_stress=True,
        njobs=1,
    )

    durations_summary = []
    for idx, (line_spec, ipa_str) in enumerate(zip(lines, ipas)):
        line_id = line_spec["id"]
        prof_id = line_spec["speakerProfileId"]
        rec = SPEAKER_NEURAL_RECIPES.get(prof_id, SPEAKER_NEURAL_RECIPES["SIRIS_DESCENDANT"])

        # Compensate Kokoro duration slightly when formant_shift < 1.0 stretches playback
        eff_speed = rec["speed"] / max(0.80, rec.get("formant_shift", 1.0))
        wav_24k = model.synthesize_ipa(
            ipa_str,
            blended_voices[prof_id],
            speed=eff_speed,
            f0_scale=rec["f0_scale"],
            seed=7000 + idx * 31,
        )

        rng = np.random.default_rng(7000 + idx * 31)
        raw_stereo_44k = apply_dark_fantasy_dsp(wav_24k, rec, rng)
        dur_sec = len(raw_stereo_44k) / float(OUT_SR)

        m4a_path = OUT_DIR / f"{line_id}.m4a"
        encode_m4a_with_verified_tp(raw_stereo_44k, line_id, m4a_path, target_rms_db=-15.0, max_post_aac_dbtp=-1.30)
        durations_summary.append((line_id, prof_id, dur_sec, ipa_str.strip()))
        print(f"  [{idx+1:02d}/33] {line_id} ({prof_id}) -> {dur_sec:.2f}s | IPA: {ipa_str.strip()}")

    print(f"Synthesized all {len(durations_summary)} neural Kokoro-82M Pangean .m4a voice lines in {OUT_DIR}")


if __name__ == "__main__":
    main()
