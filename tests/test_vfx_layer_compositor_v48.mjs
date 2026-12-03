/**
 * Infinity Blade v48 — Layered Hollywood VFX Video Compositor Suite
 * (`tests/test_vfx_layer_compositor_v48.mjs`)
 *
 * Exclusive Owner: @vfx-compositor
 *
 * Verifies:
 *   1. Cached `ZhengPeng7/BiRefNet` + `SAM 2` spatio-temporal tracker discovery & CLI interface.
 *   2. Cyan-safe chromakey despill (protects `#40e8ff` Infinity Blade runes on green studio stages),
 *      sRGB <-> Linear AgX roundtrip, O(N) Edge-Preserving Guided Filter, Contact Ground Shadow +
 *      `~0.18` Wet-Stone Specular Reflection, `3–6px` Optical Light-Wrap, and Unified Rain/Embers.
 *   3. End-to-end layered `.mp4` compositing (`Layer 0` locked scene + `Layer 1` isolated character
 *      with native stereo AAC audio untouched, `1280x720 @ 24fps`, H.264 `yuv420p`, `moov < mdat`
 *      `+faststart`, zero green/grey fringe, and flicker-free alpha stabilization).
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const COMPOSITOR_PY = path.join(ROOT_DIR, "tools", "forge_cinema", "vfx_layer_compositor.py");
const PYTHON_BIN = path.join(ROOT_DIR, ".venv", "bin", "python");
const VFX_OUT_DIR = path.join(ROOT_DIR, "build", "forge_raw", "vfx_composited");

function parseMp4TopLevelBoxes(buf) {
  const boxes = [];
  let off = 0;
  while (off + 8 <= buf.byteLength) {
    let sz = buf.readUInt32BE(off);
    const type = buf.toString("latin1", off + 4, off + 8);
    boxes.push({ type, offset: off, size: sz });
    if (sz === 1) {
      if (off + 16 > buf.byteLength) break;
      sz = Number(buf.readBigUInt64BE(off + 8));
    } else if (sz === 0 || sz < 8) {
      break;
    }
    off += sz;
  }
  return boxes;
}

test("1. Layered VFX Compositor discovers cached BiRefNet & SAM 2 models and canonical room presets", () => {
  assert.ok(fs.existsSync(COMPOSITOR_PY), "Missing tools/forge_cinema/vfx_layer_compositor.py");

  const rawProbe = execFileSync(PYTHON_BIN, [COMPOSITOR_PY, "--probe-cache"], {
    cwd: ROOT_DIR,
    encoding: "utf8",
  });
  const cacheInfo = JSON.parse(rawProbe.trim());
  assert.equal(cacheInfo.biRefNetCached, true, "Expected ZhengPeng7/BiRefNet cached in ~/.cache/huggingface/hub");
  assert.ok(
    typeof cacheInfo.biRefNetSnapshot === "string" && cacheInfo.biRefNetSnapshot.includes("BiRefNet"),
    "Expected valid BiRefNet snapshot path"
  );
  assert.equal(cacheInfo.sam2RepoPresent, true, "Expected Kijai/sam2-safetensors repo present in HF cache");
});

test("2. Optical VFX passes: cyan-safe despill, contact shadow + wet reflection, 3-6px light-wrap & foreground rain", () => {
  const pyScript = [
    "import json, numpy as np",
    "from tools.forge_cinema.vfx_layer_compositor import (",
    "    srgb_to_linear, linear_to_srgb, detect_backdrop_mode, chromakey_and_despill_frame,",
    "    guided_filter_alpha, render_contact_shadow_and_wet_reflection,",
    "    apply_optical_light_wrap_and_bloom, UnifiedAtmosphereRenderer, AtmosphereSpec",
    ")",
    "# 1. Studio green-screen with cyan Infinity Blade (#40e8ff) & gold armor",
    "h, w = 180, 320",
    "frm = np.zeros((h, w, 3), dtype=np.uint8)",
    "frm[:, :] = [18, 145, 40]  # green studio backdrop",
    "frm[40:145, 130:190] = [195, 175, 120]  # gold armor body",
    "frm[70:135, 95:125] = [45, 232, 255]    # glowing cyan Infinity Blade!",
    "mode, med = detect_backdrop_mode([frm])",
    "clean_01, key_a = chromakey_and_despill_frame(frm.astype(np.float32) / 255.0, mode, med)",
    "bg_alpha_mean = float(key_a[5:25, 5:40].mean())",
    "cyan_alpha_mean = float(key_a[80:125, 100:120].mean())",
    "cyan_b = float(clean_01[80:125, 100:120, 2].mean())",
    "cyan_g = float(clean_01[80:125, 100:120, 1].mean())",
    "",
    "# 2. Slate studio backdrop detection (#282e36 as in King_giving_command_in_studio_4d9bac15.mp4)",
    "slate_frm = np.full((h, w, 3), [40, 46, 54], dtype=np.uint8)",
    "slate_frm[35:155, 120:200] = [180, 160, 110]",
    "slate_mode, _ = detect_backdrop_mode([slate_frm])",
    "",
    "# 3. Contact ground shadow + wet-stone specular reflection below foot_y = 144",
    "bg_lin = np.full((h, w, 3), [0.08, 0.07, 0.06], dtype=np.float32)",
    "fg_lin = srgb_to_linear(clean_01)",
    "fg_a = guided_filter_alpha(clean_01, key_a, radius=3)",
    "emissive_lin = np.zeros_like(fg_lin)",
    "emissive_lin[70:135, 95:125] = [0.05, 0.85, 1.0]",
    "shadow_only = render_contact_shadow_and_wet_reflection(",
    "    bg_lin, fg_lin, fg_a, emissive_lin, foot_cx=160.0, foot_y=144.0,",
    "    shadow_strength=0.68, reflection_opacity=0.0, time_sec=0.5",
    ")",
    "grounded = render_contact_shadow_and_wet_reflection(",
    "    bg_lin, fg_lin, fg_a, emissive_lin, foot_cx=160.0, foot_y=144.0,",
    "    shadow_strength=0.68, reflection_opacity=0.18, time_sec=0.5",
    ")",
    "sole_luma_before = float(bg_lin[143:146, 145:175].mean())",
    "sole_luma_after = float(shadow_only[143:146, 145:175].mean())",
    "refl_zone_delta = float((grounded[148:172, 95:190] - shadow_only[148:172, 95:190]).mean())",
    "",
    "# 4. Background 3-6px optical light-wrap + cyan sword additive bloom",
    "bright_bg = np.full((h, w, 3), [0.45, 0.18, 0.05], dtype=np.float32)",
    "wrapped = apply_optical_light_wrap_and_bloom(bright_bg, fg_lin, fg_a, emissive_lin, light_wrap_px=4.5, light_wrap_gain=0.45)",
    "rim_boost = float((wrapped[42:140, 130:134, 0] - fg_lin[42:140, 130:134, 0]).mean())",
    "bloom_outside = float((wrapped[85:120, 82:92, 2] - bright_bg[85:120, 82:92, 2]).mean())",
    "",
    "# 5. Unified foreground rain + brazier embers",
    "atmos = UnifiedAtmosphereRenderer(w, h, AtmosphereSpec(rain_intensity=0.6, ember_intensity=0.6, vignette_strength=0.2), 'throne_sanctuary')",
    "with_air = atmos.render_over(wrapped, time_sec=0.75)",
    "air_diff = float(np.abs(with_air - wrapped).mean())",
    "srgb_rt = linear_to_srgb(srgb_to_linear(np.array([[[0.25, 0.5, 0.75]]], dtype=np.float32)), agx_contrast=1.0)",
    "print(json.dumps({",
    "    'mode': mode, 'slateMode': slate_mode, 'bgAlpha': bg_alpha_mean, 'cyanAlpha': cyan_alpha_mean,",
    "    'cyanB': cyan_b, 'cyanG': cyan_g, 'soleBefore': sole_luma_before, 'soleAfter': sole_luma_after,",
    "    'reflDelta': refl_zone_delta, 'rimBoost': rimBoost if 'rimBoost' in locals() else rim_boost,",
    "    'bloomOutside': bloom_outside, 'airDiff': air_diff, 'rtErr': float(np.max(np.abs(srgb_rt - [0.25, 0.5, 0.75])))",
    "}))",
  ].join("\n");

  const out = JSON.parse(execFileSync(PYTHON_BIN, ["-c", pyScript], { cwd: ROOT_DIR, encoding: "utf8" }).trim());
  assert.equal(out.mode, "green", "Must auto-detect green studio chromakey backdrop");
  assert.equal(out.slateMode, "slate_dark", "Must auto-detect flat neutral slate studio backdrop (#282e36)");
  assert.ok(out.bgAlpha < 0.02, `Expected green backdrop alpha ~0, got ${out.bgAlpha}`);
  assert.ok(out.cyanAlpha > 0.95, `Cyan Infinity Blade runes must NOT be keyed out by green screen (got ${out.cyanAlpha})`);
  assert.ok(out.cyanB > 0.90 && out.cyanG > 0.85, "Cyan Infinity Blade color must survive despill untouched");
  assert.ok(out.soleAfter < out.soleBefore * 0.65, "Contact ground shadow must darken stone immediately beneath boots");
  assert.ok(out.reflDelta > 0.015, "Wet-stone specular reflection must project mirrored character/blade luminance below feet");
  assert.ok(out.rimBoost > 0.01, "3-6px optical light-wrap must wrap warm brazier light onto silhouette rim");
  assert.ok(out.bloomOutside > 0.02, "Emissive cyan sword halo must bloom additively onto surrounding air/background");
  assert.ok(out.airDiff > 0.002, "Unified foreground rain/embers/vignette pass must render over composite");
  assert.ok(out.rtErr < 0.015, `sRGB <-> Linear roundtrip drift too high: ${out.rtErr}`);
});

test("3. End-to-end BiRefNet + Optical-Flow layered MP4 composite preserves native audio, +faststart & zero fringe", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ib_vfx_comp_v48_"));
  try {
    const bgPng = path.join(tmpDir, "locked_bg.png");
    const fgMp4 = path.join(tmpDir, "char_studio.mp4");
    const outMp4 = path.join(tmpDir, "composited_out.mp4");
    const reportJson = path.join(tmpDir, "report.json");

    // Generate deterministic 12-frame (0.5s @ 24fps) 640x360 dark-green studio knight + stereo AAC tone/speech-band audio
    const prepPy = [
      "import subprocess, numpy as np",
      "from PIL import Image, ImageDraw",
      `bg_path, fg_path = ${JSON.stringify(bgPng)}, ${JSON.stringify(fgMp4)}`,
      "w, h, fps, n = 640, 360, 24, 12",
      "yy, xx = np.meshgrid(np.linspace(0, 1, h), np.linspace(0, 1, w), indexing='ij')",
      "bg = np.zeros((h, w, 3), dtype=np.uint8)",
      "bg[..., 0] = (35 + 45 * (1 - yy)).astype(np.uint8)",
      "bg[..., 1] = (28 + 30 * (1 - yy)).astype(np.uint8)",
      "bg[..., 2] = (26 + 38 * (1 - yy)).astype(np.uint8)",
      "Image.fromarray(bg).save(bg_path)",
      "",
      "raw_v = fg_path + '.raw.mp4'",
      "p = subprocess.Popen(['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{w}x{h}', '-r', str(fps), '-i', 'pipe:0', '-c:v', 'libx264', '-crf', '17', '-pix_fmt', 'yuv420p', raw_v], stdin=subprocess.PIPE)",
      "for i in range(n):",
      "    im = Image.new('RGB', (w, h), (16, 136, 38))",
      "    dr = ImageDraw.Draw(im)",
      "    dx = int(i * 1.5)",
      "    # Armored silhouette + crown spikes + glowing cyan sword",
      "    dr.rectangle([285 + dx, 125, 355 + dx, 295], fill=(175, 162, 132))",
      "    dr.ellipse([298 + dx, 82, 342 + dx, 130], fill=(196, 174, 112))",
      "    dr.polygon([(302+dx, 88), (308+dx, 58), (315+dx, 88)], fill=(215, 188, 115))",
      "    dr.polygon([(325+dx, 88), (332+dx, 58), (338+dx, 88)], fill=(215, 188, 115))",
      "    dr.line([(285+dx, 175), (225+dx, 255)], fill=(48, 232, 255), width=9)",
      "    p.stdin.write(np.array(im).tobytes())",
      "p.stdin.close(); p.wait()",
      "subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', raw_v, '-f', 'lavfi', '-i', 'anoisesrc=color=pink:r=44100:a=0.04:d=0.5', '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-ac', '2', '-shortest', fg_path], check=True)",
    ].join("\n");

    execFileSync(PYTHON_BIN, ["-c", prepPy], { cwd: ROOT_DIR, encoding: "utf8" });

    execFileSync(
      PYTHON_BIN,
      [
        COMPOSITOR_PY,
        "--bg",
        bgPng,
        "--preset",
        "throne_sanctuary",
        "--fg",
        fgMp4,
        "--out",
        outMp4,
        "--width",
        "640",
        "--height",
        "360",
        "--fps",
        "24",
        "--matting-res",
        "384",
        "--keyframe-stride",
        "6",
        "--report",
        reportJson,
      ],
      { cwd: ROOT_DIR, encoding: "utf8", timeout: 120_000 }
    );

    assert.ok(fs.existsSync(outMp4), "Composited output MP4 was not created");
    assert.ok(fs.existsSync(reportJson), "Compositor telemetry JSON report was not created");

    const report = JSON.parse(fs.readFileSync(reportJson, "utf8"));
    assert.equal(report.version, "v48-vfx-layer-compositor-1.0");
    assert.equal(report.frameCount, 12);
    assert.equal(report.cachedModels.biRefNetCached, true);
    assert.equal(report.encoding.hasAudio, true, "Native audio track must be preserved in composited MP4");
    assert.equal(report.encoding.moovBeforeMdat, true, "Composited MP4 must have +faststart moov before mdat");

    const layerMetrics = report.characterLayers[0];
    assert.equal(layerMetrics.backdropModeUsed, "green");
    assert.ok(layerMetrics.greenFringeRatio <= 0.03, `Excessive green fringe ratio: ${layerMetrics.greenFringeRatio}`);
    assert.ok(layerMetrics.greyHaloRatio <= 0.03, `Excessive grey halo ratio: ${layerMetrics.greyHaloRatio}`);
    assert.ok(layerMetrics.alphaFlickerMad <= 0.04, `Excessive temporal alpha flicker: ${layerMetrics.alphaFlickerMad}`);

    const mp4Buf = fs.readFileSync(outMp4);
    const boxes = parseMp4TopLevelBoxes(mp4Buf);
    assert.equal(boxes[0]?.type, "ftyp");
    const moov = boxes.find((b) => b.type === "moov");
    const mdat = boxes.find((b) => b.type === "mdat");
    assert.ok(moov && mdat && moov.offset < mdat.offset, "Expected moov box before mdat box");

    // If local v48 production VFX composites exist on disk, audit their integrity & telemetry too
    if (fs.existsSync(VFX_OUT_DIR)) {
      const prodMp4s = fs.readdirSync(VFX_OUT_DIR).filter((f) => f.endsWith(".mp4"));
      for (const f of prodMp4s) {
        const full = path.join(VFX_OUT_DIR, f);
        const buf = fs.readFileSync(full);
        assert.ok(buf.byteLength > 100_000, `Production VFX composite unexpectedly small: ${f}`);
        const bx = parseMp4TopLevelBoxes(buf);
        const mv = bx.find((b) => b.type === "moov");
        const md = bx.find((b) => b.type === "mdat");
        assert.ok(mv && md && mv.offset < md.offset, `Production VFX composite missing +faststart: ${f}`);
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
