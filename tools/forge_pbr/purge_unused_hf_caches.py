#!/usr/bin/env python3
"""
Surgical HuggingFace Hub Cache Cleanup for Infinity Blade v47.
Purges ONLY explicitly deprecated/unused LLMs and superseded v1 models + their
unshared xet/hub blobs while strictly protecting all active 3D, image, motion,
audio, and QA critic models.
"""

from __future__ import annotations

import json
import os
import shutil
from pathlib import Path

HUB_DIR = Path.home() / ".cache" / "huggingface" / "hub"

SAFE_TO_DELETE_REPOS = [
    "models--McGill-NLP--LLM2Vec-Meta-Llama-3-8B-Instruct-mntp",
    "models--McGill-NLP--LLM2Vec-Meta-Llama-3-8B-Instruct-mntp-supervised",
    "models--meta-llama--Meta-Llama-3-8B-Instruct",
    "models--LiquidAI--LFM2.5-24B-A2B-MLX-4bit",
    "models--google--gemma-3-12b-it-qat-q4_0-unquantized",
    "models--Qwen--Qwen3-8B",
    "models--Qwen--Qwen2.5-Coder-0.5B",
    "models--Qwen--Qwen3-0.6B",
    "models--unsloth--Llama-3.2-1B",
    "models--cvssp--audioldm-s-full-v2",
    "models--cvssp--audioldm2-large",
    "models--facebook--musicgen-stereo-small",
    "models--facebook--musicgen-stereo-medium",
    "models--microsoft--TRELLIS-image-large",
    "models--TencentARC--Pixal3D",
    "models--OpenMOSS-Team--MOSS-Image-SFT",
    "models--mlx-community--Ming-3.0-tts-0.5B-8bit",
    "models--mlx-community--VoxCPM2-8bit",
]

MUST_KEEP_PREFIXES = (
    "models--microsoft--TRELLIS.2-4B",
    "models--VAST-AI--DetailGen3D",
    "models--black-forest-labs--FLUX.2-klein-4B",
    "models--black-forest-labs--FLUX.2-klein-base-4B",
    "models--ZhengPeng7--BiRefNet",
    "models--fal--Qwen-Image-Edit-2511-Multiple-Angles-LoRA",
    "models--lightx2v--Qwen-Image-Edit-2511-Lightning",
    "models--tencent--HY-Motion-1.0",
    "models--nvidia--Kimodo-SOMA-SEED-v1.1",
    "models--nvidia--SOMA-X",
    "models--jasongzy--Make-It-Animatable",
    "models--declare-lab--TangoFlux",
    "models--google--flan-t5-large",
    "models--google-t5--t5-base",
    "models--facebook--dinov3-vitl16-pretrain-lvd1689m",
    "models--facebook--dinov2-large",
    "models--openai--clip-vit-large-patch14",
    "models--openai--whisper-tiny.en",
    "models--mlx-community--parakeet-tdt-0.6b-v3",
    "models--mlx-community--Qwen3-TTS",
    "models--mlx-community--S3TokenizerV2",
    "models--mlx-community--csm-1b",
    "models--mlx-community--snac_24khz",
    "models--mlx-community--chatterbox-8bit",
    "models--drewThomasson--",
    "datasets--tino1008--Gandalfvoz",
)


def disk_free_gib(path: Path) -> float:
    st = os.statvfs(path)
    return (st.f_bavail * st.f_frsize) / (1024**3)


def main() -> None:
    for name in SAFE_TO_DELETE_REPOS:
        for keep_prefix in MUST_KEEP_PREFIXES:
            if name.startswith(keep_prefix):
                raise RuntimeError(f"Safety abort: {name} matches protected {keep_prefix}")

    before_free_gib = disk_free_gib(Path.cwd())
    safe_set = set(SAFE_TO_DELETE_REPOS)

    all_repos = [
        p
        for p in sorted(HUB_DIR.iterdir())
        if p.is_dir() and (p.name.startswith("models--") or p.name.startswith("datasets--"))
    ]
    kept_repos = [p for p in all_repos if p.name not in safe_set]
    del_repos = [p for p in all_repos if p.name in safe_set]

    protected_blobs: set[Path] = set()
    for repo in kept_repos:
        for f in repo.rglob("*"):
            if f.is_symlink():
                try:
                    protected_blobs.add(f.resolve())
                except Exception:
                    pass

    shared_blobs_to_delete: set[Path] = set()
    deleted_repo_records = []

    for repo in del_repos:
        repo_bytes = 0
        for f in repo.rglob("*"):
            if f.is_symlink():
                try:
                    rp = f.resolve()
                    if (
                        rp.exists()
                        and rp not in protected_blobs
                        and str(rp).startswith(str(HUB_DIR / "blobs") + "/")
                    ):
                        shared_blobs_to_delete.add(rp)
                except Exception:
                    pass
            elif f.is_file():
                repo_bytes += f.stat().st_size
        deleted_repo_records.append({"repo": repo.name, "own_bytes": repo_bytes})

    shared_blob_bytes = 0
    for blob in sorted(shared_blobs_to_delete):
        if blob.exists() and blob not in protected_blobs:
            shared_blob_bytes += blob.stat().st_size
            blob.unlink()

    for repo in del_repos:
        if repo.exists():
            shutil.rmtree(repo)

    # Prune empty two-char shard directories inside HUB_DIR/blobs if any became empty
    blobs_root = HUB_DIR / "blobs"
    if blobs_root.is_dir():
        for sub in sorted(blobs_root.iterdir()):
            if sub.is_dir():
                try:
                    next(sub.iterdir())
                except StopIteration:
                    sub.rmdir()

    after_free_gib = disk_free_gib(Path.cwd())
    own_bytes_total = sum(r["own_bytes"] for r in deleted_repo_records)
    reclaimed_bytes_gib = (own_bytes_total + shared_blob_bytes) / (1024**3)

    summary = {
        "deleted_repo_count": len(deleted_repo_records),
        "deleted_repos": [r["repo"] for r in deleted_repo_records],
        "deleted_shared_blob_count": len(shared_blobs_to_delete),
        "reclaimed_file_gib": round(reclaimed_bytes_gib, 2),
        "disk_free_before_gib": round(before_free_gib, 2),
        "disk_free_after_gib": round(after_free_gib, 2),
        "disk_free_delta_gib": round(after_free_gib - before_free_gib, 2),
        "kept_repo_count": len(kept_repos),
    }
    report_path = Path(__file__).resolve().parent / "hf_cache_cleanup_report_v47.json"
    report_path.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
