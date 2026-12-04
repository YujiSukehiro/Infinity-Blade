#!/usr/bin/env python3
"""
Builds deterministic `public/assets/asset_manifest.json` indexing every game asset file
in `public/assets/` (`arenas`, `characters`, `equipment`, `props`, `textures`, `audio`, `ui`, `data`)
so `DeviceAssetStore` (`public/js/engine/device_asset_store.js`) can download and verify the game pack
onto persistent on-device storage (`IndexedDB`) once.

Cutscene films (`assets/video/`) and cast bodies (`assets/models/characters/cast/`) are on-demand media: they are listed under `onDemand` (path, bytes, hash, mime)
and NOT in `files`, so neither the device installer nor the service worker downloads them up front. The cutscene
player streams a film when its scene plays (HTTP Range through the service worker, which keeps a copy once it has
been watched) and asks for it as `<path>?v=<hash>` so an updated film is never served from a stale cache. A cast body
is fetched by the loader the first time a fight needs it and stored on the device (DeviceAssetStore.fetchArrayBuffer).
`totalFiles` / `totalBytes` / `totalMiB` describe the precached pack only; `onDemandFiles` / `onDemandBytes` /
`onDemandMiB` the streamed media.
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
            "hero_arm_01",
            "hero_arm_06",
            "hlm_01",
            "hlm_23",
            "wpn_01",
            "wpn_43",
            "shd_01",
            "shd_25",
            "foe_01",
            "foe_07",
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


# cutscene films, and the cast bodies (real cast meshes are 8-10 MiB with their 2048 maps): fetched the first time a
# scene / fight needs them and kept on the device from then on; offline before that, a film is skipped and a fighter
# falls back to its precached old model (enemies_db modelPath), the hero to her armour body
ON_DEMAND_PREFIXES = ("assets/video/", "assets/models/characters/cast/")


def is_on_demand(rel_path: str) -> bool:
    """Streamed when first needed, never precached (cutscene films, cast bodies)."""
    return rel_path.startswith(ON_DEMAND_PREFIXES)


def _sha16(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()[:16]


def build_manifest(public_dir: Path) -> dict:
    """The manifest dict for every file under <public_dir>/assets (except the manifest itself and dotfiles)."""
    assets_dir = public_dir / "assets"
    manifest_path = assets_dir / "asset_manifest.json"
    entries, on_demand = [], []
    total_bytes = on_demand_bytes = 0
    overall_hasher = hashlib.sha256()

    for abs_file in sorted(assets_dir.rglob("*")):
        if not abs_file.is_file():
            continue
        if abs_file.name.startswith(".") or abs_file == manifest_path:
            continue
        rel = abs_file.relative_to(public_dir).as_posix()
        size = abs_file.stat().st_size
        file_hash = _sha16(abs_file)
        mime = MIME_BY_EXT.get(abs_file.suffix.lower(), "application/octet-stream")
        if is_on_demand(rel):
            on_demand_bytes += size
            on_demand.append({"path": rel, "bytes": size, "hash": file_hash, "mime": mime})
            continue
        overall_hasher.update(f"{rel}:{size}:{file_hash}\n".encode("utf-8"))
        total_bytes += size
        entries.append({"path": rel, "bytes": size, "hash": file_hash, "mime": mime, "priority": classify_priority(rel)})

    # Sort by priority (0 -> 1 -> 2), then path so core gameplay assets arrive first during install
    entries.sort(key=lambda e: (e["priority"], e["path"]))

    return {
        "packVersion": f"ebb-ondevice-{overall_hasher.hexdigest()[:12]}",
        "totalFiles": len(entries),
        "totalBytes": total_bytes,
        "totalMiB": round(total_bytes / (1024 * 1024), 2),
        "files": entries,
        "onDemandFiles": len(on_demand),
        "onDemandBytes": on_demand_bytes,
        "onDemandMiB": round(on_demand_bytes / (1024 * 1024), 2),
        "onDemand": on_demand,
    }


def main() -> int:
    manifest = build_manifest(PUBLIC_DIR)
    MANIFEST_PATH.write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf-8")
    print(
        f"[build_asset_manifest] Wrote {MANIFEST_PATH.relative_to(ROOT)}: "
        f"{manifest['totalFiles']} precached files, {manifest['totalMiB']} MiB ({manifest['packVersion']}); "
        f"{manifest['onDemandFiles']} on-demand files, {manifest['onDemandMiB']} MiB"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
