#!/usr/bin/env python3
"""
Builds deterministic `public/assets/asset_manifest.json` indexing every game asset file
in `public/assets/` (`arenas`, `characters`, `equipment`, `props`, `textures`, `audio`, `ui`, `data`)
so `DeviceAssetStore` (`public/js/engine/device_asset_store.js`) can download and verify 100% of
the ~383 MiB game pack onto persistent on-device storage (`IndexedDB`) once, eliminating runtime
Wi-Fi streaming completely.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PUBLIC_DIR = ROOT / "public"
ASSETS_DIR = PUBLIC_DIR / "assets"
MANIFEST_PATH = ASSETS_DIR / "asset_manifest.json"

MIME_BY_EXT = {
    ".glb": "model/gltf-binary",
    ".webp": "image/webp",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".m4a": "audio/mp4",
    ".mp4": "video/mp4",
    ".json": "application/json",
}


def classify_priority(rel_path: str) -> int:
    # 0 = Core Boot & Prologue/Act 1 + UI Icons + Shared Animations (download first!)
    # 1 = Full Stack Arenas, Wreckers, Cutscene Videos & Audio
    # 2 = Extended Store Equipment & Rings
    if rel_path.startswith("assets/ui/") or rel_path.startswith("assets/textures/"):
        return 0
    if "forge_shared_clips.glb" in rel_path:
        return 0
    if any(
        k in rel_path
        for k in (
            "node_00_",
            "node_01_",
            "SCENE_01_",
            "SCENE_02_",
            "siris_arm_01",
            "siris_arm_06",
            "hlm_01",
            "hlm_23",
            "wpn_01",
            "wpn_43",
            "shd_01",
            "shd_25",
            "titan_01",
            "titan_07",
        )
    ):
        return 0
    if (
        rel_path.startswith("assets/models/arenas/")
        or rel_path.startswith("assets/audio/")
        or rel_path.startswith("assets/video/")
    ):
        return 1
    if rel_path.startswith("assets/models/characters/") or rel_path.startswith("assets/models/props/"):
        return 1
    return 2


def main() -> int:
    entries = []
    total_bytes = 0
    overall_hasher = hashlib.sha256()

    for abs_file in sorted(ASSETS_DIR.rglob("*")):
        if not abs_file.is_file():
            continue
        if abs_file.name.startswith(".") or abs_file == MANIFEST_PATH:
            continue
        rel = abs_file.relative_to(PUBLIC_DIR).as_posix()
        data = abs_file.read_bytes()
        size = len(data)
        file_hash = hashlib.sha256(data).hexdigest()[:16]
        overall_hasher.update(f"{rel}:{size}:{file_hash}\n".encode("utf-8"))
        total_bytes += size
        entries.append(
            {
                "path": rel,
                "bytes": size,
                "hash": file_hash,
                "mime": MIME_BY_EXT.get(abs_file.suffix.lower(), "application/octet-stream"),
                "priority": classify_priority(rel),
            }
        )

    # Sort by priority (0 -> 1 -> 2), then path so core gameplay assets arrive first during install
    entries.sort(key=lambda e: (e["priority"], e["path"]))

    manifest = {
        "packVersion": f"ebb-ondevice-{overall_hasher.hexdigest()[:12]}",
        "totalFiles": len(entries),
        "totalBytes": total_bytes,
        "totalMiB": round(total_bytes / (1024 * 1024), 2),
        "files": entries,
    }
    MANIFEST_PATH.write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf-8")
    print(
        f"[build_asset_manifest] Wrote {MANIFEST_PATH.relative_to(ROOT)}: "
        f"{manifest['totalFiles']} files, {manifest['totalMiB']} MiB ({manifest['packVersion']})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
