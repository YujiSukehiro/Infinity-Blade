// tools/character_contract/install_character.py: PNG -> WebP conversion with quality limits, contract check, and a dry
// run that never writes into public/. Uses a shipped fighter re-packed with PNG textures as the input.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { parseGLB } from '../public/js/engine/gltf_loader.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOL = path.join(ROOT, 'tools/character_contract/install_character.py');
const SHIPPED = path.join(ROOT, 'public/assets/models/characters/foe_02.glb');
const hasPil = spawnSync('python3', ['-c', 'import PIL, numpy'], { encoding: 'utf8' }).status === 0;

function pngVariant(dir) {
  // decode the shipped WebP images and write them back as PNG through the tool's own GLB writer
  const out = path.join(dir, 'gaffman_v5_animated.glb');
  const py = `
import io, sys
sys.path.insert(0, ${JSON.stringify(path.dirname(TOOL))})
from install_character import read_glb, view_bytes, write_glb
from PIL import Image
from pathlib import Path
js, b = read_glb(Path(sys.argv[1]))
views = [view_bytes(js, b, i) for i in range(len(js["bufferViews"]))]
for im in js["images"]:
    buf = io.BytesIO(); Image.open(io.BytesIO(views[im["bufferView"]])).convert("RGB").save(buf, "PNG")
    views[im["bufferView"]] = buf.getvalue(); im["mimeType"] = "image/png"
write_glb(js, views, Path(sys.argv[2]))
`;
  const r = spawnSync('python3', ['-c', py, SHIPPED, out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return out;
}

test('1. dry run converts PNG textures to WebP within the limits, passes the checker, writes crops, installs nothing', { skip: !hasPil && 'needs Pillow + numpy' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'install-char-'));
  try {
    const src = pngVariant(dir);
    const before = fs.statSync(SHIPPED).mtimeMs;
    const r = spawnSync('python3', [TOOL, src, '--dry-run', '--budget-mib', '20', '--out-dir', dir], { encoding: 'utf8', cwd: ROOT });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /^PASS {2}gaffman_v5_animated\.glb -> foe_02 \(Gaffman, foe\)/m, 'target found from the file name');
    assert.match(r.stdout, /dry run: not installed/);
    assert.equal(fs.statSync(SHIPPED).mtimeMs, before, 'public/ untouched');
    const rep = JSON.parse(fs.readFileSync(path.join(dir, 'gaffman_v5_animated', 'report.json'), 'utf8'));
    assert.equal(rep.ok, true);
    for (const im of rep.convert.images.filter((i) => i.webpBytes)) {
      assert.ok(fs.existsSync(im.crop), `crop for image ${im.index}`);
      if (im.role === 'baseColor') assert.ok(im.lossless || im.lumaPsnr >= 42, `base colour luma PSNR ${im.lumaPsnr}`);
      if (im.role === 'normal') assert.ok(im.lossless || im.maxNormalDeg <= 2.0, `normal max deviation ${im.maxNormalDeg}`);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('2. converted file is valid for the game loader: every image is WebP and the skeleton and clips survive', { skip: !hasPil && 'needs Pillow + numpy' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'install-char-'));
  try {
    const src = pngVariant(dir);
    const py = `
import sys
sys.path.insert(0, ${JSON.stringify(path.dirname(TOOL))})
from install_character import convert
from pathlib import Path
convert(Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]))
`;
    const out = path.join(dir, 'out.glb');
    const r = spawnSync('python3', ['-c', py, src, out, dir], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const a = parseGLB(fs.readFileSync(SHIPPED)), b = parseGLB(fs.readFileSync(out));
    assert.deepEqual(b.nodes.map((n) => n.name), a.nodes.map((n) => n.name));
    assert.deepEqual(b.animations.map((x) => x.name), a.animations.map((x) => x.name));
    assert.equal(b.meshes[0].primitives[0].vertexCount, a.meshes[0].primitives[0].vertexCount);
    for (const im of b.images) assert.equal(im.mimeType, 'image/webp');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('3. a target without an enemies_db.js entry is refused, not invented', { skip: !hasPil && 'needs Pillow + numpy' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'install-char-'));
  try {
    const r = spawnSync('python3', [TOOL, SHIPPED, '--target', 'foe_99', '--out-dir', dir], { encoding: 'utf8', cwd: ROOT });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /enemies_db\.js has no entry foe_99/);
    assert.ok(!fs.existsSync(path.join(ROOT, 'public/assets/models/characters/foe_99.glb')));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
