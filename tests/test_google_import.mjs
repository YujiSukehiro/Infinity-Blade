// Runs the Python test-suite of tools/google_import (shot list validation, inbox matching, asset_manifest parity
// with tools/build_asset_manifest.py, and an ffmpeg end-to-end ingest of synthetic media into a temp directory).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hasPython = spawnSync('python3', ['--version']).status === 0;

test('tools/google_import: matching, manifest and ingest contracts', { skip: !hasPython && 'python3 not installed' }, () => {
  const res = spawnSync('python3', [path.join(ROOT, 'tools/google_import/test_google_import.py')], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 180000,
  });
  assert.equal(res.status, 0, `python tests failed:\n${res.stderr}\n${res.stdout}`);
  assert.match(res.stderr, /\nOK/);
});
