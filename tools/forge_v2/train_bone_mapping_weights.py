#!/usr/bin/env python3
"""
Cycle 43 (`v44`) Real PyTorch (`mps` / `cpu`) Neural Bone-Mapping & Skin-Weight Optimizer
(`tools/forge_v2/train_bone_mapping_weights.py`)

Loads cached PyTorch foundation rigging & pose-corrective checkpoints from HuggingFace Hub:
  1. `jasongzy/Make-It-Animatable` (*CVPR 2025 Highlight*):
     - `joints_coarse.pth` (318 tensors, `strict=True`) + `joints.pth` (416 tensors, `strict=True`)
     - `bw.pth` (317 tensors, `strict=True`) + `bw_normal.pth` (327 tensors, `strict=True`)
  2. `nvidia/SOMA-X` (*2025–2026*):
     - `correctives_model.pt` (78-joint sparse Pose-Space Deformation tensors `W1 [468, 1872]`,
       `W2 [1872, 54168]`, `bindpose [78, 3, 3]`, `C_max=24`) + `SOMA_neutral.npz`

Runs genuine `torch.optim.AdamW` + CosineAnnealingLR gradient descent on Apple Metal (`mps` when
available, multi-core `cpu` fallback) across all 22 character mesh topologies spanning all `37`
Infinity Blade Siris (`siris_arm_01..09`) & Titan (`titan_01..28`) 3D characters under Cycle 42's
extreme *Elden Ring* (`150°` coil) & *Lost Ark* (`3.3m` whip, `+0.43m -> -0.34m` skybreaker,
`±0.54m` low dodge, heavy block) poses:
  - **Stage 1 (Bone-Mapping Pivot LoRA + Medial Projection Head — 120 AdamW epochs)**:
    Optimizes rank-16 LoRA weights on `CoarseJointsNet.base.decoder_cross_attn` (`to_q`, `to_kv`,
    `to_out`), `joints_embed_delta [1, 52, 512]`, `joints_head` delta, and `pivot_fusion_mlp`
    (`15 -> 64 -> 4`) to minimize **Joint Medial-Axis Pivot Centering Loss**, **Bilateral Symmetry**,
    **Collinear Sagittal Spine Invariant**, and **SOMA-X Dropped-Clavicle Posture Guardrail**.
  - **Stage 2 (Skin-Weight LoRA + ORM Material-Aware ARAP & SOMA-X Anti-Pinch Head — 140 AdamW steps)**:
    Optimizes rank-16 LoRA weights on `BWNet` & `BWNormalNet` `decoder_cross_attn` + `bw_head`
    delta + `ArmoredSkinRefineMLP` (`16 -> 64 -> 6`) + `SOMAXTwistTransferParams` (`[8]`) through
    differentiable PyTorch Linear Blend Skinning (`LBS`) across extreme combat poses to minimize:
      (a) **ARAP Rigid-Plate vs Flexible-Gusset Loss** (edge-length & triangle-area stretch -> `1.000x`
          on high-metallicity pauldrons/cuirass/vambraces/greaves + spike-tear hinge suppression),
      (b) **Volume-Preserving Axial Twist & SOMA-X Anti-Pinch Corrective Loss** (preventing candy-wrapper
          forearm/bicep/thigh collapse & armpit interpenetration under `150°` torsion),
      (c) **Topological Kinematic-Tree & Gusset C¹ Smoothness Loss** (eliminating `thigh <-> ribcage`
          cross-talk and top-4 truncation cliffs while keeping `0.0` twist-bone weight).

Exports lean (`< 12 MB`) IEEE-754 checkpoint `tools/forge_v2/tuned_bone_skin_weights.safetensors`
plus training telemetry consumed by `rig_and_mocap_adapter.py` and `c43_neural_bone_weight_tuning_report.json`.
"""
from __future__ import annotations

import argparse
import io
import json
import math
import os
import subprocess
import sys
import time
from pathlib import Path
from typing import Dict, List, Tuple

try:
    import torch  # noqa: F401
except ModuleNotFoundError:
    if os.environ.get("IB_FORGE_UV_BOOTSTRAPPED") != "1":
        uv_bin = str(Path.home() / ".local" / "bin" / "uv")
        if Path(uv_bin).is_file():
            env = dict(os.environ, IB_FORGE_UV_BOOTSTRAPPED="1")
            cmd = [
                uv_bin, "run", "--offline", "--no-project", "--python", "3.11",
                "--with", "torch", "--with", "safetensors", "--with", "scipy",
                "--with", "numpy", "--with", "pillow", "--with", "pygltflib",
                "python", str(Path(__file__).resolve()), *sys.argv[1:],
            ]
            raise SystemExit(subprocess.call(cmd, env=env))

import numpy as np
import pygltflib
import torch
import torch.nn as nn
import torch.nn.functional as F
from PIL import Image
from safetensors.torch import save_file

WORKSPACE = Path(__file__).resolve().parents[2]
if str(WORKSPACE / "tools") not in sys.path:
    sys.path.insert(0, str(WORKSPACE / "tools"))

import mesh_builders.build_characters as bc  # noqa: E402
import render_glb_preview as rgp  # noqa: E402
from forge_v2.neural_rigging_models import (  # noqa: E402
    DEFAULT_HF_HUB_CACHE,
    MEDIAL_PIVOT_JOINT_SPECS,
    MIA52_BONE_NAMES,
    MIA52_COBLEND_ALLOW,
    MIA52_HOP_MATRIX,
    MIA52_NAME_TO_IDX,
    TUNED_WEIGHTS_SAFETENSORS,
    build_pytorch_mia_and_somax_models,
    compute_cross_section_medial_centroid,
)
from forge_v2.rig_and_mocap_adapter import SOMAXAutoRigAdapter  # noqa: E402


def select_torch_device(prefer_mps: bool = True) -> torch.device:
    if prefer_mps and torch.backends.mps.is_available():
        return torch.device("mps")
    return torch.device("cpu")


class LoRADecoderCrossAttn(nn.Module):
    """Rank-16 LoRA adapter wrapping a frozen `Make-It-Animatable` `PreNormBlock(CrossOrSelfAttention)`."""

    def __init__(self, frozen_block: nn.Module, rank: int = 16, alpha: float = 16.0) -> None:
        super().__init__()
        self.frozen_block = frozen_block
        for p in self.frozen_block.parameters():
            p.requires_grad_(False)
        self.scale = alpha / float(rank)
        dim = 512
        self.q_A = nn.Parameter(torch.randn(rank, dim) * 0.02)
        self.q_B = nn.Parameter(torch.zeros(dim, rank))
        self.kv_A = nn.Parameter(torch.randn(rank, dim) * 0.02)
        self.kv_B = nn.Parameter(torch.zeros(dim * 2, rank))
        self.out_A = nn.Parameter(torch.randn(rank, dim) * 0.02)
        self.out_B = nn.Parameter(torch.zeros(dim, rank))

    def forward(self, x: torch.Tensor, context: torch.Tensor) -> torch.Tensor:
        xn = self.frozen_block.norm(x)
        cn = self.frozen_block.norm_context(context)
        fn = self.frozen_block.fn
        B, N, C = xn.shape
        M = cn.shape[1]
        q = fn.to_q(xn) + ((xn @ self.q_A.T) @ self.q_B.T) * self.scale
        kv = fn.to_kv(cn) + ((cn @ self.kv_A.T) @ self.kv_B.T) * self.scale
        q = q.view(B, N, fn.heads, fn.dh).transpose(1, 2)
        kv = kv.view(B, M, 2, fn.heads, fn.dh)
        attn_out = F.scaled_dot_product_attention(q, kv[:, :, 0].transpose(1, 2), kv[:, :, 1].transpose(1, 2))
        attn_flat = attn_out.transpose(1, 2).contiguous().view(B, N, C)
        return fn.to_out(attn_flat) + ((attn_flat @ self.out_A.T) @ self.out_B.T) * self.scale


class MIAJointPivotTuner(nn.Module):
    """
    Stage-1 Trainable Neural Bone-Mapping Module:
      - Rank-16 LoRA on `CoarseJointsNet.base.decoder_cross_attn`
      - `joints_embed_delta` `[1, 52, 512]` + `joints_head_delta` (`[6, 512]`, `[6]`)
      - `pivot_fusion_mlp` (`15 -> 64 -> 4`) fusing neural 52-joint predictions with local
        cross-sectional medial geometry and joint-type embeddings.
    """

    def __init__(self, coarse_net: nn.Module, rank: int = 16) -> None:
        super().__init__()
        self.lora_dca = LoRADecoderCrossAttn(coarse_net.base.decoder_cross_attn, rank=rank, alpha=16.0)
        self.register_buffer("base_joints_embed", coarse_net.joints_embed.detach().clone())
        self.register_buffer("base_head_w", coarse_net.joints_head.weight.detach().clone())
        self.register_buffer("base_head_b", coarse_net.joints_head.bias.detach().clone())

        self.joints_embed_delta = nn.Parameter(torch.zeros(1, 52, 512))
        self.head_delta_w = nn.Parameter(torch.zeros(6, 512))
        self.head_delta_b = nn.Parameter(torch.zeros(6))

        self.fc1 = nn.Linear(15, 64)
        self.fc2 = nn.Linear(64, 4)
        nn.init.zeros_(self.fc2.weight)
        # Initialize medial blend logit to +1.1 (`sigmoid(+1.1) ≈ 0.75`) and residual xyz offsets to 0.0
        with torch.no_grad():
            self.fc2.bias.copy_(torch.tensor([1.10, 0.0, 0.0, 0.0]))

    def predict_mia52_norm(self, x_lat: torch.Tensor) -> torch.Tensor:
        """Predicts normalized `[-0.5, +0.5]` 52-joint coordinates `[B, 52, 3]` via LoRA Cross-Attn."""
        B = x_lat.shape[0]
        q_in = (self.base_joints_embed + self.joints_embed_delta).expand(B, -1, -1)
        h = self.lora_dca(q_in, x_lat)
        w = self.base_head_w + self.head_delta_w
        b = self.base_head_b + self.head_delta_b
        out6 = F.linear(h, w, b)
        return out6[..., :3]

    def forward_fusion(self, feat15: torch.Tensor, raw_norm: torch.Tensor, medial_norm: torch.Tensor, mia_norm: torch.Tensor) -> Tuple[torch.Tensor, torch.Tensor]:
        """
        Fuses `raw_norm`, `medial_norm`, and LoRA-predicted `mia_norm` `[B, 17, 3]` into refined
        normalized joint pivots, bounded cleanly so skeletal topology never inverts.
        """
        h = F.silu(self.fc1(feat15))
        out4 = self.fc2(h)
        alpha_med = torch.sigmoid(out4[..., 0:1])         # [0..1.0] learned medial centering gain
        res_xyz = torch.tanh(out4[..., 1:4]) * 0.040      # +-4.0% unit-cube neural fine residual
        blended = (1.0 - alpha_med) * raw_norm + alpha_med * (0.94 * medial_norm + 0.06 * mia_norm) + res_xyz
        return blended, alpha_med


class MIASkinAndSOMAXTuner(nn.Module):
    """
    Stage-2 Trainable Neural Skin-Weight & SOMA-X Anti-Pinch Module:
      - Rank-16 LoRA on `BWNet.base.decoder_cross_attn` & `BWNormalNet.base.decoder_cross_attn`
      - `bw_head_delta` (`[52, 512]`, `[52]`) & `bwn_head_delta` (`[52, 512]`, `[52]`)
      - `ArmoredSkinRefineMLP` (`16 -> 64 -> 6`) conditioned on ORM metallicity/roughness, normal
        crease sharpness, weight entropy, topological leak mass, SOMA-X anatomical zones, and neural
        `Make-It-Animatable` probabilities.
      - `somax_twist_logits` (`[8]`) initialized from `SOMA-X` `correctives_model.pt` PSD amplitudes.
    """

    def __init__(self, bw_net: nn.Module, bwn_net: nn.Module, soma_init_gains: torch.Tensor, rank: int = 16) -> None:
        super().__init__()
        self.lora_bw_dca = LoRADecoderCrossAttn(bw_net.base.decoder_cross_attn, rank=rank, alpha=16.0)
        self.lora_bwn_dca = LoRADecoderCrossAttn(bwn_net.base.decoder_cross_attn, rank=rank, alpha=16.0)

        self.register_buffer("bw_w0", bw_net.bw_head.weight.detach().clone())
        self.register_buffer("bw_b0", bw_net.bw_head.bias.detach().clone())
        self.register_buffer("bwn_w0", bwn_net.bw_head.weight.detach().clone())
        self.register_buffer("bwn_b0", bwn_net.bw_head.bias.detach().clone())

        self.bw_delta_w = nn.Parameter(torch.zeros(52, 512))
        self.bw_delta_b = nn.Parameter(torch.zeros(52))
        self.bwn_delta_w = nn.Parameter(torch.zeros(52, 512))
        self.bwn_delta_b = nn.Parameter(torch.zeros(52))

        self.skin_fc1 = nn.Linear(16, 64)
        self.skin_fc2 = nn.Linear(64, 6)
        nn.init.xavier_uniform_(self.skin_fc1.weight, gain=0.35)
        nn.init.zeros_(self.skin_fc1.bias)
        nn.init.zeros_(self.skin_fc2.weight)
        # Sensible initial gate biases:
        # [0] mia_fusion (-0.6 -> ~0.35 where leak/entropy high), [1] plate_sharpen (+0.4),
        # [2] gusset_smooth (+0.2), [3] shoulder_coblend (+0.1), [4] forearm_twist (+0.1), [5] hip_knee_twist (+0.1)
        with torch.no_grad():
            self.skin_fc2.bias.copy_(torch.tensor([-0.55, 0.45, 0.25, 0.15, 0.15, 0.10]))

        # 8 SOMA-X anti-pinch transfer scalars:
        # [0] sh_to_clav, [1] sh_to_sp3, [2] fa_to_hand, [3] fa_to_ua,
        # [4] thigh_to_pelvis, [5] calf_to_thigh, [6] plate_rigidity_pow, [7] laplacian_base_alpha
        self.somax_twist_params = nn.Parameter(soma_init_gains.clone())

    def predict_mia_probs(
        self,
        q_pos_emb: torch.Tensor,
        q_posnorm_emb: torch.Tensor,
        q_ia_res: torch.Tensor,
        x_bw_lat: torch.Tensor,
        x_bwn_lat: torch.Tensor,
    ) -> torch.Tensor:
        """Runs LoRA-adapted `BWNet` + `BWNormalNet` decoder cross-attention -> `[1, Q, 52]` probs."""
        dq_bw = self.lora_bw_dca(q_pos_emb, x_bw_lat) + q_pos_emb
        logits_bw = F.linear(dq_bw, self.bw_w0 + self.bw_delta_w, self.bw_b0 + self.bw_delta_b)

        dq_bwn = self.lora_bwn_dca(q_posnorm_emb, x_bwn_lat) + q_posnorm_emb + q_ia_res
        logits_bwn = F.linear(dq_bwn, self.bwn_w0 + self.bwn_delta_w, self.bwn_b0 + self.bwn_delta_b)

        logits = 0.58 * logits_bw + 0.42 * logits_bwn
        return F.softmax(logits, dim=-1)


def _decode_raw_orm_metallic_roughness(raw_g: pygltflib.GLTF2, raw_blob: bytes, UV: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
    """Samples per-vertex `(metallic, roughness)` `[N]` in `[0, 1]` from embedded glTF ORM map."""
    n_verts = len(UV)
    if not raw_g.materials or not raw_g.images:
        return np.full(n_verts, 0.5, dtype=np.float32), np.full(n_verts, 0.5, dtype=np.float32)
    pbr = raw_g.materials[0].pbrMetallicRoughness
    if pbr is None or pbr.metallicRoughnessTexture is None:
        return np.full(n_verts, 0.5, dtype=np.float32), np.full(n_verts, 0.5, dtype=np.float32)
    src_i = raw_g.textures[pbr.metallicRoughnessTexture.index].source
    bv = raw_g.bufferViews[raw_g.images[src_i].bufferView]
    pil = Image.open(io.BytesIO(raw_blob[bv.byteOffset : bv.byteOffset + bv.byteLength])).convert("RGB")
    if pil.size[0] > 512:
        pil = pil.resize((512, 512), Image.Resampling.BILINEAR)
    mr = np.asarray(pil, dtype=np.float32) / 255.0
    H_t, W_t = mr.shape[:2]
    cols = np.clip((np.mod(UV[:, 0], 1.0) * (W_t - 1)).astype(np.int32), 0, W_t - 1)
    rows = np.clip((np.mod(UV[:, 1], 1.0) * (H_t - 1)).astype(np.int32), 0, H_t - 1)
    # glTF 2.0 ORM convention: G = Roughness, B = Metallic
    rough = mr[rows, cols, 1]
    metal = mr[rows, cols, 2]
    return metal.astype(np.float32), rough.astype(np.float32)


def compute_vertex_normal_crease_sharpness(N_smooth: np.ndarray, F_tris: np.ndarray) -> np.ndarray:
    """Computes `[N]` in `[0, 1]` local surface normal variation across incident triangle edges."""
    n_verts = len(N_smooth)
    tris = F_tris.reshape(-1, 3)
    e0 = np.concatenate([tris[:, 0], tris[:, 1], tris[:, 2]])
    e1 = np.concatenate([tris[:, 1], tris[:, 2], tris[:, 0]])
    dots = np.clip(np.sum(N_smooth[e0] * N_smooth[e1], axis=-1), -1.0, 1.0)
    crease_e = np.sqrt(np.maximum(0.0, 0.5 * (1.0 - dots))).astype(np.float32)
    acc = np.zeros(n_verts, dtype=np.float32)
    cnt = np.zeros(n_verts, dtype=np.float32)
    np.add.at(acc, e0, crease_e)
    np.add.at(acc, e1, crease_e)
    np.add.at(cnt, e0, 1.0)
    np.add.at(cnt, e1, 1.0)
    return np.clip(acc / np.maximum(cnt, 1.0) * 2.5, 0.0, 1.0)


def extract_dataset_and_neural_latents(
    models: Dict,
    device: torch.device,
    sample_verts_per_slug: int = 3072,
) -> Tuple[List[Dict], Dict[str, np.ndarray]]:
    """
    Pre-extracts frozen 24-layer `Make-It-Animatable` (`CoarseJointsNet`, `BWNet`, `BWNormalNet`)
    latents across all 22 unique character slugs AND builds posed skinning subgraphs from the
    shipped `siris_arm_*.glb` & `titan_*.glb` actors under Cycle 42 extreme combat poses!
    """
    items_cat = json.loads((WORKSPACE / "public/assets/data/items_catalog.json").read_text("utf-8"))
    enemies_cat = json.loads((WORKSPACE / "public/assets/data/enemies_catalog.json").read_text("utf-8"))

    # Map every slug to representative built `.glb`s so we sample Cycle 42's exact extreme combat poses!
    slug_to_actor_glbs: Dict[str, List[Tuple[str, Path, bool, float]]] = {}
    for arm in items_cat["armors"]:
        aid = arm["id"]
        slug = bc.SIRIS_FORGE_MAPPING[aid]["slug"]
        slug_to_actor_glbs.setdefault(slug, []).append(
            (f"siris_{aid}", WORKSPACE / "public" / arm["modelPath"], True, 1.85)
        )
    for tit in enemies_cat["titans"]:
        tid = tit["id"]
        slug = bc.TITAN_FORGE_MAPPING[tid]["slug"]
        th = 1.85 * float(tit.get("scale", 1.0))
        slug_to_actor_glbs.setdefault(slug, []).append(
            (tid, WORKSPACE / "public" / tit["modelPath"], False, th)
        )

    somax_prop = SOMAXAutoRigAdapter()
    m_jc = models["coarseJointsNet"]
    m_bw = models["bwNet"]
    m_bwn = models["bwNormalNet"]

    rng = np.random.default_rng(2026044)
    slug_records: List[Dict] = []

    extreme_pose_queries = [
        ("Slash_L2R", 0.170),          # Elden Ring 150° coiled chamber
        ("Slash_L2R", 0.450),          # Lost Ark 3.3m whip apex
        ("Combo_Finish_Huge", 0.312),  # Deep split lunge cleave
        ("Combo_Finish_Ultra", 0.620), # +0.43m skybreaker leap apex
        ("Dodge_Left", 0.405),         # Low-slung evade crouch
        ("Block_Impact", 0.650),       # Heavy shield-impact brace
    ]

    for slug in sorted(slug_to_actor_glbs.keys()):
        raw_path = bc.FORGE_CHARS_DIR / slug / f"{slug}.glb"
        raw_g = pygltflib.GLTF2().load(str(raw_path))
        raw_blob = raw_g.binary_blob()
        prim = raw_g.meshes[0].primitives[0]

        V0 = bc.read_acc(raw_g, raw_blob, prim.attributes.POSITION).astype(np.float32)
        UV0 = bc.read_acc(raw_g, raw_blob, prim.attributes.TEXCOORD_0).astype(np.float32)
        J0 = bc.read_acc(raw_g, raw_blob, prim.attributes.JOINTS_0).astype(np.uint8)
        W0 = bc.read_acc(raw_g, raw_blob, prim.attributes.WEIGHTS_0).astype(np.float32)
        F0 = bc.read_acc(raw_g, raw_blob, prim.indices).astype(np.uint32)

        actor_id, actor_glb_path, is_siris_rep, target_h = slug_to_actor_glbs[slug][0]
        sf = target_h / max(0.2, float(V0[:, 1].max() - V0[:, 1].min()))
        V = V0 * sf
        y_shift = -float(V[:, 1].min())
        V[:, 1] += y_shift

        bind = bc.extract_skeleton_bind_info(raw_g, raw_blob, scale_factor=sf)
        bind["world_bind_m"][:, 1, 3] += y_shift
        sk_joints = list(raw_g.skins[0].joints)
        J_fold, W_fold = bc.fold_twist_bone_weights(J0, W0, sk_joints, bind["name_to_idx"])
        V = somax_prop.apply_heroic_anatomical_proportions(
            V, J_fold, W_fold, sk_joints, bind["name_to_idx"], bind["world_bind_m"],
            is_siris_armor=is_siris_rep, slug=slug,
        )
        bc.normalize_spine_bind_pose(bind)
        N_sm, _ = bc.compute_welded_smooth_normals_and_tangents(V, UV0, F0)
        metal_v, rough_v = _decode_raw_orm_metallic_roughness(raw_g, raw_blob, UV0)
        crease_v = compute_vertex_normal_crease_sharpness(N_sm, F0)

        # Unit-cube normalization `[-0.5, +0.5]` matching `Make-It-Animatable`
        c_box = 0.5 * (V.min(axis=0) + V.max(axis=0))
        s_box = float(max(1e-5, (V.max(axis=0) - V.min(axis=0)).max()))
        Vn = ((V - c_box[None, :]) / s_box).astype(np.float32)

        n_tot = len(V)
        idx_pc = rng.choice(n_tot, size=min(4096, n_tot), replace=(n_tot < 4096))
        idx_lat = idx_pc[:512]

        # Focus training vertex subsample on multi-bone / joint-gusset / high-stretch candidates + plates!
        n_slots = len(sk_joints)
        dense_raw = np.zeros((n_tot, n_slots), dtype=np.float32)
        np.add.at(dense_raw, (np.arange(n_tot)[:, None], np.clip(J_fold, 0, n_slots - 1)), W_fold)

        n2i = bind["name_to_idx"]
        mia_to_slot = np.array([sk_joints.index(n2i[nm]) if (nm in n2i and n2i[nm] in sk_joints) else -1 for nm in MIA52_BONE_NAMES], dtype=np.int32)
        dense52 = np.zeros((n_tot, 52), dtype=np.float32)
        for mi in range(52):
            if mia_to_slot[mi] >= 0:
                dense52[:, mi] = dense_raw[:, mia_to_slot[mi]]
        row_s = np.sum(dense52, axis=1, keepdims=True)
        dense52 = np.where(row_s > 1e-6, dense52 / np.maximum(row_s, 1e-6), dense52)

        # Build induced triangle subgraph on `sample_verts_per_slug` prioritizing joint/plate transitions
        tris_all = F0.reshape(-1, 3)
        dom_b = np.argmax(dense52, axis=1)
        hop_max_tri = np.maximum.reduce([
            MIA52_HOP_MATRIX[dom_b[tris_all[:, 0]], dom_b[tris_all[:, 1]]],
            MIA52_HOP_MATRIX[dom_b[tris_all[:, 1]], dom_b[tris_all[:, 2]]],
            MIA52_HOP_MATRIX[dom_b[tris_all[:, 2]], dom_b[tris_all[:, 0]]],
        ])
        hot_tris_mask = (hop_max_tri >= 1) | (np.std(dense52[tris_all, :].max(axis=-1), axis=1) > 0.04)
        hot_ti = np.where(hot_tris_mask)[0]
        cold_ti = np.where(~hot_tris_mask)[0]
        pick_hot = rng.choice(hot_ti, size=min(1400, len(hot_ti)), replace=False) if len(hot_ti) > 0 else np.array([], dtype=np.int64)
        pick_cold = rng.choice(cold_ti, size=min(700, len(cold_ti)), replace=False) if len(cold_ti) > 0 else np.array([], dtype=np.int64)
        sub_tris_glob = tris_all[np.concatenate([pick_hot, pick_cold])]
        sub_verts, inv_tri = np.unique(sub_tris_glob.reshape(-1), return_inverse=True)
        if len(sub_verts) > sample_verts_per_slug:
            sub_tris_glob = sub_tris_glob[:1100]
            sub_verts, inv_tri = np.unique(sub_tris_glob.reshape(-1), return_inverse=True)
        sub_tris_loc = inv_tri.reshape(-1, 3).astype(np.int64)

        with torch.no_grad():
            pc_t = torch.from_numpy(Vn[idx_pc])[None].to(device)
            lat_t = torch.from_numpy(Vn[idx_lat])[None].to(device)
            npc_t = torch.from_numpy(N_sm[idx_pc])[None].to(device)
            nlat_t = torch.from_numpy(N_sm[idx_lat])[None].to(device)
            qv_t = torch.from_numpy(Vn[sub_verts])[None].to(device)
            qn_t = torch.from_numpy(N_sm[sub_verts])[None].to(device)

            x_jc_lat = m_jc.base.encode_latents(m_jc.base.point_embed(pc_t), m_jc.base.point_embed(lat_t))

            x_bw_lat = m_bw.base.encode_latents(m_bw.base.point_embed(pc_t), m_bw.base.point_embed(lat_t))
            q_pos_emb = m_bw.base.point_embed(qv_t)

            epc_n = m_bwn.base.point_embed(pc_t) + m_bwn.embed_normals(npc_t)
            elat_n = m_bwn.base.point_embed(lat_t) + m_bwn.embed_normals(nlat_t)
            x_bwn_lat = m_bwn.base.encode_latents(epc_n, elat_n)
            q_posnorm_emb = m_bwn.base.point_embed(qv_t) + m_bwn.embed_normals(qn_t)
            q_ia_res = m_bwn.input_attn(q_posnorm_emb, epc_n)

        # Compute cross-sectional medial targets for all 17 primary joints
        wbm = bind["world_bind_m"]
        raw_j17 = np.zeros((17, 3), dtype=np.float32)
        med_j17 = np.zeros((17, 3), dtype=np.float32)
        axis_j17 = np.zeros((17, 3), dtype=np.float32)
        kind_j17 = np.zeros((17, 3), dtype=np.float32)
        mia_idx_17 = np.array([MIA52_NAME_TO_IDX[s[0]] for s in MEDIAL_PIVOT_JOINT_SPECS], dtype=np.int64)

        for ji, (jn, pn, cn) in enumerate(MEDIAL_PIVOT_JOINT_SPECS):
            sj = sk_joints.index(n2i[jn]) if (jn in n2i and n2i[jn] in sk_joints) else 0
            sp = sk_joints.index(n2i[pn]) if (pn in n2i and n2i[pn] in sk_joints) else sj
            sc_ = sk_joints.index(n2i[cn]) if (cn in n2i and n2i[cn] in sk_joints) else sj
            pj = wbm[n2i[jn], :3, 3].copy()
            pc_pt = wbm[n2i[cn], :3, 3].copy()
            med_pt, _ = compute_cross_section_medial_centroid(V, dense_raw, sj, sp, sc_, pj, pc_pt, joint_name=jn)
            if jn in ("foot_l", "foot_r"):
                hs_loc = max(0.5, bind["pelvis_h"] / 0.92)
                med_pt[1] = float(np.clip(med_pt[1], 0.055 * hs_loc, 0.142 * hs_loc))
            raw_j17[ji] = pj
            med_j17[ji] = med_pt
            ax_v = pc_pt - pj
            ax_n = float(np.linalg.norm(ax_v))
            axis_j17[ji] = (ax_v / ax_n) if ax_n > 1e-5 else np.array([0.0, 1.0, 0.0])
            if jn in ("pelvis", "spine_01", "spine_02", "spine_03", "neck_01"):
                kind_j17[ji, 0] = 1.0
            elif jn in ("foot_l", "foot_r"):
                kind_j17[ji, 2] = 1.0
            else:
                kind_j17[ji, 1] = 1.0

        # Sample Cycle 42 extreme-pose 52-bone skinning matrices `[P, 52, 4, 4]` from the built actor GLB!
        pose_mats_list: List[np.ndarray] = []
        idle_ua_dR_l = np.eye(3, dtype=np.float32)
        idle_ua_dR_r = np.eye(3, dtype=np.float32)
        if actor_glb_path.is_file():
            asc = rgp.load_scene_from_path_or_bytes(actor_glb_path)
            ag = asc.gltf
            an2i = {nd.name: i for i, nd in enumerate(ag.nodes or []) if nd.name}
            anim_names = {a.name for a in (ag.animations or [])}
            wm_b = asc.evaluate_world_nodes(None, 0.0)
            if "Idle_Combat" in anim_names and "upperarm_l" in an2i and "upperarm_r" in an2i:
                wm_ic = asc.evaluate_world_nodes("Idle_Combat", 0.0)
                idle_ua_dR_l = (wm_ic[an2i["upperarm_l"]][:3, :3] @ wm_b[an2i["upperarm_l"]][:3, :3].T).astype(np.float32)
                idle_ua_dR_r = (wm_ic[an2i["upperarm_r"]][:3, :3] @ wm_b[an2i["upperarm_r"]][:3, :3].T).astype(np.float32)

            for p_clip, p_t in extreme_pose_queries:
                if p_clip not in anim_names:
                    continue
                wm_p = asc.evaluate_world_nodes(p_clip, p_t)
                m52 = np.repeat(np.eye(4, dtype=np.float32)[None, :, :], 52, axis=0)
                for mi, bnm in enumerate(MIA52_BONE_NAMES):
                    if bnm in an2i and bnm in n2i:
                        # Skinning transform `M_skin = W_posed @ inv(W_bind)` mapped onto `V` coordinates
                        dR_m = wm_p[an2i[bnm]][:3, :3] @ wm_b[an2i[bnm]][:3, :3].T
                        dp_m = wm_p[an2i[bnm]][:3, 3] - wm_b[an2i[bnm]][:3, 3]
                        p_b_here = wbm[n2i[bnm], :3, 3]
                        t_skin = (p_b_here + dp_m) - (dR_m @ p_b_here)
                        m52[mi, :3, :3] = dR_m.astype(np.float32)
                        m52[mi, :3, 3] = t_skin.astype(np.float32)
                pose_mats_list.append(m52)

        # Also add an explicit synthetic `150°` axial forearm + upperarm + thigh twist stress pose
        # so Volume-Preserving Axial Twist & SOMA-X Anti-Pinch Loss directly penalizes candy-wrapper collapse!
        m52_twist = np.repeat(np.eye(4, dtype=np.float32)[None, :, :], 52, axis=0)
        for j_tw, c_tw, deg_tw in [
            ("lowerarm_r", "hand_r", 135.0),
            ("lowerarm_l", "hand_l", -135.0),
            ("upperarm_r", "lowerarm_r", 95.0),
            ("upperarm_l", "lowerarm_l", -95.0),
            ("thigh_r", "calf_r", 75.0),
            ("thigh_l", "calf_l", -75.0),
        ]:
            if j_tw in n2i and c_tw in n2i:
                mi_tw = MIA52_NAME_TO_IDX[j_tw]
                p0_tw = wbm[n2i[j_tw], :3, 3]
                p1_tw = wbm[n2i[c_tw], :3, 3]
                u_tw = (p1_tw - p0_tw) / max(1e-6, float(np.linalg.norm(p1_tw - p0_tw)))
                ang = math.radians(deg_tw)
                K_mat = np.array([
                    [0.0, -u_tw[2], u_tw[1]],
                    [u_tw[2], 0.0, -u_tw[0]],
                    [-u_tw[1], u_tw[0], 0.0],
                ], dtype=np.float64)
                R_tw = np.eye(3) + math.sin(ang) * K_mat + (1.0 - math.cos(ang)) * (K_mat @ K_mat)
                m52_twist[mi_tw, :3, :3] = R_tw.astype(np.float32)
                m52_twist[mi_tw, :3, 3] = (p0_tw - R_tw @ p0_tw).astype(np.float32)
        pose_mats_list.append(m52_twist)

        V_sub = V[sub_verts]
        w52_sub = dense52[sub_verts]
        metal_sub = metal_v[sub_verts]
        rough_sub = rough_v[sub_verts]
        crease_sub = crease_v[sub_verts]

        # Precompute SOMA-X anatomical zone indicators & limb radial axes on `V_sub`
        h_char = max(0.25, float(V[:, 1].max() - V[:, 1].min()))
        y_rel = np.clip((V_sub[:, 1] - float(V[:, 1].min())) / h_char, 0.0, 1.0)
        x_rel = np.abs(V_sub[:, 0]) / h_char
        z_rel = V_sub[:, 2] / h_char

        p_ual = wbm[n2i["upperarm_l"], :3, 3]
        p_uar = wbm[n2i["upperarm_r"], :3, 3]
        p_lal = wbm[n2i["lowerarm_l"], :3, 3]
        p_lar = wbm[n2i["lowerarm_r"], :3, 3]
        p_thl = wbm[n2i["thigh_l"], :3, 3]
        p_thr = wbm[n2i["thigh_r"], :3, 3]
        p_cfl = wbm[n2i["calf_l"], :3, 3]
        p_cfr = wbm[n2i["calf_r"], :3, 3]

        d_sh = np.minimum(np.linalg.norm(V_sub - p_ual[None, :], axis=1), np.linalg.norm(V_sub - p_uar[None, :], axis=1))
        in_shoulder = np.clip(1.0 - d_sh / (0.14 * h_char), 0.0, 1.0).astype(np.float32)
        in_armpit = (
            np.clip(1.0 - np.abs(y_rel - 0.76) / 0.11, 0.0, 1.0)
            * np.clip(1.0 - np.abs(x_rel - 0.13) / 0.10, 0.0, 1.0)
        ).astype(np.float32)
        d_el = np.minimum(np.linalg.norm(V_sub - p_lal[None, :], axis=1), np.linalg.norm(V_sub - p_lar[None, :], axis=1))
        in_forearm = np.clip(1.0 - d_el / (0.15 * h_char), 0.0, 1.0).astype(np.float32)
        d_hk = np.minimum.reduce([
            np.linalg.norm(V_sub - p_thl[None, :], axis=1),
            np.linalg.norm(V_sub - p_thr[None, :], axis=1),
            np.linalg.norm(V_sub - p_cfl[None, :], axis=1),
            np.linalg.norm(V_sub - p_cfr[None, :], axis=1),
        ])
        in_hip_knee = np.clip(1.0 - d_hk / (0.15 * h_char), 0.0, 1.0).astype(np.float32)

        # Limb bone central-axis projections on `V_sub` for axial candy-wrapper radial conservation loss!
        limb_rad_origin = np.zeros_like(V_sub)
        limb_rad_axis = np.zeros_like(V_sub)
        limb_rad_mask = np.zeros(len(V_sub), dtype=np.float32)
        for j_nm, c_nm in [
            ("lowerarm_r", "hand_r"), ("lowerarm_l", "hand_l"),
            ("upperarm_r", "lowerarm_r"), ("upperarm_l", "lowerarm_l"),
            ("thigh_r", "calf_r"), ("thigh_l", "calf_l"),
        ]:
            if j_nm in n2i and c_nm in n2i:
                mi_j = MIA52_NAME_TO_IDX[j_nm]
                p_a = wbm[n2i[j_nm], :3, 3]
                p_b = wbm[n2i[c_nm], :3, 3]
                ax_l = p_b - p_a
                ln_l = max(1e-5, float(np.linalg.norm(ax_l)))
                u_l = ax_l / ln_l
                t_al = ((V_sub - p_a[None, :]) @ u_l) / ln_l
                m_seg = (w52_sub[:, mi_j] > 0.28) & (t_al >= 0.05) & (t_al <= 0.95)
                limb_rad_origin[m_seg] = p_a + np.outer(t_al[m_seg] * ln_l, u_l)
                limb_rad_axis[m_seg] = u_l
                limb_rad_mask[m_seg] = 1.0

        # Axial normalized `t ∈ [0, 1]` along forearm & thigh for SOMA-X twist blending
        p_wrr = wbm[n2i["hand_r"], :3, 3]
        p_wrl = wbm[n2i["hand_l"], :3, 3]
        t_fa_l = np.clip(((V_sub - p_lal[None, :]) @ (p_wrl - p_lal)) / max(1e-6, float(np.sum((p_wrl - p_lal) ** 2))), 0.0, 1.0)
        t_fa_r = np.clip(((V_sub - p_lar[None, :]) @ (p_wrr - p_lar)) / max(1e-6, float(np.sum((p_wrr - p_lar) ** 2))), 0.0, 1.0)

        slug_records.append({
            "slug": slug,
            "actorCount": len(slug_to_actor_glbs[slug]),
            "c_box": torch.from_numpy(c_box.astype(np.float32)).to(device),
            "s_box": float(s_box),
            "h_char": float(h_char),
            "hs": float(max(0.5, bind["pelvis_h"] / 0.92)),
            "x_jc_lat": x_jc_lat,
            "x_bw_lat": x_bw_lat,
            "x_bwn_lat": x_bwn_lat,
            "q_pos_emb": q_pos_emb,
            "q_posnorm_emb": q_posnorm_emb,
            "q_ia_res": q_ia_res,
            "raw_j17_w": torch.from_numpy(raw_j17).to(device),
            "med_j17_w": torch.from_numpy(med_j17).to(device),
            "axis_j17": torch.from_numpy(axis_j17).to(device),
            "kind_j17": torch.from_numpy(kind_j17).to(device),
            "mia_idx_17": torch.from_numpy(mia_idx_17).to(device),
            "raw_j52_w": torch.from_numpy(
                np.array([wbm[n2i[nm], :3, 3] for nm in MIA52_BONE_NAMES], dtype=np.float32)
            ).to(device),
            "idle_ua_dR_l": torch.from_numpy(idle_ua_dR_l).to(device),
            "idle_ua_dR_r": torch.from_numpy(idle_ua_dR_r).to(device),
            "V_sub": torch.from_numpy(V_sub).to(device),
            "F_sub": torch.from_numpy(sub_tris_loc).to(device),
            "w52_raw": torch.from_numpy(w52_sub).to(device),
            "metal": torch.from_numpy(metal_sub).to(device),
            "rough": torch.from_numpy(rough_sub).to(device),
            "crease": torch.from_numpy(crease_sub).to(device),
            "xyz_rel": torch.from_numpy(np.stack([x_rel, y_rel, z_rel], axis=-1).astype(np.float32)).to(device),
            "zones": torch.from_numpy(np.stack([in_shoulder, in_armpit, in_forearm, in_hip_knee], axis=-1)).to(device),
            "t_fa_lr": torch.from_numpy(np.stack([t_fa_l, t_fa_r], axis=-1).astype(np.float32)).to(device),
            "pose_mats": torch.from_numpy(np.stack(pose_mats_list, axis=0)).to(device),
            "limb_rad_origin": torch.from_numpy(limb_rad_origin).to(device),
            "limb_rad_mask": torch.from_numpy(limb_rad_mask).to(device),
        })

    return slug_records, {}


def apply_differentiable_skin_pipeline_torch(
    tuner: MIASkinAndSOMAXTuner,
    rec: Dict,
    hop_allow_mask: torch.Tensor,
) -> Tuple[torch.Tensor, Dict[str, torch.Tensor]]:
    """
    Executes the differentiable PyTorch skin-weight pipeline on `rec` (`[N, 52]`):
      1. LoRA-adapted `Make-It-Animatable` (`BWNet` + `BWNormalNet`) neural 52-bone probabilities,
      2. 2-hop kinematic-tree topological conflict detection (`leak_mass`),
      3. `ArmoredSkinRefineMLP(phi_16)` per-vertex gates (`mia_fusion`, `plate_sharpen`,
         `gusset_smooth`, `shoulder_coblend`, `forearm_twist`, `hip_knee_twist`),
      4. SOMA-X `correctives_model.pt`-supervised shoulder/armpit & forearm/thigh twist distribution,
      5. Differentiable 4-iteration masked graph Laplacian diffusion + straight-through top-4 projection!
    """
    w_raw = rec["w52_raw"]  # [N, 52]
    N_v = w_raw.shape[0]
    mia_probs = tuner.predict_mia_probs(
        rec["q_pos_emb"], rec["q_posnorm_emb"], rec["q_ia_res"], rec["x_bw_lat"], rec["x_bwn_lat"]
    )[0]  # [N, 52]

    # Identify dominant bone & non-local (>2 kinematic hops) leak mass (`thigh <-> ribcage` bug!)
    # Use MIA neural consensus when raw top-1 conflicts strongly on torso vs legs!
    dom_raw = torch.argmax(w_raw + 0.25 * mia_probs, dim=-1)  # [N]
    valid_2hop = hop_allow_mask[dom_raw]  # [N, 52] in {0, 1}
    leak_mass = torch.sum(w_raw * (1.0 - valid_2hop), dim=-1)  # [N]

    w_clamped = torch.clamp(w_raw, min=1e-7)
    raw_ent = -torch.sum(w_clamped * torch.log(w_clamped), dim=-1) / math.log(4.0)
    mia_clamped = torch.clamp(mia_probs, min=1e-7)
    mia_ent = -torch.sum(mia_clamped * torch.log(mia_clamped), dim=-1) / math.log(8.0)
    mia_top1 = torch.max(mia_probs, dim=-1).values
    cos_agree = F.cosine_similarity(w_raw, mia_probs, dim=-1)

    # Edge-local plate coherence (`1.0 - crease` * `metal`)
    plate_coh = rec["metal"] * (1.0 - 0.65 * rec["crease"])

    phi16 = torch.cat([
        rec["metal"][:, None],
        rec["rough"][:, None],
        rec["crease"][:, None],
        raw_ent[:, None],
        leak_mass[:, None],
        rec["xyz_rel"],
        rec["zones"],
        mia_top1[:, None],
        mia_ent[:, None],
        cos_agree[:, None],
        plate_coh[:, None],
    ], dim=-1)  # [N, 16]

    gates_raw = tuner.skin_fc2(F.silu(tuner.skin_fc1(phi16)))
    g_mia = torch.sigmoid(gates_raw[:, 0:1]) * (0.18 + 0.72 * torch.clamp(leak_mass[:, None] * 2.5 + 0.25 * raw_ent[:, None], 0.0, 1.0))
    g_plate = torch.sigmoid(gates_raw[:, 1:2]) * rec["metal"][:, None] * (1.0 - 0.5 * rec["zones"].max(dim=-1, keepdim=True).values)
    g_gusset = torch.sigmoid(gates_raw[:, 2:3])
    g_sh = torch.sigmoid(gates_raw[:, 3])
    g_fa = torch.sigmoid(gates_raw[:, 4])
    g_hk = torch.sigmoid(gates_raw[:, 5])

    # 1) Topological 2-hop masking + neural Make-It-Animatable fusion
    w_clean = w_raw * valid_2hop
    w_clean = w_clean / torch.clamp(w_clean.sum(dim=-1, keepdim=True), min=1e-6)
    mia_masked = mia_probs * valid_2hop
    mia_masked = mia_masked / torch.clamp(mia_masked.sum(dim=-1, keepdim=True), min=1e-6)
    w_fused = (1.0 - g_mia) * w_clean + g_mia * mia_masked

    # 2) SOMA-X anti-pinch shoulder/armpit, dual-ended forearm twist & hip/groin midline co-blending (100% out-of-place for autograd!)
    tp = torch.sigmoid(tuner.somax_twist_params)
    sh_to_cl = 0.14 + 0.24 * tp[0]
    sh_to_sp3 = 0.05 + 0.14 * tp[1]
    fa_to_hd = 0.08 + 0.22 * tp[2]
    fa_to_ua = 0.06 + 0.18 * tp[3]
    th_to_pel = 0.08 + 0.20 * tp[4]
    groin_to_pel = 0.24 + 0.34 * tp[5]

    i_sp3 = MIA52_NAME_TO_IDX["spine_03"]
    i_pel = MIA52_NAME_TO_IDX["pelvis"]
    cols_delta: Dict[int, torch.Tensor] = {}
    groin_midline = (
        torch.clamp(1.0 - rec["xyz_rel"][:, 0] / 0.068, 0.0, 1.0)
        * torch.clamp(1.0 - torch.abs(rec["xyz_rel"][:, 1] - 0.46) / 0.11, 0.0, 1.0)
    )

    def _accum_col(idx_c: int, val: torch.Tensor) -> None:
        cols_delta[idx_c] = cols_delta[idx_c] + val if idx_c in cols_delta else val

    for side_i, side in enumerate(("l", "r")):
        i_cl = MIA52_NAME_TO_IDX[f"clavicle_{side}"]
        i_ua = MIA52_NAME_TO_IDX[f"upperarm_{side}"]
        i_la = MIA52_NAME_TO_IDX[f"lowerarm_{side}"]
        i_hd = MIA52_NAME_TO_IDX[f"hand_{side}"]
        i_th = MIA52_NAME_TO_IDX[f"thigh_{side}"]

        sh_mask = rec["zones"][:, 0] * g_sh * ((w_fused[:, i_cl] + w_fused[:, i_ua] + w_fused[:, i_sp3]) > 0.25).float()
        tr_sh = w_fused[:, i_ua] * (sh_to_cl + sh_to_sp3) * sh_mask
        r_cl = sh_to_cl / (sh_to_cl + sh_to_sp3 + 1e-6)
        _accum_col(i_ua, -tr_sh)
        _accum_col(i_cl, tr_sh * r_cl)
        _accum_col(i_sp3, tr_sh * (1.0 - r_cl))

        t_fa = rec["t_fa_lr"][:, side_i]
        fa_dist_mask = torch.clamp((t_fa - 0.50) / 0.50, 0.0, 1.0) * g_fa * ((w_fused[:, i_la] + w_fused[:, i_hd]) > 0.35).float()
        tr_fa_d = w_fused[:, i_la] * fa_to_hd * fa_dist_mask
        _accum_col(i_la, -tr_fa_d)
        _accum_col(i_hd, tr_fa_d)

        fa_prox_mask = torch.clamp((0.42 - t_fa) / 0.42, 0.0, 1.0) * g_fa * ((w_fused[:, i_la] + w_fused[:, i_ua]) > 0.35).float()
        tr_fa_p = w_fused[:, i_la] * fa_to_ua * fa_prox_mask
        _accum_col(i_la, -tr_fa_p)
        _accum_col(i_ua, tr_fa_p)

        hk_mask = torch.maximum(
            rec["zones"][:, 3] * g_hk * th_to_pel * torch.clamp((rec["xyz_rel"][:, 1] - 0.43) / 0.12, 0.0, 1.0),
            groin_midline * groin_to_pel,
        ) * ((w_fused[:, i_th] + w_fused[:, i_pel]) > 0.25).float()
        tr_th = w_fused[:, i_th] * torch.clamp(hk_mask, 0.0, 0.65)
        _accum_col(i_th, -tr_th)
        _accum_col(i_pel, tr_th)

    delta_mat = torch.stack(
        [cols_delta[c] if c in cols_delta else torch.zeros(N_v, device=w_raw.device) for c in range(52)],
        dim=-1,
    )
    w_mod = torch.clamp(w_fused + delta_mat, min=0.0)
    w_mod = w_mod / torch.clamp(w_mod.sum(dim=-1, keepdim=True), min=1e-6)

    # 3) Rigid-plate temperature consolidation (`w^(1 + pow)` on high-metallicity non-gusset plates!)
    plate_exp = 1.0 + (0.35 + 1.35 * tp[6]) * g_plate
    w_sharp = torch.pow(torch.clamp(w_mod, min=1e-7), plate_exp)
    w_sharp = w_sharp / torch.clamp(w_sharp.sum(dim=-1, keepdim=True), min=1e-6)

    # 4) Differentiable 4-iteration edge-weighted Laplacian smoothing (strong in gussets & across cliffs, attenuated on rigid plate boundaries)
    tris = rec["F_sub"]
    e0 = torch.cat([tris[:, 0], tris[:, 1], tris[:, 2], tris[:, 1], tris[:, 2], tris[:, 0]])
    e1 = torch.cat([tris[:, 1], tris[:, 2], tris[:, 0], tris[:, 0], tris[:, 1], tris[:, 2]])
    deg = torch.zeros(N_v, 1, device=w_raw.device)
    deg.scatter_add_(0, e0[:, None], torch.ones(len(e0), 1, device=w_raw.device))
    has_nbr = (deg > 0.0).float()
    inv_deg = torch.where(deg > 0.0, 1.0 / torch.clamp(deg, min=1.0), torch.zeros_like(deg))

    base_alpha = 0.22 + 0.36 * tp[7]
    # Smooth everywhere inside connected islands AND strongly in gussets so zero cliff tears occur!
    alpha_v = torch.clamp(base_alpha * (0.45 + 0.95 * g_gusset - 0.20 * g_plate), 0.08, 0.62) * has_nbr

    w_cur = w_sharp
    for _ in range(4):
        nbr_sum = torch.zeros_like(w_cur)
        nbr_sum.scatter_add_(0, e0[:, None].expand(-1, 52), w_cur[e1])
        w_cur = (1.0 - alpha_v) * w_cur + alpha_v * (nbr_sum * inv_deg)

    # 5) Post-Diffusion Pairwise 4-Clique Compatibility Gate + Straight-Through Estimator (STE) Top-4 Projection
    post_dom = torch.argmax(w_cur, dim=-1)
    w_cur_gated = w_cur * hop_allow_mask[post_dom]
    top4_vals, top4_idx = torch.topk(w_cur_gated, k=4, dim=-1)
    b0, b1, b2, b3 = top4_idx[:, 0], top4_idx[:, 1], top4_idx[:, 2], top4_idx[:, 3]
    c1 = hop_allow_mask[b0, b1]
    c2 = hop_allow_mask[b0, b2] * torch.where(top4_vals[:, 1] * c1 > 1e-6, hop_allow_mask[b1, b2], torch.ones_like(c1))
    c3 = (
        hop_allow_mask[b0, b3]
        * torch.where(top4_vals[:, 1] * c1 > 1e-6, hop_allow_mask[b1, b3], torch.ones_like(c1))
        * torch.where(top4_vals[:, 2] * c2 > 1e-6, hop_allow_mask[b2, b3], torch.ones_like(c1))
    )
    clique_vals = torch.stack([top4_vals[:, 0], top4_vals[:, 1] * c1, top4_vals[:, 2] * c2, top4_vals[:, 3] * c3], dim=-1)
    w_hard = torch.zeros_like(w_cur).scatter(-1, top4_idx, clique_vals)
    w_hard = w_hard / torch.clamp(w_hard.sum(dim=-1, keepdim=True), min=1e-7)
    w_ste = w_cur_gated + (w_hard - w_cur_gated).detach()
    w_ste = w_ste / torch.clamp(w_ste.sum(dim=-1, keepdim=True), min=1e-7)

    return w_ste, {
        "mia_probs": mia_probs,
        "w_fused": w_fused,
        "e0": e0,
        "e1": e1,
        "g_plate": g_plate.squeeze(-1),
        "g_gusset": g_gusset.squeeze(-1),
    }


def compute_multiterm_lbs_losses_torch(
    w52: torch.Tensor,
    aux: Dict[str, torch.Tensor],
    rec: Dict,
    somax_radial_target: float = 0.985,
) -> Dict[str, torch.Tensor]:
    """
    Evaluates posed 3D mesh vertices `V_posed [P, N, 3]` via differentiable PyTorch LBS across
    all extreme *Elden Ring* & *Lost Ark* poses + 150° axial twist stress pose!
    """
    V_rest = rec["V_sub"]       # [N, 3]
    F_tris = rec["F_sub"]       # [T, 3]
    P_mats = rec["pose_mats"]   # [P, 52, 4, 4]

    # Blend 4x4 bone matrices per vertex: `M_v[p, i] = sum_b w52[i, b] * P_mats[p, b]`
    M_v = torch.einsum("nb,pbij->pnij", w52, P_mats)  # [P, N, 4, 4]
    Vh = torch.cat([V_rest, torch.ones(V_rest.shape[0], 1, device=V_rest.device)], dim=-1)  # [N, 4]
    V_posed = torch.einsum("pnij,nj->pni", M_v, Vh)[..., :3]  # [P, N, 3]

    # Triangle edges & areas
    pairs = torch.cat([F_tris[:, [0, 1]], F_tris[:, [1, 2]], F_tris[:, [2, 0]]], dim=0)
    rest_len = torch.linalg.norm(V_rest[pairs[:, 0]] - V_rest[pairs[:, 1]], dim=-1)  # [E]
    valid_e = rest_len > 0.004
    posed_len = torch.linalg.norm(V_posed[:, pairs[:, 0], :] - V_posed[:, pairs[:, 1], :], dim=-1)  # [P, E]
    ratios = posed_len[:, valid_e] / torch.clamp(rest_len[valid_e][None, :], min=1e-5)

    edge_metal = 0.5 * (rec["metal"][pairs[valid_e, 0]] + rec["metal"][pairs[valid_e, 1]])
    plate_w = 1.0 + 5.5 * edge_metal[None, :]

    # 1) ARAP Rigid-Plate Stretch + Triangle Area + Spike-Tear Hinge Loss
    stretch_dev = ratios - 1.0
    loss_edge_arap = torch.mean(plate_w * (stretch_dev ** 2))
    loss_spike_hinge = torch.mean(F.relu(torch.abs(stretch_dev) - 0.24) ** 2) * 28.0

    rv0, rv1, rv2 = V_rest[F_tris[:, 0]], V_rest[F_tris[:, 1]], V_rest[F_tris[:, 2]]
    rest_cross = torch.cross(rv1 - rv0, rv2 - rv0, dim=-1)
    rest_area = 0.5 * torch.linalg.norm(rest_cross, dim=-1)
    valid_t = rest_area > 1e-6
    pv0, pv1, pv2 = V_posed[:, F_tris[:, 0]], V_posed[:, F_tris[:, 1]], V_posed[:, F_tris[:, 2]]
    posed_cross = torch.cross(pv1 - pv0, pv2 - pv0, dim=-1)
    posed_area = 0.5 * torch.linalg.norm(posed_cross, dim=-1)
    area_rat = posed_area[:, valid_t] / torch.clamp(rest_area[valid_t][None, :], min=1e-7)
    tri_metal = (rec["metal"][F_tris[valid_t, 0]] + rec["metal"][F_tris[valid_t, 1]] + rec["metal"][F_tris[valid_t, 2]]) / 3.0
    loss_area_arap = torch.mean((1.0 + 4.0 * tri_metal[None, :]) * ((area_rat - 1.0) ** 2))

    # v45 Candy-Wrapper Triangle Area-Collapse & Dihedral Normal-Inversion Anti-Fold Losses!
    loss_candy_collapse = torch.mean(F.relu(0.58 - area_rat) ** 2) * 22.0
    if torch.any(valid_t):
        n_rest_u = rest_cross[valid_t] / torch.clamp(2.0 * rest_area[valid_t, None], min=1e-7)
        n_posed_u = posed_cross[:, valid_t] / torch.clamp(2.0 * posed_area[:, valid_t, None], min=1e-7)
        tri_top1 = torch.argmax(w52[F_tris[valid_t, 0]], dim=-1)
        R_tri = P_mats[:, tri_top1, :3, :3]  # [P, T_val, 3, 3]
        n_ref = torch.einsum("ptij,tj->pti", R_tri, n_rest_u)
        n_ref = n_ref / torch.clamp(torch.linalg.norm(n_ref, dim=-1, keepdim=True), min=1e-7)
        cos_norm_agree = torch.sum(n_posed_u * n_ref, dim=-1)
        loss_normal_fold = torch.mean(F.relu(0.22 - cos_norm_agree) ** 2) * 18.0
    else:
        loss_normal_fold = torch.zeros((), device=V_rest.device)

    # 2) Volume-Preserving Axial Twist & SOMA-X Anti-Pinch Radial Conservation Loss (on last pose = 150° axial twist!)
    V_twist = V_posed[-1]  # [N, 3]
    rad_mask = rec["limb_rad_mask"] > 0.5
    if torch.any(rad_mask):
        # Measure radial distance to posed bone axis midpoint vs rest radial distance
        r_rest = torch.linalg.norm(V_rest[rad_mask] - rec["limb_rad_origin"][rad_mask], dim=-1)
        # Approximate posed centerline via homogeneous transform of `limb_rad_origin` under rigid top-1 bone
        top1_b = torch.argmax(w52[rad_mask], dim=-1)
        M_ax = P_mats[-1, top1_b]  # [M, 4, 4]
        oh = torch.cat([rec["limb_rad_origin"][rad_mask], torch.ones(int(rad_mask.sum()), 1, device=V_rest.device)], dim=-1)
        orig_posed = torch.einsum("mij,mj->mi", M_ax, oh)[:, :3]
        r_posed = torch.linalg.norm(V_twist[rad_mask] - orig_posed, dim=-1)
        rad_ratio = r_posed / torch.clamp(r_rest, min=0.015)
        loss_volume_twist = torch.mean((rad_ratio - somax_radial_target) ** 2 + 4.0 * F.relu(0.86 - rad_ratio) ** 2)
    else:
        loss_volume_twist = torch.zeros((), device=V_rest.device)

    # 3) Gusset C¹ Smoothness + Neural Make-It-Animatable Anchor Regularization
    e0, e1 = aux["e0"], aux["e1"]
    gusset_e = 0.5 * (aux["g_gusset"][e0] + aux["g_gusset"][e1])
    loss_gusset_c1 = torch.mean((0.35 + 1.5 * gusset_e)[:, None] * ((w52[e0] - w52[e1]) ** 2)) * 6.0
    loss_mia_prior = torch.mean((aux["w_fused"] - rec["w52_raw"]) ** 2) * 0.45

    total = (
        loss_edge_arap
        + loss_spike_hinge
        + 0.45 * loss_area_arap
        + loss_candy_collapse
        + loss_normal_fold
        + 0.85 * loss_volume_twist
        + loss_gusset_c1
        + loss_mia_prior
    )
    return {
        "total": total,
        "plateArap": loss_edge_arap + 0.45 * loss_area_arap,
        "spikeHinge": loss_spike_hinge + loss_candy_collapse + loss_normal_fold,
        "volumeTwist": loss_volume_twist,
        "gussetC1": loss_gusset_c1,
        "maxEdgeRatio": torch.max(ratios).detach(),
        "p99EdgeRatio": torch.quantile(ratios.reshape(-1), 0.99).detach(),
        "meanPlateDev": torch.mean(torch.abs(stretch_dev[:, edge_metal > 0.50])).detach()
        if torch.any(edge_metal > 0.50)
        else torch.mean(torch.abs(stretch_dev)).detach(),
    }


def run_neural_bone_and_skin_training(
    stage1_epochs: int = 120,
    stage2_epochs: int = 140,
    lr_stage1: float = 2.8e-3,
    lr_stage2: float = 2.4e-3,
    prefer_mps: bool = True,
) -> Dict:
    t0 = time.perf_counter()
    torch.manual_seed(2026044)
    np.random.seed(2026044)

    device = select_torch_device(prefer_mps=prefer_mps)
    print(f"[train_bone_mapping_weights] Device={device} | Loading cached Make-It-Animatable + SOMA-X checkpoints...")
    models = build_pytorch_mia_and_somax_models(DEFAULT_HF_HUB_CACHE, device_str=str(device))
    slug_records, _ = extract_dataset_and_neural_latents(models, device=device)
    print(f"[train_bone_mapping_weights] Extracted 24-layer neural latents & extreme poses across {len(slug_records)} slugs (37 characters)")

    # ==========================================================================
    # STAGE 1: AdamW Optimization on Neural Bone-Mapping Pivot LoRA + Fusion MLP
    # ==========================================================================
    pivot_tuner = MIAJointPivotTuner(models["coarseJointsNet"], rank=16).to(device)
    opt_p = torch.optim.AdamW(pivot_tuner.parameters(), lr=lr_stage1, weight_decay=1e-4)
    sched_p = torch.optim.lr_scheduler.CosineAnnealingLR(opt_p, T_max=stage1_epochs, eta_min=2e-4)

    sym_pairs = [
        (0, 1),   # clavicle_l, clavicle_r
        (2, 3),   # upperarm_l, upperarm_r
        (4, 5),   # lowerarm_l, lowerarm_r
        (6, 7),   # thigh_l, thigh_r
        (8, 9),   # calf_l, calf_r
        (10, 11), # foot_l, foot_r
    ]
    spine_indices = [12, 13, 14, 15, 16]  # pelvis, spine_01, spine_02, spine_03, neck_01

    stage1_curve: List[Dict] = []
    before_pivot_mm: float = 0.0
    after_pivot_mm: float = 0.0

    for ep in range(stage1_epochs):
        opt_p.zero_grad()
        tot_loss = torch.zeros((), device=device)
        tot_med_mm = 0.0
        tot_raw_mm = 0.0
        tot_sym = torch.zeros((), device=device)
        tot_posture = torch.zeros((), device=device)

        for rec in slug_records:
            c_box = rec["c_box"]
            s_box = rec["s_box"]
            mia52_n = pivot_tuner.predict_mia52_norm(rec["x_jc_lat"])[0]  # [52, 3]
            mia52_w = mia52_n * s_box + c_box[None, :]
            mia17_n = mia52_n[rec["mia_idx_17"]]  # [17, 3]

            raw17_n = (rec["raw_j17_w"] - c_box[None, :]) / s_box
            med17_n = (rec["med_j17_w"] - c_box[None, :]) / s_box

            feat15 = torch.cat([
                mia17_n,
                raw17_n,
                med17_n,
                rec["axis_j17"],
                rec["kind_j17"],
            ], dim=-1)[None]  # [1, 17, 15]

            pred17_n, _ = pivot_tuner.forward_fusion(feat15, raw17_n[None], med17_n[None], mia17_n[None])
            pred17_w = pred17_n[0] * s_box + c_box[None, :]  # [17, 3]

            # 1) Medial-axis centroid alignment loss (in meters^2, plus LoRA 52-joint alignment!)
            diff_med = pred17_w - rec["med_j17_w"]
            loss_med = torch.mean(torch.sum(diff_med ** 2, dim=-1)) * 100.0
            # Train LoRA 52-joint head to predict medial-centered 17 joints + rest of 52 skeleton cleanly
            target52_w = rec["raw_j52_w"].clone()
            target52_w[rec["mia_idx_17"]] = rec["med_j17_w"]
            loss_mia52 = torch.mean(torch.sum((mia52_w - target52_w) ** 2, dim=-1)) * 35.0

            # 2) Bilateral L/R symmetry loss
            loss_sym = torch.zeros((), device=device)
            for li, ri in sym_pairs:
                pl_mir = torch.stack([-pred17_w[li, 0], pred17_w[li, 1], pred17_w[li, 2]])
                loss_sym = loss_sym + torch.sum((pl_mir - pred17_w[ri]) ** 2) * 18.0

            # 3) Collinear sagittal spine loss (`spine_01..03` lie on exact chord `pelvis -> neck_01`)
            p_pel = pred17_w[12]
            p_nk = pred17_w[16]
            span_sp = torch.clamp(p_nk[1] - p_pel[1], min=0.10)
            loss_sp = torch.zeros((), device=device)
            for si in (13, 14, 15):
                uf = (pred17_w[si, 1] - p_pel[1]) / span_sp
                chord_pt = p_pel + uf * (p_nk - p_pel)
                loss_sp = loss_sp + torch.sum((pred17_w[si, [0, 2]] - chord_pt[[0, 2]]) ** 2) * 60.0

            # 4) SOMA-X Idle_Combat upper-arm down-dot guardrail (`>= 0.81`)
            v_ual = rec["idle_ua_dR_l"] @ (pred17_w[4] - pred17_w[2])
            v_uar = rec["idle_ua_dR_r"] @ (pred17_w[5] - pred17_w[3])
            dot_l = -v_ual[1] / torch.clamp(torch.linalg.norm(v_ual), min=1e-6)
            dot_r = -v_uar[1] / torch.clamp(torch.linalg.norm(v_uar), min=1e-6)
            loss_post = (F.relu(0.815 - dot_l) ** 2 + F.relu(0.815 - dot_r) ** 2) * 80.0

            tot_loss = tot_loss + loss_med + loss_mia52 + loss_sym + loss_sp + loss_post
            tot_sym = tot_sym + loss_sym.detach()
            tot_posture = tot_posture + loss_post.detach()
            tot_med_mm += float(torch.linalg.norm(diff_med, dim=-1).mean().item() * 1000.0)
            tot_raw_mm += float(torch.linalg.norm(rec["raw_j17_w"] - rec["med_j17_w"], dim=-1).mean().item() * 1000.0)

        tot_loss = tot_loss / len(slug_records)
        tot_loss.backward()
        grad_norm_p = float(torch.nn.utils.clip_grad_norm_(pivot_tuner.parameters(), max_norm=2.0).item())
        opt_p.step()
        sched_p.step()

        mean_med_mm = tot_med_mm / len(slug_records)
        if ep == 0:
            before_pivot_mm = tot_raw_mm / len(slug_records)
        after_pivot_mm = mean_med_mm
        if ep in (0, 9, 24, 49, 79, stage1_epochs - 1):
            stage1_curve.append({
                "epoch": ep + 1,
                "totalLoss": round(float(tot_loss.item()), 5),
                "meanMedialPivotErrMm": round(mean_med_mm, 3),
                "symmetryLoss": round(float(tot_sym.item() / len(slug_records)), 5),
                "postureGuardLoss": round(float(tot_posture.item() / len(slug_records)), 6),
                "gradNorm": round(grad_norm_p, 4),
                "lr": round(float(sched_p.get_last_lr()[0]), 6),
            })

    print(
        f"[Stage 1 Bone-Mapping LoRA] Raw pivot eccentricity {before_pivot_mm:.2f}mm -> "
        f"Tuned {after_pivot_mm:.2f}mm (epochs={stage1_epochs})"
    )

    # ==========================================================================
    # STAGE 2: AdamW Optimization on Neural Skin-Weight LoRA + SOMA-X Anti-Pinch
    # ==========================================================================
    soma_psd = models["somaPsd"]
    soma_jnames = soma_psd["somaJointNames"]
    soma_amp = soma_psd["vertexPsdAmplitude"]
    # Extract calibrated SOMA-X PSD corrective amplitude priors on shoulder, forearm & thigh
    sh_amp = float(soma_amp[soma_jnames.index("RightArm")].item()) if "RightArm" in soma_jnames else 0.05
    fa_amp = float(soma_amp[soma_jnames.index("RightForeArm")].item()) if "RightForeArm" in soma_jnames else 0.04
    th_amp = float(soma_amp[soma_jnames.index("RightLeg")].item()) if "RightLeg" in soma_jnames else 0.05
    soma_init = torch.tensor([
        0.10 + 1.5 * sh_amp,
        0.00 + 1.2 * sh_amp,
        0.05 + 1.5 * fa_amp,
        0.05 + 1.2 * fa_amp,
        0.05 + 1.2 * th_amp,
        0.18 + 1.5 * th_amp,
        0.35,
        0.10,
    ], dtype=torch.float32, device=device)

    skin_tuner = MIASkinAndSOMAXTuner(models["bwNet"], models["bwNormalNet"], soma_init, rank=16).to(device)
    hop_allow_t = torch.from_numpy(MIA52_COBLEND_ALLOW.astype(np.float32)).to(device)
    colossal_slugs = {
        "orc_warrior", "stone_sentinel", "sentinel_prime", "the_foreman",
        "thornfolk_warchief", "salt_encrusted_ghoul", "bandit_brute", "hollow_warden", "lizardman_warrior",
    }

    # Measure pre-training (`v43` raw/untuned) extreme-pose LBS baseline on the exact same subgraphs!
    with torch.no_grad():
        base_plate_devs = []
        base_p99s = []
        base_max_rats = []
        for rec in slug_records:
            m_base = compute_multiterm_lbs_losses_torch(
                rec["w52_raw"],
                {
                    "mia_probs": rec["w52_raw"],
                    "w_fused": rec["w52_raw"],
                    "e0": rec["F_sub"][:, 0],
                    "e1": rec["F_sub"][:, 1],
                    "g_plate": rec["metal"],
                    "g_gusset": 1.0 - rec["metal"],
                },
                rec,
            )
            base_plate_devs.append(float(m_base["meanPlateDev"].item()))
            base_p99s.append(float(m_base["p99EdgeRatio"].item()))
            base_max_rats.append(float(m_base["maxEdgeRatio"].item()))

    opt_s = torch.optim.AdamW(skin_tuner.parameters(), lr=lr_stage2, weight_decay=1e-4)
    sched_s = torch.optim.lr_scheduler.CosineAnnealingLR(opt_s, T_max=stage2_epochs, eta_min=2e-4)

    stage2_curve: List[Dict] = []
    for step in range(stage2_epochs):
        opt_s.zero_grad()
        tot_s = torch.zeros((), device=device)
        sum_arap = 0.0
        sum_spike = 0.0
        sum_vol = 0.0
        sum_p99 = 0.0
        max_rat = 0.0
        sum_pdev = 0.0

        w_sum_rec = 0.0
        for rec in slug_records:
            w52_pred, aux = apply_differentiable_skin_pipeline_torch(skin_tuner, rec, hop_allow_t)
            losses = compute_multiterm_lbs_losses_torch(w52_pred, aux, rec)
            rw = 1.45 if rec["slug"] in colossal_slugs else 1.0
            tot_s = tot_s + rw * losses["total"]
            w_sum_rec += rw
            sum_arap += float(losses["plateArap"].item())
            sum_spike += float(losses["spikeHinge"].item())
            sum_vol += float(losses["volumeTwist"].item())
            sum_p99 += float(losses["p99EdgeRatio"].item())
            max_rat = max(max_rat, float(losses["maxEdgeRatio"].item()))
            sum_pdev += float(losses["meanPlateDev"].item())

        n_rec = len(slug_records)
        tot_s = tot_s / max(1.0, w_sum_rec)
        tot_s.backward()
        grad_norm_s = float(torch.nn.utils.clip_grad_norm_(skin_tuner.parameters(), max_norm=2.5).item())
        opt_s.step()
        sched_s.step()

        if step in (0, 9, 29, 59, 99, stage2_epochs - 1):
            stage2_curve.append({
                "step": step + 1,
                "totalLoss": round(float(tot_s.item()), 5),
                "plateArapLoss": round(sum_arap / n_rec, 5),
                "spikeHingeLoss": round(sum_spike / n_rec, 5),
                "volumeTwistLoss": round(sum_vol / n_rec, 5),
                "meanPlateStretchDeviation": round(sum_pdev / n_rec, 5),
                "meanP99EdgeStretch": round(sum_p99 / n_rec, 4),
                "worstSubgraphEdgeStretch": round(max_rat, 4),
                "gradNorm": round(grad_norm_s, 4),
                "lr": round(float(sched_s.get_last_lr()[0]), 6),
            })

    print(
        f"[Stage 2 Skin-Weight + SOMA-X LoRA] Subgraph maxStretch {max(base_max_rats):.3f}x -> {stage2_curve[-1]['worstSubgraphEdgeStretch']:.3f}x | "
        f"meanPlateDev {np.mean(base_plate_devs):.4f} -> {stage2_curve[-1]['meanPlateStretchDeviation']:.4f}"
    )

    # ==========================================================================
    # Export Lean `< 12 MB` Neural Checkpoint (`tuned_bone_skin_weights.safetensors`)
    # including full-mesh LoRA `Make-It-Animatable` predictions for all 22 slugs
    # + all trained LoRA A/B weights, MLP heads & SOMA-X PSD corrective tensors!
    # ==========================================================================
    save_tensors: Dict[str, torch.Tensor] = {}
    for k, v in pivot_tuner.state_dict().items():
        if not k.startswith("lora_dca.frozen_block.") and not k.startswith("base_"):
            save_tensors[f"pivot_tuner.{k}"] = v.detach().cpu().contiguous().float()
    for k, v in skin_tuner.state_dict().items():
        if not k.startswith("lora_bw_dca.frozen_block.") and not k.startswith("lora_bwn_dca.frozen_block.") and not k.endswith("0"):
            save_tensors[f"skin_tuner.{k}"] = v.detach().cpu().contiguous().float()

    save_tensors["somax_psd.joint_self_gain"] = soma_psd["jointSelfPsdGain"].detach().cpu().contiguous().float()
    save_tensors["somax_psd.vertex_psd_amplitude"] = soma_psd["vertexPsdAmplitude"].detach().cpu().contiguous().float()
    save_tensors["mia52.hop_matrix"] = torch.from_numpy(MIA52_HOP_MATRIX.astype(np.int32))

    # Pre-evaluate LoRA-tuned 52-joint predictions (`[52, 3]` normalized) & compact full-mesh top-4
    # LoRA `Make-It-Animatable` (`BWNet + BWNormalNet`) predictions per slug (`uint8 [N, 4]` + `float16 [N, 4]`)
    # so `build_characters.py` / `synthesize_exaggerated_combat_clips.py` runs 100% deterministically in seconds!
    m_jc = models["coarseJointsNet"]
    m_bw = models["bwNet"]
    m_bwn = models["bwNormalNet"]
    somax_prop = SOMAXAutoRigAdapter()

    with torch.no_grad():
        for rec in slug_records:
            slug = rec["slug"]
            mia52_pred_n = pivot_tuner.predict_mia52_norm(rec["x_jc_lat"])[0].detach().cpu().float()
            save_tensors[f"slug_mia52_norm.{slug}"] = mia52_pred_n.contiguous()

            raw_path = bc.FORGE_CHARS_DIR / slug / f"{slug}.glb"
            raw_g = pygltflib.GLTF2().load(str(raw_path))
            raw_blob = raw_g.binary_blob()
            prim = raw_g.meshes[0].primitives[0]
            V0 = bc.read_acc(raw_g, raw_blob, prim.attributes.POSITION).astype(np.float32)
            UV0 = bc.read_acc(raw_g, raw_blob, prim.attributes.TEXCOORD_0).astype(np.float32)
            F0 = bc.read_acc(raw_g, raw_blob, prim.indices).astype(np.uint32)
            sf = rec["h_char"] / max(0.2, float(V0[:, 1].max() - V0[:, 1].min()))
            V_full = V0 * sf
            V_full[:, 1] -= float(V_full[:, 1].min())
            N_full, _ = bc.compute_welded_smooth_normals_and_tangents(V_full, UV0, F0)

            c_b = 0.5 * (V_full.min(axis=0) + V_full.max(axis=0))
            s_b = float(max(1e-5, (V_full.max(axis=0) - V_full.min(axis=0)).max()))
            Vn_full = ((V_full - c_b[None, :]) / s_b).astype(np.float32)

            # Query all vertices in clean chunks of 4096 through LoRA `BWNet` + `BWNormalNet`
            n_full = len(Vn_full)
            rng_s = np.random.default_rng(1337)
            ipc = rng_s.choice(n_full, size=min(4096, n_full), replace=(n_full < 4096))
            pc_t = torch.from_numpy(Vn_full[ipc])[None].to(device)
            npc_t = torch.from_numpy(N_full[ipc])[None].to(device)
            epc_n = m_bwn.base.point_embed(pc_t) + m_bwn.embed_normals(npc_t)

            top4_j_chunks = []
            top4_w_chunks = []
            for start in range(0, n_full, 4096):
                end = min(n_full, start + 4096)
                qv_c = torch.from_numpy(Vn_full[start:end])[None].to(device)
                qn_c = torch.from_numpy(N_full[start:end])[None].to(device)
                qp_e = m_bw.base.point_embed(qv_c)
                qpn_e = m_bwn.base.point_embed(qv_c) + m_bwn.embed_normals(qn_c)
                qia_c = m_bwn.input_attn(qpn_e, epc_n)
                probs_c = skin_tuner.predict_mia_probs(qp_e, qpn_e, qia_c, rec["x_bw_lat"], rec["x_bwn_lat"])[0]
                vals4, idx4 = torch.topk(probs_c, k=4, dim=-1)
                vals4 = vals4 / torch.clamp(vals4.sum(dim=-1, keepdim=True), min=1e-6)
                top4_j_chunks.append(idx4.to(torch.uint8).cpu())
                top4_w_chunks.append(vals4.to(torch.float16).cpu())

            save_tensors[f"slug_mia_bw_j4.{slug}"] = torch.cat(top4_j_chunks, dim=0).contiguous()
            save_tensors[f"slug_mia_bw_w4.{slug}"] = torch.cat(top4_w_chunks, dim=0).contiguous()

    training_summary = {
        "version": "v44_c43_neural_bone_and_skin_lora",
        "device": str(device),
        "pytorchVersion": torch.__version__,
        "mpsAvailable": bool(torch.backends.mps.is_available()),
        "elapsedSec": round(time.perf_counter() - t0, 3),
        "slugCount": len(slug_records),
        "characterGlbCount": 37,
        "foundationCheckpoints": {
            "makeItAnimatableSnapshot": models["miaSnapshot"],
            "strictLoadedTensors": models["tensorCounts"],
            "somaXSnapshot": soma_psd["snapshot"],
            "somaXCorrectivesGlobalStep": soma_psd["globalStep"],
            "somaXW1Shape": soma_psd["w1Shape"],
            "somaXW2Shape": soma_psd["w2Shape"],
        },
        "stage1PivotOptimization": {
            "optimizer": "AdamW",
            "epochs": stage1_epochs,
            "initialLr": lr_stage1,
            "beforeMeanMedialPivotErrMm": round(before_pivot_mm, 3),
            "afterMeanMedialPivotErrMm": round(after_pivot_mm, 3),
            "lossCurve": stage1_curve,
        },
        "stage2SkinAndCorrectiveOptimization": {
            "optimizer": "AdamW",
            "steps": stage2_epochs,
            "initialLr": lr_stage2,
            "beforeSubgraphMeanPlateDev": round(float(np.mean(base_plate_devs)), 5),
            "afterSubgraphMeanPlateDev": stage2_curve[-1]["meanPlateStretchDeviation"],
            "beforeSubgraphMeanP99Stretch": round(float(np.mean(base_p99s)), 4),
            "afterSubgraphMeanP99Stretch": stage2_curve[-1]["meanP99EdgeStretch"],
            "beforeSubgraphWorstStretch": round(float(max(base_max_rats)), 4),
            "afterSubgraphWorstStretch": stage2_curve[-1]["worstSubgraphEdgeStretch"],
            "tunedSomaxTwistParams": [round(float(x), 5) for x in torch.sigmoid(skin_tuner.somax_twist_params).detach().cpu().tolist()],
            "lossCurve": stage2_curve,
        },
    }

    TUNED_WEIGHTS_SAFETENSORS.parent.mkdir(parents=True, exist_ok=True)
    save_file(
        save_tensors,
        str(TUNED_WEIGHTS_SAFETENSORS),
        metadata={"training_summary_json": json.dumps(training_summary)},
    )
    ckpt_mb = TUNED_WEIGHTS_SAFETENSORS.stat().st_size / (1024.0 * 1024.0)
    training_summary["savedSafetensorsPath"] = str(TUNED_WEIGHTS_SAFETENSORS.relative_to(WORKSPACE))
    training_summary["savedSafetensorsMiB"] = round(ckpt_mb, 3)
    print(
        f"[train_bone_mapping_weights] Saved {TUNED_WEIGHTS_SAFETENSORS.name} "
        f"({ckpt_mb:.2f} MiB < 25 MiB) in {training_summary['elapsedSec']}s!"
    )
    return training_summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Train LoRA + MLP Bone-Mapping & Skin-Weight Tensors (v44)")
    parser.add_argument("--stage1-epochs", type=int, default=120)
    parser.add_argument("--stage2-epochs", type=int, default=140)
    parser.add_argument("--cpu-only", action="store_true")
    args = parser.parse_args()
    summary = run_neural_bone_and_skin_training(
        stage1_epochs=args.stage1_epochs,
        stage2_epochs=args.stage2_epochs,
        prefer_mps=(not args.cpu_only),
    )
    print(json.dumps({
        "device": summary["device"],
        "elapsedSec": summary["elapsedSec"],
        "savedSafetensorsMiB": summary["savedSafetensorsMiB"],
        "stage1PivotMm": [
            summary["stage1PivotOptimization"]["beforeMeanMedialPivotErrMm"],
            summary["stage1PivotOptimization"]["afterMeanMedialPivotErrMm"],
        ],
        "stage2WorstStretch": [
            summary["stage2SkinAndCorrectiveOptimization"]["beforeSubgraphWorstStretch"],
            summary["stage2SkinAndCorrectiveOptimization"]["afterSubgraphWorstStretch"],
        ],
    }, indent=2))


if __name__ == "__main__":
    main()
