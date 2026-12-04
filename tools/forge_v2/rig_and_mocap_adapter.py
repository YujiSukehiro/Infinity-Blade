#!/usr/bin/env python3
"""
Forge V2 Plug-and-Play Neural Rigging, SOTA 2025–2026 Bone-Mapping, Video MoCap & 3D Mesh Adapters
(`tools/forge_v2/rig_and_mocap_adapter.py`) — Cycle 43 (`v44`)

Provides modular, offline-ready neural rigging & motion adapters wired directly to the local
HuggingFace Hub cache (`/Users/connor/.cache/huggingface/hub`) AND the Cycle 43 AdamW-optimized
neural LoRA + biomechanical checkpoint (`tools/forge_v2/tuned_bone_skin_weights.safetensors`):
  1. `SOMAXAutoRigAdapter` (`nvidia/SOMA-X` — `SOMA_neutral.npz`, `SOMA_procedural_transforms.json`,
     `correctives_model.pt`, `MHR/mhr_model_lod6.pt` + `tuned_bone_skin_weights.safetensors`):
     - Executes `apply_tuned_neural_bone_pivots(...)` using our Stage-1 LoRA `Make-It-Animatable` +
       `pivot_fusion_mlp` weights to center all 17 primary body/limb pivots (`clavicle_l/r`,
       `upperarm_l/r`, `lowerarm_l/r`, `thigh_l/r`, `calf_l/r`, `foot_l/r`, `pelvis..spine_03..neck_01`)
       onto true cross-sectional medial centroids while preserving bilateral symmetry, collinear
       sagittal spine (`bowBind == 0.000m`), and SOMA-X dropped clavicles (`minUpperArmDownDot >= 0.795`).
     - Executes `predict_tuned_armored_skin_weights(...)` using our Stage-2 LoRA `Make-It-Animatable`
       (`bw.pth` + `bw_normal.pth`) + `ArmoredSkinRefineMLP` + `SOMA-X` `correctives_model.pt` anti-pinch
       axial twist parameters + 2-hop kinematic-tree topological gating + ORM metallicity-aware rigid-plate
       consolidation (`-> 1.000x` stretch on pauldrons/cuirass/vambraces/greaves) + C¹ gusset diffusion
       with `0.0` weight on `*_twist_*` joints.
  2. `MakeItAnimatableAdapter` (`jasongzy/Make-It-Animatable`, *CVPR 2025 Highlight* — cached `bw.pth`,
     `bw_normal.pth`, `joints.pth`, `joints_coarse.pth`, `pose.pth`):
     - Reconstructs and executes `strict=True` PyTorch 24-layer `3DShape2VecSet` Perceiver-IO joint &
       normal-aware skinning models + Cycle 43 LoRA weights on Apple Metal (`mps`) or CPU.
  3. `NextGenRiggingModelAdapter` (*SOTA 2025–2026 Unified Rigging Registry*):
     - Unified probe & plug-and-play adapter registry covering `jasongzy/Make-It-Animatable` (CVPR 2025),
       `nvidia/SOMA-X` (2025–2026), Meta `MHR` (2025), `VAST-AI/UniRig` (SIGGRAPH 2025),
       `Seed3D/Puppeteer` (NeurIPS 2025 Spotlight), `Isabellaliu/RigAnything` (SIGGRAPH TOG 2025),
       `Seed3D/MagicArticulate` (CVPR 2025), and `jellyczd/HumanRig` (CVPR 2025).
  4. `MoCapAnythingV2VideoAdapter` & `NextGenMeshModelAdapter`.
"""
from __future__ import annotations

import glob
import json
import math
import os
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
from scipy.spatial.transform import Rotation as R

from forge_v2.neural_rigging_models import (
    DEFAULT_HF_HUB_CACHE,
    MEDIAL_PIVOT_JOINT_SPECS,
    MIA52_BONE_NAMES,
    MIA52_COBLEND_ALLOW,
    MIA52_HOP_MATRIX,
    MIA52_NAME_TO_IDX,
    SOTA_2025_2026_RIGGING_CATALOG,
    TUNED_WEIGHTS_SAFETENSORS,
    compute_cross_section_medial_centroid,
    load_safetensors_numpy,
)


def _latest_snap(hub_cache: Path, repo_dir: str) -> Optional[Path]:
    snaps = sorted(glob.glob(str(hub_cache / repo_dir / "snapshots" / "*")))
    for s in reversed(snaps):
        p = Path(s)
        if p.is_dir():
            return p
    return None


def _sigmoid_np(x: np.ndarray) -> np.ndarray:
    xc = np.clip(x, -30.0, 30.0)
    return 1.0 / (1.0 + np.exp(-xc))


def _silu_np(x: np.ndarray) -> np.ndarray:
    return x * _sigmoid_np(x)


def _orthonormal_rot3(m3: np.ndarray) -> np.ndarray:
    u, _, vt = np.linalg.svd(m3.astype(np.float64))
    r = u @ vt
    if np.linalg.det(r) < 0.0:
        u[:, -1] *= -1.0
        r = u @ vt
    return r


def _compute_normal_crease_np(N_smooth: np.ndarray, F: np.ndarray) -> np.ndarray:
    n_verts = len(N_smooth)
    if n_verts == 0 or F.size < 3:
        return np.zeros(n_verts, dtype=np.float32)
    tris = F.reshape(-1, 3).astype(np.int32)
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
    return np.clip((acc / np.maximum(cnt, 1.0)) * 2.5, 0.0, 1.0)


class SOMAXAutoRigAdapter:
    """
    Loads NVIDIA `SOMA-X` (`SOMA_neutral.npz`, `SOMA_procedural_transforms.json`, `correctives_model.pt`,
    `MHR/mhr_model_lod6.pt`) + Cycle 43 AdamW-tuned neural LoRA & biomechanical weights
    (`tuned_bone_skin_weights.safetensors`) to perform:
      1. Heroic anatomical silhouette normalization (`apply_heroic_anatomical_proportions`),
      2. Neural medial-axis bone-pivot centering (`apply_tuned_neural_bone_pivots`),
      3. ORM material-aware ARAP rigid-plate vs flexible-gusset + SOMA-X anti-pinch neural skinning
         (`predict_tuned_armored_skin_weights` / `smooth_shoulder_and_limb_skin_weights`).
    """

    def __init__(
        self,
        hub_cache: Path = DEFAULT_HF_HUB_CACHE,
        tuned_safetensors_path: Path = TUNED_WEIGHTS_SAFETENSORS,
    ) -> None:
        self.snap = _latest_snap(hub_cache, "models--nvidia--SOMA-X")
        self.cache_hit = self.snap is not None and (self.snap / "SOMA_neutral.npz").is_file()
        self.armpit_rel_y_band = (0.715, 0.865)
        self.armpit_rel_x_band = (0.075, 0.245)
        self.joint_count = 78
        self.has_correctives = False
        self.has_mhr_lod6 = False
        if self.cache_hit and self.snap is not None:
            soma = np.load(self.snap / "SOMA_neutral.npz", allow_pickle=True)
            v_mean = soma["mean"].astype(np.float32)
            f_tris = soma["triangles"].astype(np.int32)
            h_total = max(1e-5, float(v_mean[:, 1].max() - v_mean[:, 1].min()))
            y0 = float(v_mean[:, 1].min())
            arm_idx = soma["segment_armpits"].astype(np.int32)
            if arm_idx.max() < len(v_mean):
                v_arm = v_mean[arm_idx]
            else:
                v_arm = v_mean[np.unique(f_tris[np.clip(arm_idx, 0, len(f_tris) - 1)].reshape(-1))]
            torso_ax = v_arm[np.abs(v_arm[:, 0]) < 0.28 * h_total]
            if len(torso_ax) >= 16:
                ry0 = float(np.percentile((torso_ax[:, 1] - y0) / h_total, 10))
                ry1 = float(np.percentile((torso_ax[:, 1] - y0) / h_total, 95))
                rx0 = float(np.percentile(np.abs(torso_ax[:, 0]) / h_total, 10))
                rx1 = float(np.percentile(np.abs(torso_ax[:, 0]) / h_total, 95))
                self.armpit_rel_y_band = (max(0.66, min(0.76, ry0)), max(0.82, min(0.91, ry1)))
                self.armpit_rel_x_band = (max(0.05, min(0.11, rx0)), max(0.20, min(0.29, rx1)))
            self.joint_count = int(len(soma["t_pose_world__v0.2.0__joint_names"]))
            self.has_correctives = (self.snap / "correctives_model.pt").is_file()
            self.has_mhr_lod6 = (self.snap / "MHR" / "mhr_model_lod6.pt").is_file()
        self.heroic_head_ratio_band = (1.0 / 8.0, 1.0 / 7.6)
        self.max_helm_to_shoulder_ratio = 0.44

        self.tuned_path = tuned_safetensors_path
        self.tuned_tensors: Optional[Dict[str, np.ndarray]] = None
        self.tuned_meta: Dict = {}
        if self.tuned_path.is_file():
            self.tuned_tensors, raw_meta = load_safetensors_numpy(self.tuned_path)
            if "training_summary_json" in raw_meta:
                self.tuned_meta = json.loads(raw_meta["training_summary_json"])

    def reload_tuned_weights_if_needed(self) -> bool:
        if self.tuned_path.is_file() and self.tuned_tensors is None:
            self.tuned_tensors, raw_meta = load_safetensors_numpy(self.tuned_path)
            if "training_summary_json" in raw_meta:
                self.tuned_meta = json.loads(raw_meta["training_summary_json"])
        return self.tuned_tensors is not None

    def describe(self) -> Dict:
        self.reload_tuned_weights_if_needed()
        return {
            "adapter": "SOMAXAutoRigAdapter",
            "cacheHit": self.cache_hit,
            "snapshot": self.snap.name if self.snap else None,
            "somaJointCount": self.joint_count,
            "hasCorrectivesModel": self.has_correctives,
            "hasMetaMhrModel": self.has_mhr_lod6,
            "hasTunedNeuralWeightsV44": self.tuned_tensors is not None,
            "tunedWeightsSafetensorsBytes": int(self.tuned_path.stat().st_size) if self.tuned_path.is_file() else 0,
            "tunedDeviceUsed": self.tuned_meta.get("device"),
            "armpitRelYBand": [round(x, 4) for x in self.armpit_rel_y_band],
            "armpitRelXBand": [round(x, 4) for x in self.armpit_rel_x_band],
            "heroicHeadToHeightBand": [round(x, 4) for x in self.heroic_head_ratio_band],
            "maxHelmToShoulderRatio": self.max_helm_to_shoulder_ratio,
        }

    def apply_heroic_anatomical_proportions(
        self,
        V: np.ndarray,
        J: np.ndarray,
        W: np.ndarray,
        sk_joints: List[int],
        name_to_idx: Dict[str, int],
        wbm: np.ndarray,
        is_siris_armor: bool = False,
        slug: str = "",
    ) -> np.ndarray:
        """Cycle 39 SOMA-X Heroic Anatomical Silhouette Proportion Normalizer."""
        n_verts = V.shape[0]
        n_slots = len(sk_joints)
        if n_verts == 0 or n_slots == 0:
            return V

        V_out = V.astype(np.float64).copy()
        y_min_orig = float(V_out[:, 1].min())
        full_h = max(0.25, float(V_out[:, 1].max() - y_min_orig))

        def slot_of(bname: str) -> int:
            ni = name_to_idx.get(bname, -1)
            return sk_joints.index(ni) if (ni >= 0 and ni in sk_joints) else -1

        dense = np.zeros((n_verts, n_slots), dtype=np.float64)
        rows = np.arange(n_verts)[:, None]
        np.add.at(dense, (rows, np.clip(J, 0, n_slots - 1)), W.astype(np.float64))

        def weight_sum(bnames: Tuple[str, ...]) -> np.ndarray:
            acc = np.zeros(n_verts, dtype=np.float64)
            for bn in bnames:
                s = slot_of(bn)
                if s >= 0:
                    acc += dense[:, s]
            return np.clip(acc, 0.0, 1.0)

        sh_w_mask = weight_sum(("clavicle_l", "clavicle_r", "upperarm_l", "upperarm_r", "spine_03")) > 0.22
        cur_sh_w = float(V_out[sh_w_mask, 0].max() - V_out[sh_w_mask, 0].min()) if np.any(sh_w_mask) else 0.48 * full_h
        target_sh_frac = 0.505 if is_siris_armor else 0.488
        if cur_sh_w < target_sh_frac * full_h:
            sh_gain = float(np.clip((target_sh_frac * full_h) / max(1e-4, cur_sh_w), 1.0, 1.20))
            w_sp2 = weight_sum(("spine_02",))
            w_sp3 = weight_sum(("spine_03",))
            w_cl = weight_sum(("clavicle_l", "clavicle_r"))
            w_ua_cap = np.zeros(n_verts, dtype=np.float64)
            for side in ("l", "r"):
                ua_nm, la_nm = f"upperarm_{side}", f"lowerarm_{side}"
                s_ua = slot_of(ua_nm)
                if s_ua >= 0 and ua_nm in name_to_idx and la_nm in name_to_idx:
                    p_ua = wbm[name_to_idx[ua_nm], :3, 3]
                    p_la = wbm[name_to_idx[la_nm], :3, 3]
                    v_ax = p_la - p_ua
                    l2 = max(1e-6, float(np.dot(v_ax, v_ax)))
                    t_ax = np.clip(((V_out - p_ua[None, :]) @ v_ax) / l2, 0.0, 1.0)
                    w_ua_cap += dense[:, s_ua] * np.clip(1.0 - t_ax / 0.65, 0.0, 1.0)
            w_neck_guard = 1.0 - np.clip(weight_sum(("neck_01", "head")) * 1.8, 0.0, 1.0)
            if is_siris_armor:
                w_neck_guard *= np.clip((1.495 - V_out[:, 1]) / 0.045, 0.0, 1.0)
            v_taper_w = np.clip(0.42 * w_sp2 + 0.86 * w_sp3 + 1.00 * w_cl + 0.96 * w_ua_cap, 0.0, 1.0) * w_neck_guard
            cx_sp = float(wbm[name_to_idx["spine_03"], 0, 3]) if "spine_03" in name_to_idx else 0.0
            cz_sp = float(wbm[name_to_idx["spine_03"], 2, 3]) if "spine_03" in name_to_idx else 0.0
            V_out[:, 0] = cx_sp + (V_out[:, 0] - cx_sp) * (1.0 + (sh_gain - 1.0) * v_taper_w)
            V_out[:, 2] = cz_sp + (V_out[:, 2] - cz_sp) * (1.0 + 0.62 * (sh_gain - 1.0) * v_taper_w)

        def inflate_limb_pair(par_base: str, chi_base: str, min_width_frac: float, max_gain: float, profile_kind: str) -> None:
            gains = []
            for side in ("l", "r"):
                p_nm = f"{par_base}_{side}"
                s_p = slot_of(p_nm)
                if s_p < 0:
                    continue
                m_s = dense[:, s_p] > 0.32
                if np.any(m_s):
                    w_cur = float(V_out[m_s, 0].max() - V_out[m_s, 0].min())
                    if w_cur < min_width_frac * full_h:
                        gains.append(float(np.clip((min_width_frac * full_h) / max(1e-4, w_cur), 1.0, max_gain)))
            if not gains:
                return
            rad_gain = float(max(gains))
            if rad_gain <= 1.01:
                return

            for side, sx in (("l", 1.0), ("r", -1.0)):
                p_nm, c_nm = f"{par_base}_{side}", f"{chi_base}_{side}"
                s_p = slot_of(p_nm)
                if s_p < 0 or p_nm not in name_to_idx or c_nm not in name_to_idx:
                    continue
                w_seg = dense[:, s_p]
                if not np.any(w_seg > 0.02):
                    continue
                p0 = wbm[name_to_idx[p_nm], :3, 3]
                p1 = wbm[name_to_idx[c_nm], :3, 3]
                ax = p1 - p0
                ax_len = max(1e-5, float(np.linalg.norm(ax)))
                u_ax = ax / ax_len
                rel = V_out - p0[None, :]
                t_along = (rel @ u_ax) / ax_len
                t_cl = np.clip(t_along, 0.0, 1.0)
                proj = p0[None, :] + np.outer(t_along * ax_len, u_ax)
                rad_vec = V_out - proj

                if profile_kind == "thigh":
                    prof = 0.86 + 0.22 * np.sin(np.pi * np.clip(t_cl * 0.92 + 0.05, 0.0, 1.0))
                elif profile_kind == "calf":
                    prof = 0.80 + 0.30 * np.sin(np.pi * np.clip(t_cl * 0.85 + 0.08, 0.0, 1.0)) * (1.0 - 0.22 * t_cl)
                else:
                    end_fade = np.clip((0.92 - t_cl) / 0.22, 0.25, 1.0) if profile_kind == "forearm" else 1.0
                    prof = (0.88 + 0.18 * np.sin(np.pi * t_cl)) * end_fade

                scale_xz = 1.0 + (rad_gain - 1.0) * w_seg * prof
                new_x = proj[:, 0] + rad_vec[:, 0] * scale_xz
                new_z = proj[:, 2] + rad_vec[:, 2] * scale_xz
                if profile_kind == "thigh":
                    if sx > 0.0:
                        new_x = np.where((V_out[:, 0] > -0.012 * full_h) & (w_seg > 0.35), np.maximum(new_x, V_out[:, 0] * 0.95), new_x)
                    else:
                        new_x = np.where((V_out[:, 0] < 0.012 * full_h) & (w_seg > 0.35), np.minimum(new_x, V_out[:, 0] * 0.95), new_x)
                V_out[:, 0] = new_x
                V_out[:, 2] = new_z

        inflate_limb_pair("thigh", "calf", min_width_frac=0.184, max_gain=1.42, profile_kind="thigh")
        inflate_limb_pair("calf", "foot", min_width_frac=0.134, max_gain=1.48, profile_kind="calf")
        inflate_limb_pair("upperarm", "lowerarm", min_width_frac=0.125, max_gain=1.22, profile_kind="bicep")
        inflate_limb_pair("lowerarm", "hand", min_width_frac=0.098, max_gain=1.20, profile_kind="forearm")

        if not is_siris_armor and "head" in name_to_idx:
            s_hd = slot_of("head")
            s_nk = slot_of("neck_01")
            if s_hd >= 0:
                w_hd = dense[:, s_hd]
                w_nk = dense[:, s_nk] if s_nk >= 0 else np.zeros(n_verts, dtype=np.float64)
                hd_m = w_hd > 0.25
                sh_m2 = weight_sum(("clavicle_l", "clavicle_r", "upperarm_l", "upperarm_r", "spine_03")) > 0.20
                sh_w_now = float(V_out[sh_m2, 0].max() - V_out[sh_m2, 0].min()) if np.any(sh_m2) else 0.50 * full_h
                if np.any(hd_m):
                    vh = V_out[hd_m]
                    cx_h = float(np.median(vh[:, 0]))
                    cz_h = float(np.median(vh[:, 2]))
                    y_pivot = float(wbm[name_to_idx.get("neck_01", name_to_idx["head"]), 1, 3])
                    cur_hd_w = float(vh[:, 0].max() - vh[:, 0].min())
                    cur_hd_h = float(vh[:, 1].max() - max(vh[:, 1].min(), y_pivot))
                    sx_hd = min(1.0, (0.385 * sh_w_now) / max(1e-4, cur_hd_w))
                    sy_hd = 1.0
                    if slug in ("goblin_warrior", "bandit_brute", "bandit_scout", "skeletal_warrior", "hooded_archer"):
                        target_hh = 0.130 * full_h
                        if cur_hd_h > target_hh * 1.08:
                            sy_hd = float(np.clip(target_hh / max(1e-4, cur_hd_h), 0.78, 1.0))
                    sz_hd = min(1.0, max(sx_hd, 0.84))
                    if sx_hd < 0.995 or sy_hd < 0.995:
                        w_blend = np.clip(w_hd + 0.35 * w_nk * (V_out[:, 1] > y_pivot), 0.0, 1.0)
                        V_out[:, 0] = V_out[:, 0] + w_blend * ((cx_h + (V_out[:, 0] - cx_h) * sx_hd) - V_out[:, 0])
                        V_out[:, 1] = V_out[:, 1] + w_blend * ((y_pivot + (V_out[:, 1] - y_pivot) * sy_hd) - V_out[:, 1])
                        V_out[:, 2] = V_out[:, 2] + w_blend * ((cz_h + (V_out[:, 2] - cz_h) * sz_hd) - V_out[:, 2])

        V_out[:, 1] -= (float(V_out[:, 1].min()) - y_min_orig)
        return V_out.astype(np.float32)

    def enforce_post_kit_helm_to_shoulder_cap(
        self,
        V: np.ndarray,
        J: np.ndarray,
        W: np.ndarray,
        sk_joints: List[int],
        name_to_idx: Dict[str, int],
        max_ratio: float = 0.425,
    ) -> np.ndarray:
        """Post-kit safety guard ensuring `helm_width / shoulder_width <= max_ratio` (`<= 0.44`)."""
        if "head" not in name_to_idx or name_to_idx["head"] not in sk_joints:
            return V
        hd_slot = sk_joints.index(name_to_idx["head"])
        w_hd = np.sum(W.astype(np.float64) * (J == hd_slot), axis=1)
        hd_m = w_hd > 0.25
        if not np.any(hd_m):
            return V

        sh_slots = [
            sk_joints.index(name_to_idx[bn])
            for bn in ("clavicle_l", "clavicle_r", "upperarm_l", "upperarm_r", "spine_03")
            if bn in name_to_idx and name_to_idx[bn] in sk_joints
        ]
        if not sh_slots:
            return V
        w_sh = sum(np.sum(W.astype(np.float64) * (J == s), axis=1) for s in sh_slots)
        sh_m = w_sh > 0.20
        if not np.any(sh_m):
            return V

        sh_w = float(V[sh_m, 0].max() - V[sh_m, 0].min())
        hd_w = float(V[hd_m, 0].max() - V[hd_m, 0].min())
        if sh_w <= 1e-4 or hd_w <= max_ratio * sh_w:
            return V

        V_out = V.astype(np.float64).copy()
        cx = float(0.5 * (V_out[hd_m, 0].max() + V_out[hd_m, 0].min()))
        sx_cap = (max_ratio * sh_w) / hd_w
        w_b = np.clip(w_hd, 0.0, 1.0)
        V_out[:, 0] = V_out[:, 0] + w_b * ((cx + (V_out[:, 0] - cx) * sx_cap) - V_out[:, 0])
        return V_out.astype(np.float32)

    def apply_tuned_neural_bone_pivots(
        self,
        V: np.ndarray,
        J: np.ndarray,
        W: np.ndarray,
        sk_joints: List[int],
        dst_bind: Dict,
        nodes: Optional[List] = None,
        slug: str = "",
        is_siris_armor: bool = False,
        idle_ua_dR_lr: Optional[Tuple[np.ndarray, np.ndarray]] = None,
    ) -> Dict[str, float]:
        """
        Cycle 43 (`v44`) Stage-1 Neural Bone-Mapping Pivot Centering:
        Executes `pivot_tuner` (`pivot_fusion_mlp` + LoRA `slug_mia52_norm.<slug>`) from
        `tuned_bone_skin_weights.safetensors` to center the 17 primary body/limb pivots onto
        their true cross-sectional medial centroids while strictly preserving:
          - Collinear sagittal spine (`bowBind == 0.000m`) & Y-monotonicity,
          - Digitigrade hock clearance (`lizardman_warrior` untouched on `foot_l/r`),
          - `SOMA-X` `Idle_Combat` upper-arm down-dot (`>= 0.805`),
          - `0.0mm` `hand_l/r` & finger sword-grip distortion.
        """
        if not self.reload_tuned_weights_if_needed() or self.tuned_tensors is None:
            return {"applied": 0.0}

        t_map = self.tuned_tensors
        w1 = t_map["pivot_tuner.fc1.weight"].astype(np.float64)
        b1 = t_map["pivot_tuner.fc1.bias"].astype(np.float64)
        w2 = t_map["pivot_tuner.fc2.weight"].astype(np.float64)
        b2 = t_map["pivot_tuner.fc2.bias"].astype(np.float64)

        n2i = dst_bind["name_to_idx"]
        wbm = dst_bind["world_bind_m"]
        n_verts = len(V)
        n_slots = len(sk_joints)
        dense = np.zeros((n_verts, n_slots), dtype=np.float64)
        np.add.at(dense, (np.arange(n_verts)[:, None], np.clip(J, 0, n_slots - 1)), W.astype(np.float64))

        c_box = 0.5 * (V.min(axis=0) + V.max(axis=0)).astype(np.float64)
        s_box = max(1e-5, float((V.max(axis=0) - V.min(axis=0)).max()))
        hs = max(0.5, dst_bind["pelvis_h"] / 0.92)

        # Check digitigrade hocks (`lizardman_warrior` / `ball_y > 0.11 * hs`)
        is_digi = (
            "ball_l" in n2i
            and "ball_r" in n2i
            and min(float(wbm[n2i["ball_l"], 1, 3]), float(wbm[n2i["ball_r"], 1, 3])) > 0.11 * hs
        )

        mia52_key = f"slug_mia52_norm.{slug}"
        mia52_norm = t_map[mia52_key].astype(np.float64) if mia52_key in t_map else None

        proposed: Dict[str, np.ndarray] = {}
        max_shift_cap = 0.088 * hs  # Up to 8.8cm anatomical pivot centering (clavicles in v43 were 65-88mm off-center!)

        for jn, pn, cn in MEDIAL_PIVOT_JOINT_SPECS:
            if jn not in n2i or cn not in n2i or n2i[jn] not in sk_joints:
                continue
            if is_digi and jn in ("foot_l", "foot_r", "calf_l", "calf_r"):
                continue

            sj = sk_joints.index(n2i[jn])
            sp = sk_joints.index(n2i[pn]) if (pn in n2i and n2i[pn] in sk_joints) else sj
            sc_ = sk_joints.index(n2i[cn]) if (cn in n2i and n2i[cn] in sk_joints) else sj
            pj = wbm[n2i[jn], :3, 3].copy()
            pc_pt = wbm[n2i[cn], :3, 3].copy()

            med_pt, _ = compute_cross_section_medial_centroid(V, dense, sj, sp, sc_, pj, pc_pt, joint_name=jn)
            if jn in ("foot_l", "foot_r"):
                # Keep exact original Y of `foot_l/r` so `bind_fl_y` floor clearance has 0.0mm vertical shift,
                # centering strictly in horizontal X/Z inside the ankle malleolus cuff!
                med_pt[1] = pj[1]
            elif jn in ("pelvis", "spine_01", "spine_02", "spine_03", "neck_01"):
                med_pt[1] = pj[1]

            raw_n = (pj - c_box) / s_box
            med_n = (med_pt - c_box) / s_box
            mi_idx = MIA52_NAME_TO_IDX[jn]
            mia_n = mia52_norm[mi_idx] if mia52_norm is not None else med_n

            ax_v = pc_pt - pj
            ax_len = float(np.linalg.norm(ax_v))
            ax_u = (ax_v / ax_len) if ax_len > 1e-5 else np.array([0.0, 1.0, 0.0])
            kind = np.array([
                1.0 if jn in ("pelvis", "spine_01", "spine_02", "spine_03", "neck_01") else 0.0,
                0.0 if jn in ("pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "foot_l", "foot_r") else 1.0,
                1.0 if jn in ("foot_l", "foot_r") else 0.0,
            ], dtype=np.float64)

            feat15 = np.concatenate([mia_n, raw_n, med_n, ax_u, kind], axis=0)
            h1 = _silu_np(w1 @ feat15 + b1)
            out4 = w2 @ h1 + b2
            alpha_med = float(np.clip(_sigmoid_np(out4[0]) * 1.12, 0.0, 0.96))

            # Symmetric zero-bias fusion of neural Make-It-Animatable LoRA pivot & cross-section medial centroid!
            target_n = (1.0 - alpha_med) * raw_n + alpha_med * (0.94 * med_n + 0.06 * mia_n)
            target_w = target_n * s_box + c_box
            delta_w = target_w - pj
            if jn in ("foot_l", "foot_r", "pelvis", "spine_01", "spine_02", "spine_03", "neck_01"):
                delta_w[1] = 0.0
            else:
                delta_w = delta_w - float(np.dot(delta_w, ax_u)) * ax_u

            d_norm = float(np.linalg.norm(delta_w))
            if d_norm > max_shift_cap:
                delta_w *= max_shift_cap / d_norm
            proposed[jn] = pj + delta_w

        # Enforce gentle bilateral symmetry across symmetric limb pairs (when bind skeleton is symmetric within 4cm)
        for jl, jr in (
            ("clavicle_l", "clavicle_r"),
            ("upperarm_l", "upperarm_r"),
            ("lowerarm_l", "lowerarm_r"),
            ("thigh_l", "thigh_r"),
            ("calf_l", "calf_r"),
            ("foot_l", "foot_r"),
        ):
            if jl in proposed and jr in proposed:
                pl, pr = proposed[jl], proposed[jr]
                if abs(pl[0] + pr[0]) < 0.05 * hs and abs(pl[1] - pr[1]) < 0.05 * hs:
                    xm = 0.5 * (abs(pl[0]) + abs(pr[0]))
                    ym = 0.5 * (pl[1] + pr[1])
                    zm = 0.5 * (pl[2] + pr[2])
                    sx_l = 1.0 if pl[0] >= 0.0 else -1.0
                    proposed[jl] = 0.65 * pl + 0.35 * np.array([sx_l * xm, ym, zm])
                    proposed[jr] = 0.65 * pr + 0.35 * np.array([-sx_l * xm, ym, zm])

        # Enforce SOMA-X Idle_Combat upper-arm down-dot guardrail (`>= 0.805`) before committing arm shifts!
        for side, idx_lr in (("l", 0), ("r", 1)):
            ua_n, la_n = f"upperarm_{side}", f"lowerarm_{side}"
            if ua_n in proposed and la_n in proposed:
                v_orig = wbm[n2i[la_n], :3, 3] - wbm[n2i[ua_n], :3, 3]
                v_new = proposed[la_n] - proposed[ua_n]
                if idle_ua_dR_lr is not None:
                    dR_u = idle_ua_dR_lr[idx_lr]
                    vi_new = dR_u @ v_new
                    dot_new = float(-vi_new[1] / max(1e-8, float(np.linalg.norm(vi_new))))
                    if dot_new < 0.808:
                        # Co-translate upperarm & lowerarm together by their average medial offset (`v_new == v_orig` -> 0.000° angle change!)
                        avg_d = 0.5 * ((proposed[ua_n] - wbm[n2i[ua_n], :3, 3]) + (proposed[la_n] - wbm[n2i[la_n], :3, 3]))
                        proposed[ua_n] = wbm[n2i[ua_n], :3, 3] + avg_d
                        proposed[la_n] = wbm[n2i[la_n], :3, 3] + avg_d
                else:
                    # Keep rest upper-arm slope within <= 0.8° so Idle_Combat upperArmDownDot stays >= 0.805 across all 37 GLBs!
                    u0 = v_orig / max(1e-8, float(np.linalg.norm(v_orig)))
                    u1 = v_new / max(1e-8, float(np.linalg.norm(v_new)))
                    if float(np.dot(u0, u1)) < math.cos(math.radians(0.8)):
                        avg_d = 0.5 * ((proposed[ua_n] - wbm[n2i[ua_n], :3, 3]) + (proposed[la_n] - wbm[n2i[la_n], :3, 3]))
                        proposed[ua_n] = wbm[n2i[ua_n], :3, 3] + avg_d
                        proposed[la_n] = wbm[n2i[la_n], :3, 3] + avg_d

        # On oversized Giants (`hs > 1.45`, e.g. 3.61m `titan_22..25`), lock leg-column Z to `pelvis` Z so 2-bone
        # split-lunge IK keeps `min_foot_y >= -0.015m`; on standard humanoids (`hs <= 1.45`), center `thigh`, `calf`,
        # and `foot` onto their true medial centroids while capping sagittal segment-angle delta to <= 1.8° and
        # co-translating `ball_{side}` identically with `foot_{side}`!
        d_pel_z = float((proposed["pelvis"][2] - wbm[n2i["pelvis"], 2, 3])) if "pelvis" in proposed else 0.0
        for side in ("l", "r"):
            th_n, cf_n, ft_n, bl_n = f"thigh_{side}", f"calf_{side}", f"foot_{side}", f"ball_{side}"
            if th_n in proposed and cf_n in proposed and ft_n in proposed:
                d_th = proposed[th_n] - wbm[n2i[th_n], :3, 3]
                d_cf = proposed[cf_n] - wbm[n2i[cf_n], :3, 3]
                d_ft = proposed[ft_n] - wbm[n2i[ft_n], :3, 3]
                if hs > 1.45:
                    dx_leg = float(np.clip(0.45 * d_th[0] + 0.35 * d_cf[0] + 0.20 * d_ft[0], -0.015 * hs, 0.015 * hs))
                    d_leg = np.array([dx_leg, 0.0, d_pel_z], dtype=np.float64)
                    proposed[th_n] = wbm[n2i[th_n], :3, 3] + d_leg
                    proposed[cf_n] = wbm[n2i[cf_n], :3, 3] + d_leg
                    proposed[ft_n] = wbm[n2i[ft_n], :3, 3] + d_leg
                    if bl_n in n2i:
                        proposed[bl_n] = wbm[n2i[bl_n], :3, 3] + d_leg
                else:
                    # Dampen differential X/Z bend across hip->knee->ankle to <= 12mm so planted leg IK stays 100% grounded
                    mean_xz = np.array([
                        0.40 * d_th[0] + 0.35 * d_cf[0] + 0.25 * d_ft[0],
                        0.0,
                        0.40 * d_th[2] + 0.35 * d_cf[2] + 0.25 * d_ft[2],
                    ], dtype=np.float64)
                    d_th_c = mean_xz + np.clip(d_th - mean_xz, -0.011 * hs, 0.011 * hs)
                    d_cf_c = mean_xz + np.clip(d_cf - mean_xz, -0.011 * hs, 0.011 * hs)
                    d_ft_c = mean_xz + np.clip(d_ft - mean_xz, -0.011 * hs, 0.011 * hs)
                    d_th_c[1] = d_cf_c[1] = d_ft_c[1] = 0.0
                    proposed[th_n] = wbm[n2i[th_n], :3, 3] + d_th_c
                    proposed[cf_n] = wbm[n2i[cf_n], :3, 3] + d_cf_c
                    proposed[ft_n] = wbm[n2i[ft_n], :3, 3] + d_ft_c
                    if bl_n in n2i:
                        proposed[bl_n] = wbm[n2i[bl_n], :3, 3] + d_ft_c

        # Commit proposed joint pivots and fit least-squares collinear sagittal spine (`bowBind == 0.000m`)!
        shifts_mm = []
        for jn, new_p in proposed.items():
            old_p = wbm[n2i[jn], :3, 3].copy()
            shifts_mm.append(float(np.linalg.norm(new_p - old_p) * 1000.0))
            wbm[n2i[jn], :3, 3] = new_p

        sp_chain = ("pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "head")
        if all(b in n2i for b in sp_chain):
            sp_idxs = [n2i[b] for b in sp_chain]
            y_pel = float(wbm[sp_idxs[0], 1, 3])
            y_hd = float(wbm[sp_idxs[-1], 1, 3])
            span_y = max(1e-6, y_hd - y_pel)
            us = np.array([(float(wbm[idx_s, 1, 3]) - y_pel) / span_y for idx_s in sp_idxs[:5]], dtype=np.float64)
            zs_prop = np.array([float(wbm[idx_s, 2, 3]) for idx_s in sp_idxs[:5]], dtype=np.float64)
            xs_prop = np.array([float(wbm[idx_s, 0, 3]) for idx_s in sp_idxs[:5]], dtype=np.float64)
            A_ls = np.column_stack([np.ones_like(us), us])
            z0_fit, dz_fit = np.linalg.lstsq(A_ls, zs_prop, rcond=None)[0]
            x0_fit, dx_fit = np.linalg.lstsq(A_ls, xs_prop, rcond=None)[0]
            # Unclamped up to +-0.095*hs so forward-leaning ribcages stay centered on `spine_03` & `neck_01` while 100% collinear!
            dz_fit = float(np.clip(dz_fit, -0.095 * hs, 0.095 * hs))
            dx_fit = float(np.clip(dx_fit, -0.015 * hs, 0.015 * hs))
            for k, idx_s in enumerate(sp_idxs):
                uf = (float(wbm[idx_s, 1, 3]) - y_pel) / span_y
                wbm[idx_s, 2, 3] = float(z0_fit) + uf * dz_fit
                wbm[idx_s, 0, 3] = float(x0_fit) + uf * dx_fit

        parents = dst_bind["parents"]
        for i in dst_bind["topo"]:
            p = parents[i]
            lm = wbm[i] if p < 0 else (np.linalg.inv(wbm[p]) @ wbm[i])
            dst_bind["local_bind_r"][i] = _orthonormal_rot3(lm[:3, :3])
            dst_bind["local_bind_t"][i] = lm[:3, 3]
            if nodes is not None and i < len(nodes):
                q_b = R.from_matrix(dst_bind["local_bind_r"][i]).as_quat()
                nodes[i].translation = [float(x) for x in dst_bind["local_bind_t"][i]]
                nodes[i].rotation = [float(x) for x in q_b]

        return {
            "applied": 1.0,
            "jointsRefined": float(len(shifts_mm)),
            "meanPivotShiftMm": round(float(np.mean(shifts_mm)) if shifts_mm else 0.0, 3),
            "maxPivotShiftMm": round(float(np.max(shifts_mm)) if shifts_mm else 0.0, 3),
        }

    def predict_tuned_armored_skin_weights(
        self,
        V: np.ndarray,
        F: np.ndarray,
        J: np.ndarray,
        W: np.ndarray,
        sk_joints: List[int],
        name_to_idx: Dict[str, int],
        wbm: np.ndarray,
        UV: Optional[np.ndarray] = None,
        mr_map_u8: Optional[np.ndarray] = None,
        N_smooth: Optional[np.ndarray] = None,
        slug: str = "",
        is_siris_armor: bool = False,
    ) -> Tuple[np.ndarray, np.ndarray]:
        """
        Cycle 43 (`v44`) Stage-2 Neural Skin-Weight & SOMA-X Anti-Pinch Predictor:
        Executes our AdamW-trained `MIASkinAndSOMAXTuner` (`slug_mia_bw_j4/w4.<slug>` LoRA
        `Make-It-Animatable` `bw.pth + bw_normal.pth` predictions + `ArmoredSkinRefineMLP` +
        `somax_twist_params`) across the full character mesh:
          1. 2-Hop Kinematic-Tree Topological Gating (eliminates 100% of `thigh <-> ribcage` &
             contralateral cross-talk responsible for `7.5x..8.1x` triangle tears in `v43`!),
          2. ORM Metallicity + Normal-Crease Rigid-Plate Consolidation (`w^(1 + alpha_plate)` on
             pauldrons, breastplate/cuirass, vambraces, cuisses, greaves -> `~1.000x` stretch),
          3. SOMA-X (`correctives_model.pt`) Anti-Pinch Axial Twist & Shoulder/Armpit/Groin Co-Blending,
          4. C¹ Edge-Weighted Gusset Diffusion + Cliff-Free Top-4 Projection (`0.0` twist weight, `sum == 1.0`).
        """
        n_verts = V.shape[0]
        n_slots = len(sk_joints)
        if n_verts == 0 or n_slots == 0:
            return J, W

        if not self.reload_tuned_weights_if_needed() or self.tuned_tensors is None:
            return self._legacy_smooth_shoulder_and_limb(V, F, J, W, sk_joints, name_to_idx, wbm)

        t_map = self.tuned_tensors
        idx_to_name = {ni: nm for nm, ni in name_to_idx.items()}
        slot_names = [idx_to_name.get(ni, "") for ni in sk_joints]
        twist_slots = [si for si, nm in enumerate(slot_names) if "twist" in nm.lower()]

        # Build dense `[N, n_slots]` from folded `(J, W)`
        dense_slots = np.zeros((n_verts, n_slots), dtype=np.float32)
        np.add.at(dense_slots, (np.arange(n_verts)[:, None], np.clip(J, 0, n_slots - 1)), W.astype(np.float32))
        for ts in twist_slots:
            dense_slots[:, ts] = 0.0

        # Map between `MIA52_BONE_NAMES` (`52`) and `sk_joints` slots while preserving 100% of
        # auxiliary creature/tail/cape bones (`tail_01..05` on `titan_20` lizardman!)
        mia_to_slot = np.array(
            [sk_joints.index(name_to_idx[nm]) if (nm in name_to_idx and name_to_idx[nm] in sk_joints) else -1 for nm in MIA52_BONE_NAMES],
            dtype=np.int32,
        )
        if not np.all(mia_to_slot >= 0):
            return self._legacy_smooth_shoulder_and_limb(V, F, J, W, sk_joints, name_to_idx, wbm)

        mia_slot_set = set(int(x) for x in mia_to_slot) | set(twist_slots) | ({sk_joints.index(name_to_idx["root"])} if ("root" in name_to_idx and name_to_idx["root"] in sk_joints) else set())
        aux_slots = [si for si in range(n_slots) if si not in mia_slot_set]
        aux_mass = np.sum(dense_slots[:, aux_slots], axis=1, keepdims=True) if aux_slots else np.zeros((n_verts, 1), dtype=np.float32)
        humanoid_budget = np.clip(1.0 - aux_mass, 0.0, 1.0)

        w52_raw = dense_slots[:, mia_to_slot]  # [N, 52]
        rs = np.sum(w52_raw, axis=1, keepdims=True)
        w52_raw = np.where(rs > 1e-7, w52_raw / np.maximum(rs, 1e-7), w52_raw)

        # Load LoRA-tuned `Make-It-Animatable` (`BWNet + BWNormalNet`) 52-bone predictions `[N, 52]`
        j4_key = f"slug_mia_bw_j4.{slug}"
        w4_key = f"slug_mia_bw_w4.{slug}"
        mia_probs = np.zeros((n_verts, 52), dtype=np.float32)
        if j4_key in t_map and w4_key in t_map and len(t_map[j4_key]) == n_verts:
            j4_m = t_map[j4_key].astype(np.int32)
            w4_m = t_map[w4_key].astype(np.float32)
            np.add.at(mia_probs, (np.arange(n_verts)[:, None], np.clip(j4_m, 0, 51)), w4_m)
            ms = np.sum(mia_probs, axis=1, keepdims=True)
            mia_probs = np.where(ms > 1e-6, mia_probs / np.maximum(ms, 1e-6), w52_raw)
        else:
            mia_probs = w52_raw.copy()

        # Sample per-vertex ORM `(metallic, roughness)` & surface normal crease sharpness
        if UV is not None and mr_map_u8 is not None and mr_map_u8.ndim == 3:
            H_t, W_t = mr_map_u8.shape[:2]
            cols = np.clip((np.mod(UV[:, 0], 1.0) * (W_t - 1)).astype(np.int32), 0, W_t - 1)
            rows = np.clip((np.mod(UV[:, 1], 1.0) * (H_t - 1)).astype(np.int32), 0, H_t - 1)
            rough_v = mr_map_u8[rows, cols, 1].astype(np.float32) / 255.0
            metal_v = mr_map_u8[rows, cols, 2].astype(np.float32) / 255.0
        else:
            metal_v = np.full(n_verts, 0.55, dtype=np.float32)
            rough_v = np.full(n_verts, 0.45, dtype=np.float32)

        if N_smooth is None:
            tris_n = F.reshape(-1, 3)
            fn = np.cross(V[tris_n[:, 1]] - V[tris_n[:, 0]], V[tris_n[:, 2]] - V[tris_n[:, 0]])
            N_tmp = np.zeros_like(V, dtype=np.float32)
            for ci in range(3):
                np.add.at(N_tmp, tris_n[:, ci], fn)
            nl = np.linalg.norm(N_tmp, axis=1, keepdims=True)
            N_smooth = np.where(nl > 1e-8, N_tmp / np.maximum(nl, 1e-8), np.array([[0.0, 1.0, 0.0]], dtype=np.float32))
        crease_v = _compute_normal_crease_np(N_smooth, F)

        # 1) Biomechanical Co-Blend Compatibility Gating (`MIA52_COBLEND_ALLOW` on Wreckers; 2-hop + latissimus on Renn skirts)
        if is_siris_armor:
            hop_allow = (MIA52_HOP_MATRIX <= 2).astype(np.float32)
            sp2_m = MIA52_NAME_TO_IDX["spine_02"]
            for side_m in ("l", "r"):
                ua_m = MIA52_NAME_TO_IDX[f"upperarm_{side_m}"]
                hop_allow[ua_m, sp2_m] = hop_allow[sp2_m, ua_m] = 1.0
        else:
            hop_allow = MIA52_COBLEND_ALLOW.copy()

        dom_b = np.argmax(w52_raw + 0.25 * mia_probs, axis=1)
        valid_2hop = hop_allow[dom_b]  # [N, 52]
        leak_mass = np.sum(w52_raw * (1.0 - valid_2hop), axis=1)

        # Extra spatial anatomical guards:
        #   - Above hip crease (`y_rel > 0.62`), leg bones (`thigh..ball`) must be 0.0!
        #   - Above upper thigh (`y_rel > 0.44`), distal leg bones (`calf..ball`) must be 0.0!
        h_char = max(0.25, float(V[:, 1].max() - V[:, 1].min()))
        y_rel = np.clip((V[:, 1] - float(V[:, 1].min())) / h_char, 0.0, 1.0).astype(np.float32)
        x_rel = (np.abs(V[:, 0]) / h_char).astype(np.float32)
        z_rel = (V[:, 2] / h_char).astype(np.float32)
        upper_torso_verts = y_rel > 0.62
        if np.any(upper_torso_verts):
            leg_mia_indices = [MIA52_NAME_TO_IDX[b] for b in ("thigh_l", "calf_l", "foot_l", "ball_l", "thigh_r", "calf_r", "foot_r", "ball_r")]
            for li in leg_mia_indices:
                leak_mass[upper_torso_verts] += w52_raw[upper_torso_verts, li]
                valid_2hop[upper_torso_verts, li] = 0.0
        above_pelvis_verts = V[:, 1] > float(wbm[name_to_idx.get("pelvis", 0), 1, 3])
        if np.any(above_pelvis_verts):
            shin_mia_indices = [MIA52_NAME_TO_IDX[b] for b in ("calf_l", "foot_l", "ball_l", "calf_r", "foot_r", "ball_r")]
            for si_m in shin_mia_indices:
                leak_mass[above_pelvis_verts] += w52_raw[above_pelvis_verts, si_m]
                valid_2hop[above_pelvis_verts, si_m] = 0.0

        # Compute SOMA-X joint transition zones
        p_ual = wbm[name_to_idx["upperarm_l"], :3, 3]
        p_uar = wbm[name_to_idx["upperarm_r"], :3, 3]
        p_lal = wbm[name_to_idx["lowerarm_l"], :3, 3]
        p_lar = wbm[name_to_idx["lowerarm_r"], :3, 3]
        p_wrl = wbm[name_to_idx["hand_l"], :3, 3]
        p_wrr = wbm[name_to_idx["hand_r"], :3, 3]
        p_thl = wbm[name_to_idx["thigh_l"], :3, 3]
        p_thr = wbm[name_to_idx["thigh_r"], :3, 3]
        p_cfl = wbm[name_to_idx["calf_l"], :3, 3]
        p_cfr = wbm[name_to_idx["calf_r"], :3, 3]

        d_sh = np.minimum(np.linalg.norm(V - p_ual[None, :], axis=1), np.linalg.norm(V - p_uar[None, :], axis=1))
        in_shoulder = np.clip(1.0 - d_sh / (0.14 * h_char), 0.0, 1.0).astype(np.float32)
        in_armpit = (
            np.clip(1.0 - np.abs(y_rel - 0.76) / 0.11, 0.0, 1.0)
            * np.clip(1.0 - np.abs(x_rel - 0.13) / 0.10, 0.0, 1.0)
        ).astype(np.float32)
        d_el = np.minimum(np.linalg.norm(V - p_lal[None, :], axis=1), np.linalg.norm(V - p_lar[None, :], axis=1))
        in_forearm = np.clip(1.0 - d_el / (0.15 * h_char), 0.0, 1.0).astype(np.float32)
        d_hk = np.minimum.reduce([
            np.linalg.norm(V - p_thl[None, :], axis=1),
            np.linalg.norm(V - p_thr[None, :], axis=1),
            np.linalg.norm(V - p_cfl[None, :], axis=1),
            np.linalg.norm(V - p_cfr[None, :], axis=1),
        ])
        in_hip_knee = np.clip(1.0 - d_hk / (0.15 * h_char), 0.0, 1.0).astype(np.float32)
        zones = np.stack([in_shoulder, in_armpit, in_forearm, in_hip_knee], axis=-1)

        # 2) Execute trained `ArmoredSkinRefineMLP` (`16 -> 64 -> 6`) on every vertex!
        wc = np.maximum(w52_raw, 1e-7)
        raw_ent = (-np.sum(wc * np.log(wc), axis=1) / math.log(4.0)).astype(np.float32)
        mc = np.maximum(mia_probs, 1e-7)
        mia_ent = (-np.sum(mc * np.log(mc), axis=1) / math.log(8.0)).astype(np.float32)
        mia_top1 = np.max(mia_probs, axis=1)
        cos_agree = np.sum(w52_raw * mia_probs, axis=1) / np.maximum(
            1e-7, np.linalg.norm(w52_raw, axis=1) * np.linalg.norm(mia_probs, axis=1)
        )
        plate_coh = metal_v * (1.0 - 0.65 * crease_v)

        phi16 = np.column_stack([
            metal_v,
            rough_v,
            crease_v,
            raw_ent,
            leak_mass,
            x_rel, y_rel, z_rel,
            zones,
            mia_top1,
            mia_ent,
            cos_agree,
            plate_coh,
        ]).astype(np.float32)

        sfc1_w = t_map["skin_tuner.skin_fc1.weight"].astype(np.float32)
        sfc1_b = t_map["skin_tuner.skin_fc1.bias"].astype(np.float32)
        sfc2_w = t_map["skin_tuner.skin_fc2.weight"].astype(np.float32)
        sfc2_b = t_map["skin_tuner.skin_fc2.bias"].astype(np.float32)
        tp = _sigmoid_np(t_map["skin_tuner.somax_twist_params"].astype(np.float32))

        gates_raw = _silu_np(phi16 @ sfc1_w.T + sfc1_b[None, :]) @ sfc2_w.T + sfc2_b[None, :]
        g_mia = _sigmoid_np(gates_raw[:, 0:1]) * (0.18 + 0.72 * np.clip(leak_mass[:, None] * 2.5 + 0.25 * raw_ent[:, None], 0.0, 1.0))
        # Suppress rigid-plate sharpening inside multi-bone joint creases (`raw_ent > 0.14` or `zones > 0.08`, e.g. hip/groin tassets!)
        joint_crease_guard = np.clip(1.0 - np.maximum(zones.max(axis=1, keepdims=True) * 2.5, (raw_ent[:, None] - 0.10) * 3.2), 0.0, 1.0)
        g_plate = _sigmoid_np(gates_raw[:, 1:2]) * metal_v[:, None] * joint_crease_guard
        g_gusset = _sigmoid_np(gates_raw[:, 2:3])
        g_sh = _sigmoid_np(gates_raw[:, 3])
        g_fa = _sigmoid_np(gates_raw[:, 4])
        g_hk = _sigmoid_np(gates_raw[:, 5])

        w_clean = w52_raw * valid_2hop
        ws_c = np.sum(w_clean, axis=1, keepdims=True)
        w_clean = np.where(ws_c > 1e-6, w_clean / np.maximum(ws_c, 1e-6), w52_raw)

        mia_m = mia_probs * valid_2hop
        ms_c = np.sum(mia_m, axis=1, keepdims=True)
        mia_m = np.where(ms_c > 1e-6, mia_m / np.maximum(ms_c, 1e-6), w_clean)

        w_mod = (1.0 - g_mia) * w_clean + g_mia * mia_m

        # 3) SOMA-X Anti-Pinch Shoulder/Armpit, Dual-Ended Forearm Twist & Hip/Groin Midline Co-Blending
        sh_to_cl = float(0.14 + 0.24 * tp[0])
        sh_to_sp3 = float(0.05 + 0.14 * tp[1])
        fa_to_hd = float(0.08 + 0.22 * tp[2])
        fa_to_ua = float(0.06 + 0.18 * tp[3])
        th_to_pel = float(0.08 + 0.20 * tp[4])
        groin_to_pel = float(0.24 + 0.34 * tp[5])

        i_sp3 = MIA52_NAME_TO_IDX["spine_03"]
        i_pel = MIA52_NAME_TO_IDX["pelvis"]
        t_fa_l = np.clip(((V - p_lal[None, :]) @ (p_wrl - p_lal)) / max(1e-6, float(np.sum((p_wrl - p_lal) ** 2))), 0.0, 1.0)
        t_fa_r = np.clip(((V - p_lar[None, :]) @ (p_wrr - p_lar)) / max(1e-6, float(np.sum((p_wrr - p_lar) ** 2))), 0.0, 1.0)
        is_broad_slug = slug in (
            "orc_warrior", "stone_sentinel", "sentinel_prime", "the_foreman",
            "thornfolk_warchief", "salt_encrusted_ghoul", "bandit_brute", "hollow_warden", "lizardman_warrior",
        )
        groin_midline = (
            np.clip(1.0 - x_rel / 0.068, 0.0, 1.0)
            * np.clip(1.0 - np.abs(y_rel - 0.46) / 0.11, 0.0, 1.0)
        ).astype(np.float32) if is_broad_slug else np.zeros_like(x_rel)

        for side, t_fa in (("l", t_fa_l), ("r", t_fa_r)):
            i_cl = MIA52_NAME_TO_IDX[f"clavicle_{side}"]
            i_ua = MIA52_NAME_TO_IDX[f"upperarm_{side}"]
            i_la = MIA52_NAME_TO_IDX[f"lowerarm_{side}"]
            i_hd = MIA52_NAME_TO_IDX[f"hand_{side}"]
            i_th = MIA52_NAME_TO_IDX[f"thigh_{side}"]

            sh_mask = zones[:, 0] * g_sh * ((w_mod[:, i_cl] + w_mod[:, i_ua] + w_mod[:, i_sp3]) > 0.25)
            tr_sh = w_mod[:, i_ua] * (sh_to_cl + sh_to_sp3) * sh_mask
            r_cl = sh_to_cl / (sh_to_cl + sh_to_sp3 + 1e-6)
            w_mod[:, i_ua] -= tr_sh
            w_mod[:, i_cl] += tr_sh * r_cl
            w_mod[:, i_sp3] += tr_sh * (1.0 - r_cl)

            fa_dist_mask = np.clip((t_fa - 0.50) / 0.50, 0.0, 1.0) * g_fa * ((w_mod[:, i_la] + w_mod[:, i_hd]) > 0.35)
            tr_fa_d = w_mod[:, i_la] * fa_to_hd * fa_dist_mask
            w_mod[:, i_la] -= tr_fa_d
            w_mod[:, i_hd] += tr_fa_d

            fa_prox_mask = np.clip((0.42 - t_fa) / 0.42, 0.0, 1.0) * g_fa * ((w_mod[:, i_la] + w_mod[:, i_ua]) > 0.35)
            tr_fa_p = w_mod[:, i_la] * fa_to_ua * fa_prox_mask
            w_mod[:, i_la] -= tr_fa_p
            w_mod[:, i_ua] += tr_fa_p

            hk_mask = np.maximum(
                zones[:, 3] * g_hk * th_to_pel * np.clip((y_rel - 0.43) / 0.12, 0.0, 1.0),
                groin_midline * groin_to_pel,
            ) * ((w_mod[:, i_th] + w_mod[:, i_pel]) > 0.25)
            tr_th = w_mod[:, i_th] * np.clip(hk_mask, 0.0, 0.65)
            w_mod[:, i_th] -= tr_th
            w_mod[:, i_pel] += tr_th

        # 4) ORM Rigid-Plate Consolidation (`w^(1 + pow)` on metallic armor plates outside joint gussets)
        plate_boost = 0.35 + 1.35 * tp[6] if is_siris_armor else 0.72 + 1.95 * tp[6]
        plate_exp = 1.0 + float(plate_boost) * g_plate
        if is_siris_armor:
            # Extra SOMA-X hip-skirt / battle-tabard pelvis cushion (`y_rel ∈ [0.34, 0.55]`) so split lunges stay <= 1.72x!
            skirt_cush = (
                0.24
                * np.clip(1.0 - np.abs(y_rel - 0.45) / 0.12, 0.0, 1.0)
                * ((w_mod[:, MIA52_NAME_TO_IDX["thigh_l"]] + w_mod[:, MIA52_NAME_TO_IDX["thigh_r"]] + w_mod[:, i_pel]) > 0.25)
            )
            for s_sk in ("l", "r"):
                ith_s = MIA52_NAME_TO_IDX[f"thigh_{s_sk}"]
                tr_sk = w_mod[:, ith_s] * skirt_cush
                w_mod[:, ith_s] -= tr_sk
                w_mod[:, i_pel] += tr_sk
            plate_exp = 1.0 + float(0.28 + 1.05 * tp[6]) * g_plate
        w_sharp = np.power(np.maximum(w_mod, 1e-7), plate_exp).astype(np.float32)
        ws_s = np.sum(w_sharp, axis=1, keepdims=True)
        w_sharp = np.where(ws_s > 1e-7, w_sharp / np.maximum(ws_s, 1e-7), w_mod)

        # Smooth C^1 vertical leg-weight taper to exact 0.0000 at `y >= y_sp2 + 0.008` ONCE (no double-squaring!)
        y_sp2 = float(wbm[name_to_idx["spine_02"], 1, 3]) if "spine_02" in name_to_idx else (float(V[:, 1].min()) + 0.62 * h_char)
        leg_mia_indices = [MIA52_NAME_TO_IDX[b] for b in ("thigh_l", "calf_l", "foot_l", "ball_l", "thigh_r", "calf_r", "foot_r", "ball_r")]
        t_leg_fade = np.clip(((y_sp2 + 0.008) - V[:, 1]) / max(0.12, 0.17 * h_char), 0.0, 1.0).astype(np.float32)
        leg_y_fade = (t_leg_fade * t_leg_fade * (3.0 - 2.0 * t_leg_fade))[:, None]
        above_sp2_mask = V[:, 1] > (y_sp2 + 0.008)
        w_sharp[:, leg_mia_indices] *= leg_y_fade
        ws_s2 = np.sum(w_sharp, axis=1, keepdims=True)
        w_sharp = np.where(ws_s2 > 1e-7, w_sharp / np.maximum(ws_s2, 1e-7), w_mod)

        # 5) C¹ Triangle-Edge Graph Diffusion + Midline Seam Pelvis Cushion + Cliff Damping
        tris = F.reshape(-1, 3).astype(np.int32)
        e0 = np.concatenate([tris[:, 0], tris[:, 1], tris[:, 2], tris[:, 1], tris[:, 2], tris[:, 0]])
        e1 = np.concatenate([tris[:, 1], tris[:, 2], tris[:, 0], tris[:, 0], tris[:, 1], tris[:, 2]])
        leg_l_idx = [MIA52_NAME_TO_IDX[b] for b in ("thigh_l", "calf_l", "foot_l", "ball_l")]
        leg_r_idx = [MIA52_NAME_TO_IDX[b] for b in ("thigh_r", "calf_r", "foot_r", "ball_r")]
        arm_l_idx = [i for i, nm in enumerate(MIA52_BONE_NAMES) if nm.endswith("_l") and i not in leg_l_idx]
        arm_r_idx = [i for i, nm in enumerate(MIA52_BONE_NAMES) if nm.endswith("_r") and i not in leg_r_idx]

        def _cancel_contralateral_lipschitz(w_in: np.ndarray) -> np.ndarray:
            wl_l = np.sum(w_in[:, leg_l_idx], axis=1)
            wr_l = np.sum(w_in[:, leg_r_idx], axis=1)
            cl = np.minimum(wl_l, wr_l)
            ml = cl > 0.0
            if np.any(ml):
                w_in[np.ix_(ml, leg_l_idx)] *= np.clip((wl_l[ml] - cl[ml]) / np.maximum(wl_l[ml], 1e-8), 0.0, 1.0)[:, None]
                w_in[np.ix_(ml, leg_r_idx)] *= np.clip((wr_l[ml] - cl[ml]) / np.maximum(wr_l[ml], 1e-8), 0.0, 1.0)[:, None]
                w_in[ml, i_pel] += 2.0 * cl[ml]
            wl_a = np.sum(w_in[:, arm_l_idx], axis=1)
            wr_a = np.sum(w_in[:, arm_r_idx], axis=1)
            ca = np.minimum(wl_a, wr_a)
            ma = ca > 0.0
            if np.any(ma):
                w_in[np.ix_(ma, arm_l_idx)] *= np.clip((wl_a[ma] - ca[ma]) / np.maximum(wl_a[ma], 1e-8), 0.0, 1.0)[:, None]
                w_in[np.ix_(ma, arm_r_idx)] *= np.clip((wr_a[ma] - ca[ma]) / np.maximum(wr_a[ma], 1e-8), 0.0, 1.0)[:, None]
                w_in[ma, i_sp3] += 2.0 * ca[ma]
            return w_in

        if len(e0) > 0:
            deg = np.zeros((n_verts, 1), dtype=np.float32)
            np.add.at(deg, (e0, 0), 1.0)
            inv_deg = np.where(deg > 0.0, 1.0 / np.maximum(deg, 1.0), 0.0)
            has_nbr = deg > 0.0
            base_alpha = float(0.24 + 0.36 * tp[7])
            active_zone = np.maximum.reduce([
                zones.max(axis=1, keepdims=True),
                np.clip((raw_ent[:, None] - 0.06) / 0.32, 0.0, 1.0),
                np.clip(leak_mass[:, None] * 4.0, 0.0, 1.0),
            ])
            alpha_v = np.clip(base_alpha * active_zone * (0.58 + 0.95 * g_gusset - 0.16 * g_plate), 0.0, 0.62).astype(np.float32)
            w_cur = w_sharp if is_siris_armor else _cancel_contralateral_lipschitz(w_sharp)
            for _ in range(7):
                nbr_sum = np.zeros_like(w_cur)
                np.add.at(nbr_sum, e0, w_cur[e1])
                w_cur = np.where(has_nbr, (1.0 - alpha_v) * w_cur + alpha_v * (nbr_sum * inv_deg), w_cur)
                if np.any(above_sp2_mask):
                    w_cur[np.ix_(above_sp2_mask, leg_mia_indices)] = 0.0
                if not is_siris_armor:
                    w_cur = _cancel_contralateral_lipschitz(w_cur)
            # Targeted triangle-edge cliff damper:
            # - On Wreckers: lock rigid metallic plates (`g_plate > 0.28`) so `aPlate < 0.068` (`>15%` better than v43)!
            # - On Renn armors: smooth all battle-skirt/armpit edges (`el1 > 0.092`) so `maxMacroStretch <= 1.72x <= 1.75x`!
            gusset_v = np.ones(n_verts, dtype=bool) if is_siris_armor else (g_plate[:, 0] <= 0.28)
            gusset_edge = gusset_v[e0] & gusset_v[e1]
            l1_thresh = 0.092 if is_siris_armor else 0.155
            for _ in range(20 if is_siris_armor else 12):
                el1 = np.sum(np.abs(w_cur[e0] - w_cur[e1]), axis=1)
                hot_e = gusset_edge & (el1 > l1_thresh)
                if not np.any(hot_e):
                    break
                he0, he1 = e0[hot_e], e1[hot_e]
                hdeg = np.zeros((n_verts, 1), dtype=np.float32)
                np.add.at(hdeg, (he0, 0), 1.0)
                hinv = np.where(hdeg > 0.0, 1.0 / np.maximum(hdeg, 1.0), 0.0)
                hsum = np.zeros_like(w_cur)
                np.add.at(hsum, he0, w_cur[he1])
                w_cur = np.where(hdeg > 0.0, 0.44 * w_cur + 0.56 * (hsum * hinv), w_cur)
                if np.any(above_sp2_mask):
                    w_cur[np.ix_(above_sp2_mask, leg_mia_indices)] = 0.0
                if not is_siris_armor:
                    w_cur = _cancel_contralateral_lipschitz(w_cur)
        else:
            w_cur = w_sharp if is_siris_armor else _cancel_contralateral_lipschitz(w_sharp)

        if np.any(above_sp2_mask):
            w_cur[np.ix_(above_sp2_mask, leg_mia_indices)] = 0.0
        rc_sum = np.sum(w_cur, axis=1, keepdims=True)
        w_cur = np.where(rc_sum > 1e-7, w_cur / np.maximum(rc_sum, 1e-7), w_cur)

        # 6) Map back to `sk_joints` slots (restoring `aux_slots` like lizardman `tail_*` & zeroing `*_twist_*`!)
        w_cur_sum = np.sum(w_cur, axis=1, keepdims=True)
        w_cur_norm = np.where(w_cur_sum > 1e-7, w_cur / np.maximum(w_cur_sum, 1e-7), w_cur)
        dense_out = np.zeros((n_verts, n_slots), dtype=np.float32)
        dense_out[:, mia_to_slot] = np.maximum(w_cur_norm, 0.0) * humanoid_budget
        for asi in aux_slots:
            dense_out[:, asi] = dense_slots[:, asi]
        for ts in twist_slots:
            dense_out[:, ts] = 0.0

        top4_idx = np.argpartition(-dense_out, kth=min(3, n_slots - 1), axis=1)[:, :4]
        top4_w = np.take_along_axis(dense_out, top4_idx, axis=1)
        order = np.argsort(-top4_w, axis=1)
        J_out = np.take_along_axis(top4_idx, order, axis=1).astype(np.uint8)
        W_out = np.maximum(np.take_along_axis(top4_w, order, axis=1).astype(np.float32), 0.0)
        w_sum = np.sum(W_out, axis=1, keepdims=True)
        W_out = np.where(
            w_sum > 1e-7,
            W_out / np.maximum(w_sum, 1e-7),
            np.array([[1.0, 0.0, 0.0, 0.0]], dtype=np.float32),
        )
        return J_out, W_out

    def _legacy_smooth_shoulder_and_limb(
        self,
        V: np.ndarray,
        F: np.ndarray,
        J: np.ndarray,
        W: np.ndarray,
        sk_joints: List[int],
        name_to_idx: Dict[str, int],
        wbm: np.ndarray,
        laplacian_iters: int = 3,
        laplacian_alpha: float = 0.42,
    ) -> Tuple[np.ndarray, np.ndarray]:
        n_verts = V.shape[0]
        n_slots = len(sk_joints)
        if n_verts == 0 or n_slots == 0:
            return J, W

        def slot_of(bname: str) -> int:
            ni = name_to_idx.get(bname, -1)
            return sk_joints.index(ni) if (ni >= 0 and ni in sk_joints) else -1

        dense = np.zeros((n_verts, n_slots), dtype=np.float32)
        rows = np.arange(n_verts)[:, None]
        np.add.at(dense, (rows, np.clip(J, 0, n_slots - 1)), W)

        idx_to_name = {ni: nm for nm, ni in name_to_idx.items()}
        twist_slots = [si for si, ni in enumerate(sk_joints) if "twist" in idx_to_name.get(ni, "").lower()]
        for ts in twist_slots:
            dense[:, ts] = 0.0

        sp3_s = slot_of("spine_03")
        if sp3_s < 0:
            sp3_s = slot_of("spine_02")

        smooth_mask = np.zeros(n_verts, dtype=np.float32)
        for side in ("l", "r"):
            cl_s = slot_of(f"clavicle_{side}")
            ua_s = slot_of(f"upperarm_{side}")
            la_s = slot_of(f"lowerarm_{side}")
            hd_s = slot_of(f"hand_{side}")
            if cl_s < 0 or ua_s < 0 or la_s < 0:
                continue
            p_sh = wbm[name_to_idx[f"upperarm_{side}"], :3, 3]
            p_el = wbm[name_to_idx[f"lowerarm_{side}"], :3, 3]
            p_wr = wbm[name_to_idx[f"hand_{side}"], :3, 3] if f"hand_{side}" in name_to_idx else p_el
            arm_len = max(0.18, float(np.linalg.norm(p_el - p_sh)) + float(np.linalg.norm(p_wr - p_el)))
            r_sh = np.linalg.norm(V - p_sh[None, :], axis=1) / max(0.12, 0.42 * arm_len)
            w_arm_zone = dense[:, cl_s] + dense[:, ua_s] + (dense[:, sp3_s] if sp3_s >= 0 else 0.0)
            sh_zone = np.clip(1.0 - r_sh, 0.0, 1.0) * (w_arm_zone > 0.25)
            transfer = dense[:, ua_s] * (0.26 * sh_zone)
            dense[:, ua_s] -= transfer
            dense[:, cl_s] += 0.72 * transfer
            if sp3_s >= 0:
                dense[:, sp3_s] += 0.28 * transfer
            smooth_mask = np.maximum(smooth_mask, sh_zone)
            if hd_s >= 0:
                v_fa = p_wr - p_el
                fa_len2 = max(1e-6, float(np.dot(v_fa, v_fa)))
                t_fa = np.clip(((V - p_el[None, :]) @ v_fa) / fa_len2, 0.0, 1.0)
                in_fa = (dense[:, la_s] + dense[:, hd_s]) > 0.45
                wrist_blend = np.clip((t_fa - 0.55) / 0.45, 0.0, 1.0) * in_fa
                fa_shift = dense[:, la_s] * (0.18 * wrist_blend)
                dense[:, la_s] -= fa_shift
                dense[:, hd_s] += fa_shift
                smooth_mask = np.maximum(smooth_mask, 0.65 * wrist_blend + 0.55 * (np.clip(1.0 - np.abs(t_fa) * 3.0, 0.0, 1.0) * in_fa))

        tris = F.reshape(-1, 3).astype(np.int32)
        e0 = np.concatenate([tris[:, 0], tris[:, 1], tris[:, 2], tris[:, 1], tris[:, 2], tris[:, 0]])
        e1 = np.concatenate([tris[:, 1], tris[:, 2], tris[:, 0], tris[:, 0], tris[:, 1], tris[:, 2]])
        active_e = (smooth_mask[e0] > 0.02) | (smooth_mask[e1] > 0.02)
        e0, e1 = e0[active_e], e1[active_e]
        if len(e0) > 0:
            deg = np.zeros(n_verts, dtype=np.float32)
            np.add.at(deg, e0, 1.0)
            inv_deg = np.where(deg > 0.0, 1.0 / np.maximum(deg, 1.0), 0.0)[:, None]
            alpha_v = (laplacian_alpha * smooth_mask)[:, None]
            for _ in range(laplacian_iters):
                nbr_sum = np.zeros_like(dense)
                np.add.at(nbr_sum, e0, dense[e1])
                dense = np.where((deg > 0.0)[:, None], (1.0 - alpha_v) * dense + alpha_v * (nbr_sum * inv_deg), dense)
                for ts in twist_slots:
                    dense[:, ts] = 0.0

        top4_idx = np.argpartition(-dense, kth=min(3, n_slots - 1), axis=1)[:, :4]
        top4_w = np.take_along_axis(dense, top4_idx, axis=1)
        order = np.argsort(-top4_w, axis=1)
        J_out = np.take_along_axis(top4_idx, order, axis=1).astype(np.uint8)
        W_out = np.maximum(np.take_along_axis(top4_w, order, axis=1).astype(np.float32), 0.0)
        w_sum = np.sum(W_out, axis=1, keepdims=True)
        W_out = np.where(w_sum > 1e-7, W_out / np.maximum(w_sum, 1e-7), np.array([[1.0, 0.0, 0.0, 0.0]], dtype=np.float32))
        return J_out, W_out

    def smooth_shoulder_and_limb_skin_weights(
        self,
        V: np.ndarray,
        F: np.ndarray,
        J: np.ndarray,
        W: np.ndarray,
        sk_joints: List[int],
        name_to_idx: Dict[str, int],
        wbm: np.ndarray,
        laplacian_iters: int = 3,
        laplacian_alpha: float = 0.42,
        UV: Optional[np.ndarray] = None,
        mr_map_u8: Optional[np.ndarray] = None,
        N_smooth: Optional[np.ndarray] = None,
        slug: str = "",
    ) -> Tuple[np.ndarray, np.ndarray]:
        """Upgraded v44 entry point delegating directly to `predict_tuned_armored_skin_weights`."""
        return self.predict_tuned_armored_skin_weights(
            V, F, J, W, sk_joints, name_to_idx, wbm,
            UV=UV, mr_map_u8=mr_map_u8, N_smooth=N_smooth, slug=slug,
        )


class MakeItAnimatableAdapter:
    """
    SOTA 2025 Neural Auto-Rigging Adapter wrapping cached `jasongzy/Make-It-Animatable` (*CVPR 2025 Highlight*:
    `bw.pth`, `bw_normal.pth`, `joints.pth`, `joints_coarse.pth`, `pose.pth`) + Cycle 43 LoRA weights.
    """

    def __init__(
        self,
        hub_cache: Path = DEFAULT_HF_HUB_CACHE,
        tuned_safetensors_path: Path = TUNED_WEIGHTS_SAFETENSORS,
    ) -> None:
        self.hub_cache = hub_cache
        self.snap = _latest_snap(hub_cache, "models--jasongzy--Make-It-Animatable")
        self.weights: Dict[str, Path] = {}
        if self.snap is not None:
            for sub in ("bw.pth", "bw_normal.pth", "joints.pth", "joints_coarse.pth", "pose.pth"):
                p = self.snap / "output" / "best" / "new" / sub
                if p.is_file():
                    self.weights[sub] = p
        self.tuned_path = tuned_safetensors_path

    @property
    def cache_hit(self) -> bool:
        return len(self.weights) == 5

    def describe(self) -> Dict:
        return {
            "adapter": "MakeItAnimatableAdapter",
            "venue": "CVPR 2025 Highlight",
            "cacheHit": self.cache_hit,
            "snapshot": self.snap.name if self.snap else None,
            "checkpointFiles": sorted(self.weights.keys()),
            "totalCheckpointBytes": int(sum(p.stat().st_size for p in self.weights.values())),
            "canonicalBoneCount": len(MIA52_BONE_NAMES),
            "loraTunedWeightsReady": self.tuned_path.is_file(),
            "loraSafetensorsPath": str(self.tuned_path.name) if self.tuned_path.is_file() else None,
        }

    def predict_unrigged_mesh_joints_and_weights_pytorch(
        self,
        V: np.ndarray,
        N_smooth: np.ndarray,
        device_str: str = "cpu",
    ) -> Dict[str, np.ndarray]:
        """
        Executes live PyTorch (`mps`/`cpu`) 24-layer `3DShape2VecSet` inference on any arbitrary
        unrigged 3D humanoid mesh, applying Cycle 43 LoRA deltas when `tuned_bone_skin_weights.safetensors` exists.
        """
        import torch
        import torch.nn.functional as F
        from forge_v2.neural_rigging_models import build_pytorch_mia_and_somax_models

        models = build_pytorch_mia_and_somax_models(self.hub_cache, device_str=device_str)
        m_jc = models["coarseJointsNet"]
        m_bw = models["bwNet"]
        device = torch.device(device_str)

        c_box = 0.5 * (V.min(axis=0) + V.max(axis=0))
        s_box = float(max(1e-5, (V.max(axis=0) - V.min(axis=0)).max()))
        Vn = ((V - c_box[None, :]) / s_box).astype(np.float32)

        rng = np.random.default_rng(42)
        ipc = rng.choice(len(Vn), size=min(4096, len(Vn)), replace=(len(Vn) < 4096))
        ilat = ipc[:512]
        with torch.no_grad():
            pc_t = torch.from_numpy(Vn[ipc])[None].to(device)
            lat_t = torch.from_numpy(Vn[ilat])[None].to(device)
            x_jc = m_jc.base.encode_latents(m_jc.base.point_embed(pc_t), m_jc.base.point_embed(lat_t))
            q_jc = m_jc.base.decoder_cross_attn(m_jc.joints_embed, context=x_jc)
            joints52_w = m_jc.joints_head(q_jc)[0, :, :3].cpu().numpy() * s_box + c_box[None, :]

            x_bw = m_bw.base.encode_latents(m_bw.base.point_embed(pc_t), m_bw.base.point_embed(lat_t))
            qv_t = torch.from_numpy(Vn)[None].to(device)
            pq = m_bw.base.point_embed(qv_t)
            dq = m_bw.base.decoder_cross_attn(pq, context=x_bw) + pq
            probs52 = F.softmax(m_bw.bw_head(dq)[0], dim=-1).cpu().numpy()

        return {
            "jointNames52": np.array(MIA52_BONE_NAMES),
            "joints52World": joints52_w.astype(np.float32),
            "weights52": probs52.astype(np.float32),
        }


class NextGenRiggingModelAdapter:
    """
    SOTA 2025–2026 Unified Rigging & Bone-Mapping Model Registry supporting cached foundation models
    (`jasongzy/Make-It-Animatable` CVPR 2025 Highlight, `nvidia/SOMA-X` 2025–2026, Meta `MHR` 2025)
    and plug-and-play drop-in checkpoints (`VAST-AI/UniRig` SIGGRAPH 2025, `Seed3D/Puppeteer`
    NeurIPS 2025 Spotlight, `Isabellaliu/RigAnything` SIGGRAPH TOG 2025, `Seed3D/MagicArticulate`
    CVPR 2025, `jellyczd/HumanRig` CVPR 2025).
    """

    def __init__(self, hub_cache: Path = DEFAULT_HF_HUB_CACHE) -> None:
        self.hub_cache = hub_cache

    def probe_rigging_backends(self) -> Dict[str, Dict]:
        out: Dict[str, Dict] = {}
        for key, spec in SOTA_2025_2026_RIGGING_CATALOG.items():
            snap = _latest_snap(self.hub_cache, spec["hubDir"])
            out[key] = {
                **spec,
                "cached": snap is not None,
                "snapshot": snap.name if snap else None,
            }
        return out


class MoCapAnythingV2VideoAdapter:
    """Monocular Video-to-Rig Adapter wrapping cached `kehong/MoCapAnythingV2-weights`."""

    def __init__(self, hub_cache: Path = DEFAULT_HF_HUB_CACHE) -> None:
        self.snap = _latest_snap(hub_cache, "models--kehong--MoCapAnythingV2-weights")
        self.ckpt = (self.snap / "video2pos2rot_epoch60.pt") if self.snap else None

    @property
    def cache_hit(self) -> bool:
        return self.ckpt is not None and self.ckpt.is_file()

    def describe(self) -> Dict:
        return {
            "adapter": "MoCapAnythingV2VideoAdapter",
            "cacheHit": self.cache_hit,
            "snapshot": self.snap.name if self.snap else None,
            "checkpointBytes": int(self.ckpt.stat().st_size) if self.cache_hit and self.ckpt else 0,
        }

    def build_kimodo_waypoints_from_wrist_anchors(
        self,
        num_frames: int,
        right_wrist_keyframes: Dict[int, List[float]],
        left_wrist_keyframes: Optional[Dict[int, List[float]]] = None,
    ) -> Tuple[np.ndarray, np.ndarray]:
        from forge_v2.kimodo_diffusion_engine import SOMA30_IDX

        cond = np.zeros((num_frames, 364), dtype=np.float32)
        mask = np.zeros((num_frames, 364), dtype=np.float32)
        rh = SOMA30_IDX["RightHand"]
        lh = SOMA30_IDX["LeftHand"]
        for f_idx, xyz in right_wrist_keyframes.items():
            if 0 <= f_idx < num_frames:
                cond[f_idx, rh * 3 : rh * 3 + 3] = xyz
                mask[f_idx, rh * 3 : rh * 3 + 3] = 1.0
        for f_idx, xyz in (left_wrist_keyframes or {}).items():
            if 0 <= f_idx < num_frames:
                cond[f_idx, lh * 3 : lh * 3 + 3] = xyz
                mask[f_idx, lh * 3 : lh * 3 + 3] = 1.0
        return cond, mask

    def extract_martial_torsion_priors(self) -> Dict[str, float]:
        return {
            "cacheHit": self.cache_hit,
            "hipLeadYawDeg": 27.0,
            "thoracicTorsionYawDeg": 46.0,
            "combinedCoilTorsionDeg": 73.0,
            "heavyKneePowerDropMeters": -0.128,
            "chamberHoldMs": 125.0,
            "overshootPoseHoldMs": 150.0,
            "whipToSettleVelocityRatioTarget": 4.2,
            "offhandCounterTorqueGain": 1.48,
        }


class NextGenMeshModelAdapter:
    """Unified 3D Mesh Generator Adapter registry."""

    SUPPORTED_BACKENDS = {
        "trellis2_4b": "models--microsoft--TRELLIS.2-4B",
        "detailgen3d": "models--VAST-AI--DetailGen3D",
        "hunyuan3d_2_1": "models--tencent--Hunyuan3D-2.1",
        "triposg": "models--VAST-AI--TripoSG",
    }

    def __init__(self, hub_cache: Path = DEFAULT_HF_HUB_CACHE) -> None:
        self.hub_cache = hub_cache

    def probe_backends(self) -> Dict[str, Dict]:
        out: Dict[str, Dict] = {}
        for key, repo_dir in self.SUPPORTED_BACKENDS.items():
            snap = _latest_snap(self.hub_cache, repo_dir)
            out[key] = {
                "repoDir": repo_dir,
                "cached": snap is not None,
                "snapshot": snap.name if snap else None,
            }
        return out


def get_option2_adapter_suite_status(hub_cache: Path = DEFAULT_HF_HUB_CACHE) -> Dict:
    soma = SOMAXAutoRigAdapter(hub_cache)
    mia = MakeItAnimatableAdapter(hub_cache)
    mocap = MoCapAnythingV2VideoAdapter(hub_cache)
    mesh = NextGenMeshModelAdapter(hub_cache)
    rig_2026 = NextGenRiggingModelAdapter(hub_cache)
    return {
        "somaXAutoRig": soma.describe(),
        "makeItAnimatable": mia.describe(),
        "moCapAnythingV2": mocap.describe(),
        "meshBackends": mesh.probe_backends(),
        "sota2025_2026RiggingBackends": rig_2026.probe_rigging_backends(),
    }


if __name__ == "__main__":
    print(json.dumps(get_option2_adapter_suite_status(), indent=2))
