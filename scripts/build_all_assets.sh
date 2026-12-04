#!/usr/bin/env bash
set -euo pipefail

WORKSPACE_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$WORKSPACE_ROOT"

echo "========================================================================"
echo "  DEAD RECKONING — OFFLINE CRASH-FREE ASSET & AUDIO PIPELINE BUILD"
echo "========================================================================"

./scripts/bootstrap_env.sh
PY=".venv/bin/python"

run_if_exists() {
  local script_path="$1"
  if [ -f "$script_path" ]; then
    echo "[build_all_assets] Running ${script_path}..."
    "$PY" "$script_path"
  else
    echo "[build_all_assets] Skipping ${script_path} (not present)"
  fi
}

# 1. PBR Environment Scans + Procedural Hero Textures
run_if_exists "tools/texture_builders/build_textures.py"

# 2. 3D Parametric Equipment, Rigged Armors/Titans & Citadel Stage Arenas (.glb + .webp icons)
run_if_exists "tools/mesh_builders/build_weapons.py"
run_if_exists "tools/mesh_builders/build_shields_helms_rings.py"
run_if_exists "tools/mesh_builders/build_characters.py"
run_if_exists "tools/mesh_builders/build_arenas.py"

# 3. Modal Combat SFX, 11 Josh Aker OST Stems & Klatt Pangean Voiceover (.m4a)
if [ -d "tools/audio_builders" ]; then
  if [ -f "tools/audio_builders/build_all_audio.py" ]; then
    run_if_exists "tools/audio_builders/build_all_audio.py"
  else
    for audio_script in tools/audio_builders/build_*.py; do
      [ -e "$audio_script" ] && run_if_exists "$audio_script"
    done
  fi
fi

WEBP_TEX_COUNT="$(find public/assets/textures -name '*.webp' 2>/dev/null | wc -l | tr -d ' ')"
ICON_COUNT="$(find public/assets/ui/icons -name '*.webp' 2>/dev/null | wc -l | tr -d ' ')"
GLB_COUNT="$(find public/assets/models -name '*.glb' 2>/dev/null | wc -l | tr -d ' ')"
M4A_COUNT="$(find public/assets/audio -name '*.m4a' 2>/dev/null | wc -l | tr -d ' ')"

echo "------------------------------------------------------------------------"
echo "[build_all_assets] COMPLETE:"
echo "  - PBR Texture Maps (.webp): ${WEBP_TEX_COUNT}"
echo "  - Studio Shop Icons (.webp): ${ICON_COUNT}"
echo "  - Binary 3D Models (.glb):   ${GLB_COUNT}"
echo "  - Mastered Audio (.m4a):     ${M4A_COUNT}"
echo "========================================================================"
