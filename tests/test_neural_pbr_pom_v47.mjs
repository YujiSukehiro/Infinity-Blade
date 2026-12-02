import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { PBR_SKINNED_FS, ZONE_PALETTES } from "../public/js/engine/pbr_shaders.js";
import {
  THREE,
  InfinityBladeRenderer,
  MAX_FRESNEL_RIM_LINEAR,
  buildJaggedFlameTongueTexture,
  upgradeToPhysicalMaterial,
} from "../public/js/engine/renderer_pbr.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT, "public");

test("1. v47 Neural FLUX.2 Circular-Conv PBR Materials: 17 seamless dark-fantasy sets, 22 manifest sets & 73 .webp budget", () => {
  const manifestPath = path.join(PUBLIC_DIR, "assets/textures/textures_manifest.json");
  assert.ok(fs.existsSync(manifestPath), "textures_manifest.json must exist");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const keys = Object.keys(manifest);
  assert.equal(keys.length, 22, `Expected exact 22 PBR texture sets, got ${keys.length}`);

  const neuralUpgraded = keys.filter((k) => manifest[k].category === "neural_flux2_pbr_v47");
  assert.equal(
    neuralUpgraded.length,
    17,
    `Expected 17 tileable sets forged via neural_flux2_pbr_v47, got ${neuralUpgraded.length}`
  );

  for (const reqKey of [
    "env_bricks",
    "env_courtyard_stone",
    "env_bridge_stone",
    "env_vault_plaster",
    "env_ruin_ground",
    "env_courtyard_grass",
    "env_roof_slate",
    "env_heavy_wood",
    "env_planks",
    "mat_forged_steel",
    "mat_damascene_steel",
    "mat_royal_gold_filigree",
    "mat_dark_obsidian",
    "mat_weathered_bronze",
    "mat_aged_leather_mail",
    "mat_bone_chitin",
    "mat_scifi_rebirth_ceramic",
  ]) {
    const entry = manifest[reqKey];
    assert.ok(entry, `Missing ${reqKey} in textures_manifest.json`);
    assert.equal(entry.category, "neural_flux2_pbr_v47");
    assert.deepEqual(entry.resolution, [1024, 1024]);
    for (const ch of ["albedo", "normal", "orm"]) {
      const p = path.join(PUBLIC_DIR, entry[ch]);
      assert.ok(fs.existsSync(p), `Missing ${p}`);
      assert.ok(fs.statSync(p).size > 8000, `Unexpectedly tiny ${ch} map: ${p}`);
    }
  }

  const webpFiles = fs
    .readdirSync(path.join(PUBLIC_DIR, "assets/textures"))
    .filter((f) => f.endsWith(".webp"));
  assert.equal(webpFiles.length, 73, `Expected exact 73 .webp files (zero extra sampler bloat), got ${webpFiles.length}`);

  const cleanupReportPath = path.join(ROOT, "tools/forge_pbr/hf_cache_cleanup_report_v47.json");
  assert.ok(fs.existsSync(cleanupReportPath), "HF cache cleanup report must exist");
  const cleanup = JSON.parse(fs.readFileSync(cleanupReportPath, "utf8"));
  assert.ok(cleanup.reclaimed_file_gib >= 100.0, `Expected >=100 GiB reclaimed, got ${cleanup.reclaimed_file_gib}`);
  assert.ok(cleanup.disk_free_after_gib >= 60.0, `Expected >=60 GiB free SSD, got ${cleanup.disk_free_after_gib}`);
});

test("2. v47 WebGL2 6-Step Parallax Occlusion Mapping (POM), Cavity Self-Shadowing & Wet Chiaroscuro Shaders (0 extra textures)", () => {
  assert.ok(
    PBR_SKINNED_FS.includes("sampleParallaxReliefUV") && PBR_SKINNED_FS.includes("fwidth"),
    "PBR_SKINNED_FS must include 6-step POM relief and curvature forged-armor wear"
  );
  assert.equal(ZONE_PALETTES.ZONE_C.pointLights.length, 4, "ZONE_C Throne Room must provide 4 warm gothic fire-braziers");
  assert.ok(
    ZONE_PALETTES.ZONE_C.fogColor[2] > ZONE_PALETTES.ZONE_C.fogColor[0] * 2.2 &&
      ZONE_PALETTES.ZONE_C.skyHorizon[2] > ZONE_PALETTES.ZONE_C.skyHorizon[0] * 2.0,
    "ZONE_C Throne Sanctuary must use deep midnight slate-blue thunderstorm sky & fog (#0d1522..#1e2d42)"
  );

  const stoneMat = upgradeToPhysicalMaterial(
    new THREE.MeshStandardMaterial({ name: "vault_marble", metalness: 0.08, roughness: 0.48 }),
    "assets/models/arenas/node_00_prologue_throne.glb"
  );
  assert.equal(stoneMat.userData.ibParallaxReliefPOM, true);
  assert.equal(stoneMat.userData.ibPomSteps, 6);
  assert.equal(stoneMat.userData.ibGroundMossAO, true);
  assert.equal(stoneMat.userData.ibWetFlagstonePuddles, true);

  const mockArenaShader = {
    vertexShader: "#include <common>\nvoid main() {\n#include <worldpos_vertex>\n}",
    fragmentShader: [
      "#include <common>",
      "void main() {",
      "#include <map_fragment>",
      "#include <roughnessmap_fragment>",
      "#include <metalnessmap_fragment>",
      "#include <normal_fragment_maps>",
      "#include <aomap_fragment>",
      "#include <lights_fragment_end>",
      "}",
    ].join("\n"),
  };
  stoneMat.onBeforeCompile(mockArenaShader);
  assert.ok(mockArenaShader.fragmentShader.includes("ibSamplePomDelta"), "Arena shader must inject 6-step POM helper");
  assert.ok(mockArenaShader.fragmentShader.includes("ibPomOcc"), "Arena shader must inject horizon cavity self-occlusion");
  assert.ok(mockArenaShader.fragmentShader.includes("ibTriM1"), "Arena shader must inject tri-planar micro-normal relief");
  assert.ok(mockArenaShader.fragmentShader.includes("ibFireStormBounce"), "Arena shader must inject wet firelight/storm bounce");

  const armorMat = upgradeToPhysicalMaterial(
    new THREE.MeshStandardMaterial({ name: "mat_forged_steel", metalness: 0.9, roughness: 0.3 }),
    "assets/models/equipment/siris_arm_05.glb"
  );
  assert.equal(armorMat.userData.ibCurvatureArmorWear, true);
  assert.equal(armorMat.userData.ibMaxFresnelRimLinear, MAX_FRESNEL_RIM_LINEAR);
  const mockArmorShader = {
    vertexShader: "#include <common>\nvoid main() {\n#include <begin_vertex>\n}",
    fragmentShader: [
      "#include <common>",
      "void main() {",
      "#include <map_fragment>",
      "#include <roughnessmap_fragment>",
      "#include <normal_fragment_maps>",
      "#include <lights_fragment_end>",
      "}",
    ].join("\n"),
  };
  armorMat.onBeforeCompile(mockArmorShader);
  assert.ok(mockArmorShader.fragmentShader.includes("ibBevelCurv"), "Armor shader must modulate roughness by fwidth bevel curvature");
  assert.ok(mockArmorShader.fragmentShader.includes("ibDentA"), "Armor shader must inject hammered micro-dent normal relief");
  assert.ok(
    mockArmorShader.fragmentShader.includes("ibHorizOcc") && mockArmorShader.fragmentShader.includes("ibUpSheen"),
    "Armor shader must suppress cartoon silhouette outlines via ibHorizOcc and use upward directional storm sheen"
  );

  const brazierMat = upgradeToPhysicalMaterial(
    new THREE.MeshStandardMaterial({
      name: "brazier_ember",
      emissive: new THREE.Color(1.0, 0.45, 0.1),
      metalness: 0.1,
      roughness: 0.8,
    }),
    "assets/models/arenas/node_00_prologue_throne.glb"
  );
  assert.equal(brazierMat.userData.ibBrazierCoalBed, true, "Arena brazier caps must sink yellow dome into coal bed");
  const flameTex = buildJaggedFlameTongueTexture(64, 96);
  assert.equal(flameTex.image.width, 64);
  assert.equal(flameTex.image.height, 96);
});

test("3. Batched Single-Draw-Call Rain Streaks + Brazier Plumes, Cold-Boot < 1.98 MiB & Mobile VRAM <= 135.0 MB", () => {
  const renderer = new InfinityBladeRenderer(null, {
    headlessThree: true,
    mobileFastPath: true,
    width: 932,
    height: 430,
  });
  assert.ok(renderer._stormRainMesh && renderer._brazierPlumeMesh, "Batched rain and brazier plume meshes must initialize");

  renderer.setZoneByNode("NODE_00");
  renderer.setReducedMotionScale(1.0);
  renderer.renderFrame(1 / 60);
  assert.equal(renderer._stormRainMesh.visible, true, "NODE_00 Throne Room must activate rain streaks");
  assert.equal(renderer._brazierPlumeMesh.visible, true, "NODE_00 Throne Room must activate roaring brazier plumes");

  renderer.setReducedMotionScale(0.0);
  renderer.renderFrame(1 / 60);
  assert.equal(renderer._stormRainMesh.visible, false, "Reduced motion 0.0 must hide rain streaks");
  assert.equal(renderer._brazierPlumeMesh.visible, false, "Reduced motion 0.0 must hide brazier plumes");

  const vram = renderer.getVramByteBreakdown();
  assert.ok(
    vram.totalMB <= 135.0 && vram.totalDecimalMB <= 135.0,
    `Expected <= 135.0 MB mobile VRAM budget, got ${JSON.stringify(vram)}`
  );
  renderer.dispose();

  // Verify cold-boot closure < 1.98 MiB (2,076,180 bytes)
  const exactDiskFiles = new Map();
  const walk = (dir, prefix = "") => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name === ".DS_Store") continue;
      const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full, rel);
      else exactDiskFiles.set(rel, fs.statSync(full).size);
    }
  };
  walk(PUBLIC_DIR);

  const staticImports = new Map();
  const importRe = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g;
  for (const rel of exactDiskFiles.keys()) {
    if (!rel.startsWith("js/") || !rel.endsWith(".js")) continue;
    const raw = fs.readFileSync(path.join(PUBLIC_DIR, rel), "utf8");
    const stripped = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    const deps = [];
    for (const m of stripped.matchAll(importRe)) {
      if (m[1].startsWith(".")) {
        deps.push(path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1])));
      }
    }
    staticImports.set(rel, deps);
  }

  const closure = new Set(["index.html", "manifest.webmanifest", "sw.js", "css/style.css"]);
  const queue = ["js/main.js"];
  while (queue.length > 0) {
    const cur = queue.pop();
    if (closure.has(cur) || cur.startsWith("vendor/")) continue;
    closure.add(cur);
    for (const dep of staticImports.get(cur) || []) {
      if (!closure.has(dep) && !dep.startsWith("vendor/")) queue.push(dep);
    }
  }
  let totalBytes = 0;
  for (const rel of closure) totalBytes += exactDiskFiles.get(rel) || 0;
  assert.ok(closure.size >= 40, `Expected >=40 cold-boot shell files, got ${closure.size}`);
  assert.ok(
    totalBytes < Math.floor(1.98 * 1024 * 1024),
    `Expected cold-boot shell < 1.98 MiB (2,076,180 B), got ${totalBytes} B (${(totalBytes / 1048576).toFixed(4)} MiB)`
  );
});
