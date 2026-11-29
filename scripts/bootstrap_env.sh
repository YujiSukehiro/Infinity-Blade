#!/usr/bin/env bash
set -euo pipefail

WORKSPACE_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$WORKSPACE_ROOT"

mkdir -p build/previews public/assets/textures

if [ ! -x ".venv/bin/python" ]; then
  echo "[bootstrap_env] Creating offline Python 3.11 .venv..."
  /Users/connor/.local/bin/uv venv .venv --python /opt/homebrew/bin/python3.11
fi

echo "[bootstrap_env] Installing offline packages from ~/.cache/uv..."
/Users/connor/.local/bin/uv pip install \
  --offline \
  --cache-dir "$HOME/.cache/uv" \
  --python .venv/bin/python \
  numpy scipy numba pillow opencv-python-headless scikit-image \
  trimesh pygltflib xatlas soundfile librosa pydub imageio fastapi uvicorn

.venv/bin/python -c "
import numpy, scipy, numba, PIL, cv2, trimesh, pygltflib, xatlas, soundfile
print('[bootstrap_env] OK:', {
  'numpy': numpy.__version__,
  'scipy': scipy.__version__,
  'numba': numba.__version__,
  'pillow': PIL.__version__,
  'trimesh': trimesh.__version__,
  'pygltflib': pygltflib.__version__,
})
"
