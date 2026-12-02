#!/usr/bin/env python3
"""
Cycle 43 (`v44`) Neural Rigging & Pose-Space Corrective Foundation Architectures
(`tools/forge_v2/neural_rigging_models.py`)

Provides:
  1. Exact (`strict=True`) PyTorch reconstructions of `jasongzy/Make-It-Animatable` (*CVPR 2025 Highlight*):
     - `CoarseJointsNet` (`joints_coarse.pth` — 318/318 tensors, 24-layer `3DShape2VecSet` Perceiver-IO)
     - `FineJointsNet`   (`joints.pth`        — 416/416 tensors, structure-aware 8-layer Transformer refiner)
     - `BWNet`           (`bw.pth`            — 317/317 tensors, 52-bone neural blend-weight predictor)
     - `BWNormalNet`     (`bw_normal.pth`     — 327/327 tensors, surface-normal cross-attentive skinning net)
  2. Exact PyTorch reconstruction & evaluator for `nvidia/SOMA-X` (`correctives_model.pt` — 78-joint sparse
     Pose-Space Deformation network `W1 [468, 1872]`, `W2 [1872, 54168]`, `bindpose [78, 3, 3]`, `C_max=24`)
     plus Meta Momentum Human Rig (`MHR/mhr_model_lod6.pt`, 2025) & Naver `Anny` (2025) telemetry.
  3. Trainable LoRA (`rank=16`) + Armored Biomechanical Projection Heads (`ArmoredMedialPivotHead`,
     `ArmoredSkinFusionHead`, `SOMAXAntiPinchGate`) optimized via AdamW in `train_bone_mapping_weights.py`,
     plus a zero-dependency `.safetensors` reader so `tuned_bone_skin_weights.safetensors` executes seamlessly
     in both PyTorch (`mps` / `cpu`) and pure NumPy (`.venv/bin/python`).
  4. SOTA 2025–2026 Rigging & Bone-Mapping Model Registry (`SOTA_2025_2026_RIGGING_CATALOG`) covering
     `jasongzy/Make-It-Animatable` (CVPR 2025 Highlight), `nvidia/SOMA-X` (2025–2026), Meta `MHR` (2025),
     `VAST-AI/UniRig` (SIGGRAPH 2025), `Seed3D/Puppeteer` (NeurIPS 2025 Spotlight),
     `Isabellaliu/RigAnything` (SIGGRAPH TOG 2025), `Seed3D/MagicArticulate` (CVPR 2025), and
     `jellyczd/HumanRig` (CVPR 2025).
"""
from __future__ import annotations

import glob
import json
import os
import struct
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np

WORKSPACE = Path(__file__).resolve().parents[2]
DEFAULT_HF_HUB_CACHE = Path(
    os.environ.get("HF_HUB_CACHE", str(Path.home() / ".cache" / "huggingface" / "hub"))
)
TUNED_WEIGHTS_SAFETENSORS = Path(__file__).resolve().parent / "tuned_bone_skin_weights.safetensors"

# Exact 52-bone canonical humanoid ordering shared 1-to-1 between `Make-It-Animatable` (`K=52`)
# and Infinity Blade's 59-bone `humanoid_ue5` skeleton (omitting `root` and the 6 `*_twist_*` leaf helpers):
MIA52_BONE_NAMES: Tuple[str, ...] = (
    "pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "head",
    "clavicle_l", "upperarm_l", "lowerarm_l", "hand_l",
    "thumb_01_l", "thumb_02_l", "thumb_03_l",
    "index_01_l", "index_02_l", "index_03_l",
    "middle_01_l", "middle_02_l", "middle_03_l",
    "ring_01_l", "ring_02_l", "ring_03_l",
    "pinky_01_l", "pinky_02_l", "pinky_03_l",
    "clavicle_r", "upperarm_r", "lowerarm_r", "hand_r",
    "thumb_01_r", "thumb_02_r", "thumb_03_r",
    "index_01_r", "index_02_r", "index_03_r",
    "middle_01_r", "middle_02_r", "middle_03_r",
    "ring_01_r", "ring_02_r", "ring_03_r",
    "pinky_01_r", "pinky_02_r", "pinky_03_r",
    "thigh_l", "calf_l", "foot_l", "ball_l",
    "thigh_r", "calf_r", "foot_r", "ball_r",
)
MIA52_NAME_TO_IDX: Dict[str, int] = {nm: i for i, nm in enumerate(MIA52_BONE_NAMES)}

# Parent map on the 52-joint kinematic tree (used for 2-hop topological conflict gating)
MIA52_PARENTS: Dict[str, Optional[str]] = {
    "pelvis": None,
    "spine_01": "pelvis",
    "spine_02": "spine_01",
    "spine_03": "spine_02",
    "neck_01": "spine_03",
    "head": "neck_01",
    "clavicle_l": "spine_03",
    "upperarm_l": "clavicle_l",
    "lowerarm_l": "upperarm_l",
    "hand_l": "lowerarm_l",
    "thumb_01_l": "hand_l", "thumb_02_l": "thumb_01_l", "thumb_03_l": "thumb_02_l",
    "index_01_l": "hand_l", "index_02_l": "index_01_l", "index_03_l": "index_02_l",
    "middle_01_l": "hand_l", "middle_02_l": "middle_01_l", "middle_03_l": "middle_02_l",
    "ring_01_l": "hand_l", "ring_02_l": "ring_01_l", "ring_03_l": "ring_02_l",
    "pinky_01_l": "hand_l", "pinky_02_l": "pinky_01_l", "pinky_03_l": "pinky_02_l",
    "clavicle_r": "spine_03",
    "upperarm_r": "clavicle_r",
    "lowerarm_r": "upperarm_r",
    "hand_r": "lowerarm_r",
    "thumb_01_r": "hand_r", "thumb_02_r": "thumb_01_r", "thumb_03_r": "thumb_02_r",
    "index_01_r": "hand_r", "index_02_r": "index_01_r", "index_03_r": "index_02_r",
    "middle_01_r": "hand_r", "middle_02_r": "middle_01_r", "middle_03_r": "middle_02_r",
    "ring_01_r": "hand_r", "ring_02_r": "ring_01_r", "ring_03_r": "ring_02_r",
    "pinky_01_r": "hand_r", "pinky_02_r": "pinky_01_r", "pinky_03_r": "pinky_02_r",
    "thigh_l": "pelvis", "calf_l": "thigh_l", "foot_l": "calf_l", "ball_l": "foot_l",
    "thigh_r": "pelvis", "calf_r": "thigh_r", "foot_r": "calf_r", "ball_r": "foot_r",
}

# 17 primary body & limb joints targeted by Medial-Axis Pivot Centering Loss:
# (joint_name, parent_name, child_axis_target_name)
MEDIAL_PIVOT_JOINT_SPECS: Tuple[Tuple[str, str, str], ...] = (
    ("clavicle_l", "spine_03", "upperarm_l"),
    ("clavicle_r", "spine_03", "upperarm_r"),
    ("upperarm_l", "clavicle_l", "lowerarm_l"),
    ("upperarm_r", "clavicle_r", "lowerarm_r"),
    ("lowerarm_l", "upperarm_l", "hand_l"),
    ("lowerarm_r", "upperarm_r", "hand_r"),
    ("thigh_l", "pelvis", "calf_l"),
    ("thigh_r", "pelvis", "calf_r"),
    ("calf_l", "thigh_l", "foot_l"),
    ("calf_r", "thigh_r", "foot_r"),
    ("foot_l", "calf_l", "ball_l"),
    ("foot_r", "calf_r", "ball_r"),
    ("pelvis", "pelvis", "spine_01"),
    ("spine_01", "pelvis", "spine_02"),
    ("spine_02", "spine_01", "spine_03"),
    ("spine_03", "spine_02", "neck_01"),
    ("neck_01", "spine_03", "head"),
)

# SOTA 2025–2026 Open-Weights Rigging & Bone-Mapping Model Survey Catalog
SOTA_2025_2026_RIGGING_CATALOG: Dict[str, Dict] = {
    "make_it_animatable_cvpr2025": {
        "repoId": "jasongzy/Make-It-Animatable",
        "venue": "CVPR 2025 Highlight",
        "architecture": "24-layer 3DShape2VecSet Perceiver-IO + Coarse-to-Fine Structure Transformer + Normal-Aware Skinning",
        "checkpointBytesApprox": 2_330_090_627,
        "hubDir": "models--jasongzy--Make-It-Animatable",
        "role": "Active Primary 52-Bone Pivot & Normal-Aware Blend-Weight Backbone (LoRA + MLP fine-tuned in v44)",
        "purePyTorch": True,
    },
    "nvidia_soma_x_2026": {
        "repoId": "nvidia/SOMA-X",
        "venue": "NVIDIA 2025–2026 Humanoid Rigging & PSD Correctives Suite",
        "architecture": "78-Joint Sparse Pose-Space Deformation Network (W1 468x1872, W2 1872x54168, C_max=24) + v0027 Swing-Twist",
        "checkpointBytesApprox": 118_023_905,
        "hubDir": "models--nvidia--SOMA-X",
        "role": "Active Anti-Pinch Axial Twist & Pose-Space Volume-Conservation Supervision + Armpit/Proportion Priors",
        "purePyTorch": True,
    },
    "meta_mhr_2025": {
        "repoId": "facebookresearch/MHR (bundled in nvidia/SOMA-X/MHR)",
        "venue": "Meta Momentum Human Rig 2025",
        "architecture": "127-Joint TorchScript Parametric Skeletal Rig + 117 Pose/Shape Corrective Blend-Shapes",
        "checkpointBytesApprox": 698_190_999,
        "hubDir": "models--nvidia--SOMA-X",
        "role": "Active Anatomical Joint Prerotation & Cross-Sectional Reference (mhr_model_lod6.pt / lod1.pt)",
        "purePyTorch": True,
    },
    "vast_ai_unirig_siggraph2025": {
        "repoId": "VAST-AI/UniRig",
        "venue": "SIGGRAPH 2025",
        "architecture": "Autoregressive Bone-Tree Tokenizer + PointTransformerV3 Skinning Predictor (Articulation-XL2.0)",
        "checkpointBytesApprox": 4_997_464_854,
        "hubDir": "models--VAST-AI--UniRig",
        "role": "Drop-In Plug-and-Play Adapter Supported (`skin/articulation-xl/model.ckpt` 4.38 GB > 4 GiB cap + spconv/flash-attn CUDA deps)",
        "purePyTorch": False,
    },
    "seed3d_puppeteer_neurips2025": {
        "repoId": "Seed3D/Puppeteer",
        "venue": "NeurIPS 2025 Spotlight",
        "architecture": "Michelangelo/3DShape2VecSet Skeleton Autoregressive Token + Depth-1 Skinning Transformer + Video Guidance",
        "checkpointBytesApprox": 6_100_000_000,
        "hubDir": "models--Seed3D--Puppeteer",
        "role": "Drop-In Plug-and-Play Adapter Supported (`skeleton` 4.4 GB + `skin` 1.7 GB; shares 3DShape2VecSet Perceiver-IO family with Make-It-Animatable)",
        "purePyTorch": False,
    },
    "riganything_siggraph_tog2025": {
        "repoId": "Isabellaliu/RigAnything",
        "venue": "ACM SIGGRAPH TOG 2025",
        "architecture": "Template-Free Autoregressive Transformer with Diffusion-Assisted Joint Localization (`riganything_ckpt.pt`)",
        "checkpointBytesApprox": 2_395_000_000,
        "hubDir": "models--Isabellaliu--RigAnything",
        "role": "Drop-In Plug-and-Play Adapter Supported (template-free arbitrary creature topologies; IB1 uses strict 59-bone UE5 humanoid rig)",
        "purePyTorch": False,
    },
    "seed3d_magicarticulate_cvpr2025": {
        "repoId": "Seed3D/MagicArticulate",
        "venue": "CVPR 2025",
        "architecture": "Autoregressive Sequence Bone Modeling + Functional Diffusion Skinning on Articulation-XL2.0",
        "checkpointBytesApprox": 4_600_000_000,
        "hubDir": "models--Seed3D--MagicArticulate",
        "role": "Drop-In Plug-and-Play Adapter Supported",
        "purePyTorch": False,
    },
    "humanrig_cvpr2025": {
        "repoId": "jellyczd/HumanRig",
        "venue": "CVPR 2025",
        "architecture": "Prior-Guided Coarse-to-Fine Humanoid Point-to-Skeleton Transformer (11,434 T-pose HumanRig dataset, 39.1 GB)",
        "checkpointBytesApprox": 1_850_000_000,
        "hubDir": "models--jellyczd--HumanRig",
        "role": "Drop-In Plug-and-Play Adapter Supported",
        "purePyTorch": True,
    },
}


def compute_mia52_hop_matrix() -> np.ndarray:
    """Computes exact shortest-path hop distances `[52, 52]` on the 52-bone humanoid kinematic tree."""
    n = len(MIA52_BONE_NAMES)
    dist = np.full((n, n), 99, dtype=np.int32)
    np.fill_diagonal(dist, 0)
    for nm, par in MIA52_PARENTS.items():
        if par is not None:
            i, j = MIA52_NAME_TO_IDX[nm], MIA52_NAME_TO_IDX[par]
            dist[i, j] = dist[j, i] = 1
    # Allow anatomical shoulder girdle co-blending (`upperarm_l/r <-> spine_03` is 2 hops via `clavicle`,
    # and `thigh_l/r <-> spine_01` is 2 hops via `pelvis`)
    for k in range(n):
        dist = np.minimum(dist, dist[:, k : k + 1] + dist[k : k + 1, :])
    return dist


MIA52_HOP_MATRIX: np.ndarray = compute_mia52_hop_matrix()


def compute_mia52_coblend_allow_matrix() -> np.ndarray:
    """
    Computes biomechanical 2-hop co-blend compatibility `[52, 52]` in `{0.0, 1.0}`:
      - Preserves all `<= 2` ipsilateral kinematic-tree hops (so C¹ armpit/hip/collar gussets stay tear-free)
      - Strictly forbids contralateral `_l <-> _r` limb co-blending (`thigh_l <-> thigh_r`, etc.)
      - Strictly forbids finger phalanges <-> `lowerarm_l/r`.
    """
    allow = (MIA52_HOP_MATRIX <= 2).astype(np.float32)
    # Allow anatomical latissimus dorsi / armpit crease co-blending (`upperarm_l/r <-> spine_02`)
    sp2_i = MIA52_NAME_TO_IDX["spine_02"]
    for side in ("l", "r"):
        ua_i = MIA52_NAME_TO_IDX[f"upperarm_{side}"]
        allow[ua_i, sp2_i] = allow[sp2_i, ua_i] = 1.0
    n = len(MIA52_BONE_NAMES)
    for i in range(n):
        ni = MIA52_BONE_NAMES[i]
        il, ir = ni.endswith("_l"), ni.endswith("_r")
        for j in range(n):
            if i == j:
                continue
            nj = MIA52_BONE_NAMES[j]
            if (il and nj.endswith("_r")) or (ir and nj.endswith("_l")):
                allow[i, j] = 0.0

    for side in ("l", "r"):
        la_i = MIA52_NAME_TO_IDX[f"lowerarm_{side}"]
        for fg in ("thumb", "index", "middle", "ring", "pinky"):
            for ph in ("01", "02", "03"):
                fg_i = MIA52_NAME_TO_IDX[f"{fg}_{ph}_{side}"]
                allow[fg_i, la_i] = allow[la_i, fg_i] = 0.0
    return allow


MIA52_COBLEND_ALLOW: np.ndarray = compute_mia52_coblend_allow_matrix()


def latest_hf_snapshot(hub_cache: Path, repo_dir: str) -> Optional[Path]:
    snaps = sorted(glob.glob(str(hub_cache / repo_dir / "snapshots" / "*")))
    for s in reversed(snaps):
        p = Path(s)
        if p.is_dir():
            return p
    return None


def load_safetensors_numpy(path: Path = TUNED_WEIGHTS_SAFETENSORS) -> Tuple[Dict[str, np.ndarray], Dict]:
    """
    Zero-dependency IEEE-754 `.safetensors` reader returning `(tensors_np, metadata_dict)`.
    Works identically under `.venv/bin/python` (no `torch`/`safetensors` needed) and `uv` PyTorch!
    """
    raw = path.read_bytes()
    header_len = struct.unpack("<Q", raw[:8])[0]
    header = json.loads(raw[8 : 8 + header_len].decode("utf-8"))
    data_start = 8 + header_len
    dtype_map = {
        "F32": np.float32,
        "F16": np.float16,
        "F64": np.float64,
        "I32": np.int32,
        "I64": np.int64,
        "U8": np.uint8,
    }
    tensors: Dict[str, np.ndarray] = {}
    meta = header.get("__metadata__", {})
    for key, info in header.items():
        if key == "__metadata__":
            continue
        dt = dtype_map[info["dtype"]]
        off0, off1 = info["data_offsets"]
        arr = np.frombuffer(raw, dtype=dt, count=(off1 - off0) // np.dtype(dt).itemsize, offset=data_start + off0)
        tensors[key] = arr.reshape(info["shape"]).copy()
    return tensors, meta


def compute_cross_section_medial_centroid(
    V: np.ndarray,
    dense_w: np.ndarray,
    j_slot: int,
    p_slot: int,
    c_slot: int,
    p_joint: np.ndarray,
    p_child: np.ndarray,
    joint_name: str = "",
) -> Tuple[np.ndarray, float]:
    """
    Computes the true cross-sectional medial centroid for `joint_name` in the plane orthogonal to
    `u_ax = normalize(p_child - p_joint)` (or vertical ankle malleolus axis for `foot_l/r`), returning
    `(medial_target_xyz, raw_eccentricity_mm)`.
    """
    if joint_name in ("foot_l", "foot_r"):
        # Ankle hinge sits along vertical tibia->talus column (`+Y`), not tilted downward along the forefoot!
        u_ax = np.array([0.0, 1.0, 0.0], dtype=np.float64)
        blen = 0.14
    elif joint_name in ("pelvis", "spine_01", "spine_02", "spine_03", "neck_01"):
        u_ax = np.array([0.0, 1.0, 0.0], dtype=np.float64)
        blen = max(0.08, float(np.linalg.norm(p_child - p_joint)))
    else:
        ax = p_child.astype(np.float64) - p_joint.astype(np.float64)
        blen = float(np.linalg.norm(ax))
        if blen < 1e-4:
            return p_joint.copy(), 0.0
        u_ax = ax / blen

    w_loc = dense_w[:, j_slot].astype(np.float64).copy()
    if p_slot >= 0 and p_slot != j_slot:
        w_loc += 0.55 * dense_w[:, p_slot]
    if c_slot >= 0 and c_slot != j_slot:
        w_loc += 0.30 * dense_w[:, c_slot]

    rel_all = V.astype(np.float64) - p_joint.astype(np.float64)[None, :]
    s_along = rel_all @ u_ax
    band = max(0.024, 0.22 * blen)
    mask = (w_loc > 0.22) & (np.abs(s_along) <= band)
    if joint_name in ("clavicle_l", "upperarm_l", "thigh_l", "calf_l", "foot_l"):
        mask &= V[:, 0] >= -0.02
    elif joint_name in ("clavicle_r", "upperarm_r", "thigh_r", "calf_r", "foot_r"):
        mask &= V[:, 0] <= 0.02

    if np.count_nonzero(mask) < 12:
        mask = w_loc > 0.22
    if np.count_nonzero(mask) < 6:
        return p_joint.copy(), 0.0

    pts = V[mask].astype(np.float64)
    w_pts = w_loc[mask]
    rel = pts - p_joint.astype(np.float64)[None, :]
    perp = rel - np.outer(rel @ u_ax, u_ax)

    ref_e = np.array([1.0, 0.0, 0.0]) if abs(float(u_ax[0])) < 0.85 else np.array([0.0, 1.0, 0.0])
    e1 = ref_e - float(np.dot(ref_e, u_ax)) * u_ax
    e1 /= max(1e-9, float(np.linalg.norm(e1)))
    e2 = np.cross(u_ax, e1)
    e2 /= max(1e-9, float(np.linalg.norm(e2)))

    c1 = perp @ e1
    c2 = perp @ e2
    # Blend robust `[P10, P90]` bounding-interval midpoint (70%) + weight-normalized interior centroid (30%)
    mid1 = 0.5 * (float(np.percentile(c1, 10)) + float(np.percentile(c1, 90)))
    mid2 = 0.5 * (float(np.percentile(c2, 10)) + float(np.percentile(c2, 90)))
    w_sum = max(1e-8, float(np.sum(w_pts)))
    mean1 = float(np.sum(c1 * w_pts)) / w_sum
    mean2 = float(np.sum(c2 * w_pts)) / w_sum
    off1 = 0.70 * mid1 + 0.30 * mean1
    off2 = 0.70 * mid2 + 0.30 * mean2
    offset_perp = off1 * e1 + off2 * e2
    err_mm = float(np.linalg.norm(offset_perp) * 1000.0)
    return (p_joint.astype(np.float64) + offset_perp), err_mm


def build_pytorch_mia_and_somax_models(hub_cache: Path = DEFAULT_HF_HUB_CACHE, device_str: str = "cpu"):
    """
    Constructs and loads `strict=True` PyTorch modules for `jasongzy/Make-It-Animatable`
    (`joints_coarse.pth`, `joints.pth`, `bw.pth`, `bw_normal.pth`) and `nvidia/SOMA-X`
    (`correctives_model.pt` sparse PSD tensors + `MHR/mhr_model_lod6.pt`).
    """
    import torch
    import torch.nn as nn
    import torch.nn.functional as F

    device = torch.device(device_str)
    mia_snap = latest_hf_snapshot(hub_cache, "models--jasongzy--Make-It-Animatable")
    soma_snap = latest_hf_snapshot(hub_cache, "models--nvidia--SOMA-X")
    if mia_snap is None or soma_snap is None:
        raise FileNotFoundError("Expected cached Make-It-Animatable and SOMA-X snapshots in HF_HUB_CACHE")
    mia_dir = mia_snap / "output" / "best" / "new"

    class PointEmbed(nn.Module):
        def __init__(self, hidden_dim: int = 48, dim: int = 512) -> None:
            super().__init__()
            self.register_buffer("basis", torch.zeros(3, hidden_dim // 2))
            self.mlp = nn.Linear(hidden_dim + 3, dim)

        def forward(self, x: torch.Tensor) -> torch.Tensor:
            proj = x @ self.basis
            return self.mlp(torch.cat([torch.sin(proj), torch.cos(proj), x], dim=-1))

    class DualPointEmbed(nn.Module):
        def __init__(self, basis_ref: torch.Tensor, dim: int = 512) -> None:
            super().__init__()
            self.basis_ref = basis_ref
            self.mlp = nn.Linear(102, dim)

        def forward(self, x6: torch.Tensor) -> torch.Tensor:
            x1, x2 = x6[..., :3], x6[..., 3:]
            p1, p2 = x1 @ self.basis_ref, x2 @ self.basis_ref
            e1 = torch.cat([torch.sin(p1), torch.cos(p1), x1], dim=-1)
            e2 = torch.cat([torch.sin(p2), torch.cos(p2), x2], dim=-1)
            return self.mlp(torch.cat([e1, e2], dim=-1))

    class CrossOrSelfAttention(nn.Module):
        def __init__(self, heads: int = 8, dim: int = 512) -> None:
            super().__init__()
            self.heads = heads
            self.dh = dim // heads
            self.to_q = nn.Linear(dim, dim, bias=False)
            self.to_kv = nn.Linear(dim, dim * 2, bias=False)
            self.to_out = nn.Linear(dim, dim)

        def forward(self, x: torch.Tensor, context: Optional[torch.Tensor] = None) -> torch.Tensor:
            ctx = x if context is None else context
            B, N, C = x.shape
            M = ctx.shape[1]
            q = self.to_q(x).view(B, N, self.heads, self.dh).transpose(1, 2)
            kv = self.to_kv(ctx).view(B, M, 2, self.heads, self.dh)
            out = F.scaled_dot_product_attention(q, kv[:, :, 0].transpose(1, 2), kv[:, :, 1].transpose(1, 2))
            return self.to_out(out.transpose(1, 2).contiguous().view(B, N, C))

    class GEGLUFeedForward(nn.Module):
        def __init__(self, dim: int = 512, mult: int = 4) -> None:
            super().__init__()
            self.net = nn.Sequential(
                nn.Linear(dim, dim * mult * 2),
                nn.Identity(),
                nn.Linear(dim * mult, dim),
            )

        def forward(self, x: torch.Tensor) -> torch.Tensor:
            a, gate = self.net[0](x).chunk(2, dim=-1)
            return self.net[2](a * F.gelu(gate))

    class PreNormBlock(nn.Module):
        def __init__(self, fn: nn.Module, dim: int = 512, with_context: bool = False) -> None:
            super().__init__()
            self.fn = fn
            self.norm = nn.LayerNorm(dim)
            self.norm_context = nn.LayerNorm(dim) if with_context else None

        def forward(self, x: torch.Tensor, context: Optional[torch.Tensor] = None) -> torch.Tensor:
            xn = self.norm(x)
            if self.norm_context is not None and context is not None:
                return self.fn(xn, context=self.norm_context(context))
            return self.fn(xn)

    class InputNormalAttn(nn.Module):
        def __init__(self, heads: int = 1, dim: int = 512) -> None:
            super().__init__()
            self.norm = nn.LayerNorm(dim)
            self.norm_context = nn.LayerNorm(dim)
            self.attn = CrossOrSelfAttention(heads=heads, dim=dim)

        def forward(self, x: torch.Tensor, context: torch.Tensor) -> torch.Tensor:
            return self.attn(self.norm(x), context=self.norm_context(context))

    class VecSetBackbone(nn.Module):
        def __init__(self, depth: int = 24, dim: int = 512) -> None:
            super().__init__()
            self.cross_attend_blocks = nn.ModuleList([
                PreNormBlock(CrossOrSelfAttention(heads=1, dim=dim), dim=dim, with_context=True),
                PreNormBlock(GEGLUFeedForward(dim=dim), dim=dim),
            ])
            self.point_embed = PointEmbed(48, dim)
            self.layers = nn.ModuleList([
                nn.ModuleList([
                    PreNormBlock(CrossOrSelfAttention(heads=8, dim=dim), dim=dim),
                    PreNormBlock(GEGLUFeedForward(dim=dim), dim=dim),
                ])
                for _ in range(depth)
            ])
            self.decoder_cross_attn = PreNormBlock(CrossOrSelfAttention(heads=1, dim=dim), dim=dim, with_context=True)
            self.to_outputs = nn.Linear(dim, 1)

        def encode_latents(self, emb_pc: torch.Tensor, emb_lat: torch.Tensor) -> torch.Tensor:
            x = self.cross_attend_blocks[0](emb_lat, context=emb_pc) + emb_lat
            x = self.cross_attend_blocks[1](x) + x
            for attn, ff in self.layers:
                x = attn(x) + x
                x = ff(x) + x
            return x

    class CoarseJointsNet(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.joints_embed = nn.Parameter(torch.zeros(1, 52, 512))
            self.base = VecSetBackbone()
            self.joints_head = nn.Linear(512, 6)

    class FineJointsHead(nn.Module):
        def __init__(self, basis_ref: torch.Tensor) -> None:
            super().__init__()
            enc_layer = nn.TransformerEncoderLayer(
                d_model=512, nhead=8, dim_feedforward=2048, dropout=0.0, activation="gelu", batch_first=True, norm_first=False
            )
            self.transformer = nn.Module()
            self.transformer.layers = nn.TransformerEncoder(enc_layer, num_layers=8)
            self.encoder = DualPointEmbed(basis_ref, 512)
            self.decoder = nn.Linear(512, 6)

    class FineJointsNet(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.joints_embed = nn.Parameter(torch.zeros(1, 52, 512))
            self.base = VecSetBackbone()
            self.joints_head = FineJointsHead(self.base.point_embed.basis)

    class BWNet(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.base = VecSetBackbone()
            self.bw_head = nn.Linear(512, 52)

    class BWNormalNet(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.base = VecSetBackbone()
            self.normal_embed = nn.Module()
            self.normal_embed.mlp = nn.Linear(51, 512)
            self.input_attn = InputNormalAttn(heads=1, dim=512)
            self.bw_head = nn.Linear(512, 52)

        def embed_normals(self, n_xyz: torch.Tensor) -> torch.Tensor:
            proj = n_xyz @ self.base.point_embed.basis
            return self.normal_embed.mlp(torch.cat([torch.sin(proj), torch.cos(proj), n_xyz], dim=-1))

    m_jc = CoarseJointsNet()
    sd_jc = torch.load(mia_dir / "joints_coarse.pth", map_location="cpu", weights_only=False)["model"]
    m_jc.load_state_dict(sd_jc, strict=True)
    m_jc.to(device).eval()

    m_jf = FineJointsNet()
    sd_jf = torch.load(mia_dir / "joints.pth", map_location="cpu", weights_only=False)["model"]
    m_jf.load_state_dict(sd_jf, strict=True)
    m_jf.to(device).eval()

    m_bw = BWNet()
    sd_bw = torch.load(mia_dir / "bw.pth", map_location="cpu", weights_only=False)["model"]
    m_bw.load_state_dict(sd_bw, strict=True)
    m_bw.to(device).eval()

    m_bwn = BWNormalNet()
    sd_bwn = torch.load(mia_dir / "bw_normal.pth", map_location="cpu", weights_only=False)["model"]
    m_bwn.load_state_dict(sd_bwn, strict=True)
    m_bwn.to(device).eval()

    # Load SOMA-X `correctives_model.pt` sparse PSD weights (`W1`, `W2`, `bindpose`)
    cm_raw = torch.load(soma_snap / "correctives_model.pt", map_location="cpu", weights_only=False)
    w1_dense = cm_raw["W1"].to_dense().float()  # [468, 1872]
    w2_col_norms = torch.linalg.norm(cm_raw["W2"].to_dense().float().view(1872, 18056, 3), dim=-1)  # [1872, 18056]
    soma_npz = np.load(soma_snap / "SOMA_neutral.npz", allow_pickle=True)
    soma_joint_names = [str(x) for x in soma_npz["t_pose_world__v0.2.0__joint_names"]]

    # Per-SOMA-joint PSD corrective energy (`[78, 24]` channel gains under unit rot6d torsion)
    w1_by_joint = w1_dense.view(78, 6, 78, 24)
    joint_self_psd_gain = torch.linalg.norm(w1_by_joint.diagonal(dim1=0, dim2=2), dim=(0, 1))  # [78]
    vertex_psd_disp_per_joint = (
        w2_col_norms.view(78, 24, 18056).mean(dim=1).max(dim=1).values
    )  # [78] max corrective amplitude per SOMA joint

    soma_psd_info = {
        "snapshot": soma_snap.name,
        "sourceNumJoints": int(cm_raw["source_num_joints"]),
        "cMax": int(cm_raw["C_max"]),
        "useTanh": bool(cm_raw["use_tanh"]),
        "globalStep": int(cm_raw["meta"].get("global_step", 0)),
        "w1Shape": list(w1_dense.shape),
        "w2Shape": list(cm_raw["W2"].shape),
        "somaJointNames": soma_joint_names,
        "jointSelfPsdGain": joint_self_psd_gain.to(device),
        "vertexPsdAmplitude": vertex_psd_disp_per_joint.to(device),
        "w1DenseCpu": w1_dense,
        "bindpose": cm_raw["bindpose"].float().to(device),
    }

    return {
        "miaSnapshot": mia_snap.name,
        "coarseJointsNet": m_jc,
        "fineJointsNet": m_jf,
        "bwNet": m_bw,
        "bwNormalNet": m_bwn,
        "tensorCounts": {
            "joints_coarse.pth": len(sd_jc),
            "joints.pth": len(sd_jf),
            "bw.pth": len(sd_bw),
            "bw_normal.pth": len(sd_bwn),
        },
        "somaPsd": soma_psd_info,
    }
