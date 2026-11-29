# Cycle 01 Quantitative Audit: Environment, Sky Panoramas, PBR Renderer & Dynamic Camera (`@tech-scout`)

- **Timestamp**: Cycle 01 — Phase 1A Read-Only Audit
- **Disk Headroom (`df -h .`)**: **`159 GiB` available** (`82%` capacity on `926 GiB` NVMe; strictly `>= 60 GB` rubric floor satisfied)
- **Public Files Touched in Phase 1A**: **0** (100% read-only audit while live `?bot=human&fresh=1&v=52` WebGL2 run completes)

---

## 1. Quantitative Baseline Measurements

### 1.1 Equirectangular Sky Panoramas (`public/assets/textures/sky_*.webp`)
| Panorama File | Resolution | File Size | Mean Luma | P95 Luma | Max Luma | Horizontal Seam Error (`|col[0] - col[-1]|`) | Effective Texels in `47°` Combat FOV |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `sky_storm_cliffs.webp` | `2048 × 1024` | `164.7 KB` | `0.250` | `0.650` | `0.999` | **`0.0640` (Visible wrap seam)** | `267 px` (`3.49×` upscale on `932px` width) |
| `sky_throne_golden.webp` | `2048 × 1024` | `107.3 KB` | `0.233` | `0.637` | `0.984` | **`0.0368` (Moderate seam)** | `267 px` (`3.49×` upscale — looks blurry in `NODE_11`) |
| `sky_rebirth_cavern.webp` | `2048 × 1024` | `289.8 KB` | `0.151` | `0.383` | `0.997` | `0.0194` | `296 px` (`52°` Giant FOV) |

**Root Causes Identified (`tools/texture_builders/build_textures.py:460–491`)**:
1. At `2048 × 1024`, a `47°` combat camera spans only `267` horizontal sky texels across a `932–1864 px` Retina viewport (`final_scene_01_throne_duel.png` shows soft painterly orange banding behind Raidriar).
2. Line `478` blends outer columns against horizontally *mirrored* slices (`arr[:, -half:][:, ::-1]`) rather than a circularly rolled periodic cross-fade, leaving a `0.0640` RGB jump right at `u = 0 / 1`.
3. `renderer_pbr.js:741` loads sky textures via `THREE.TextureLoader` without enabling anisotropic trilinear mipmaps on `bgTex`.

---

### 1.2 Environment & Architecture `.glb` Audit (`22 / 22` Arenas in `public/assets/models/arenas/`)
All 22 `.glb` stages meet `uint16` chunking (`<= 18,000` tris/primitive), `27.5k–83.0k` triangles (`22,814–81,099` vertices, `1.24 MB–6.42 MB`):
- **Critical Visual Defect #1 — Floating Distant Curtain Wall (`build_arenas.py:1346`, visible in `final_scene_02_courtyard_brute.png` far-left)**:
  - `add_exterior_citadel_horizon()` places `box_part([24.0, 6.4, 1.15], [0.0, 1.2, 13.8])` whose bottom sits at `y = -2.0m`, while `build_displaced_cliff_ring` dips to `y = -4.5m..-6.0m` near the entry corridor (`front_dip_neg_z=True`). Result: the left corner of the distant castle curtain wall **floats in mid-air with bright horizon sky visible underneath its base** across exterior stages (`NODE_01, 02, 03A, 03B, 04, 05, 07, 08, ARENA_COLISEUM`).
- **Critical Visual Defect #2 — Pitch-Black Unreadable Throne Monolith & Unrimmed Throne Perimeter (`build_arenas.py:2018–2074`, visible in `final_scene_01_throne_duel.png`)**:
  - `throne_monolith` uses `obsidian_matte` (`baseColorFactor: [0.13, 0.15, 0.18], metallic: 0.74, roughness: 0.36`, smooth `mat_forged_steel` without edge wear), crushing into a flat `RGB ≈ (6, 8, 11)` silhouette with zero internal bevel catchlights.
  - Between the 12 Throne Room columns (`ring_r = 11.75m`), the marble floor drops straight off at `y = 0` into bright golden sky with no carved stone balustrade/parapet curb.
- **Critical Visual Defect #3 — Rebirth Chamber (`NODE_18`) Subfloor Slivers (`build_arenas.py:2502–2505`, visible in `final_scene_03_rebirth_zeromech.png`)**:
  - `scifi_rebirth_white` beveled floor tiles (`y_base = -0.02`) intersect the `obsidian_matte` base slab (`top = -0.02`), producing jagged dark triangular gaps between foreground floor plates instead of clean recessed glowing/gunmetal expansion joints.
- **Architectural Bevel Opportunity (`build_arenas.py:354–380`, `1397–1418`, `2285–2296`)**:
  - `NODE_07` (`28.8k` tris, `8` mats) and `NODE_14B` (`27.5k` tris, `7` mats) have the lowest material/architectural richness; adding carved stone stair stringer balustrades, beveled gothic lancet tracery frames, and recessed floor trim brings every interior stair stage up to Throne/Courtyard fidelity.

---

### 1.3 Wet-Stone Floor Speculars, PBR ORM Maps & `renderer_pbr.js` Pipeline Audit
| Texture Set | Mean AO | ORM Roughness `[min, mean, max]` | Material `roughnessFactor` (`build_arenas.py`) | Effective Runtime Roughness | Normal XY Strength |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `env_courtyard_stone` | `0.654` | `[0.23, 0.73, 1.00]` | `0.85` | `[0.20, 0.62, 0.85]` *(puddles muted!)* | `0.371` |
| `env_bridge_stone` | `0.777` | `[0.33, 0.51, 0.71]` | `0.84` | `[0.28, 0.43, 0.60]` *(no wet puddles)* | `0.190` |
| `env_bricks` | `0.685` | `[0.70, 0.86, 1.00]` | `0.86` | `[0.60, 0.74, 0.86]` | `0.422` |
| `env_vault_plaster` | `0.754` | `[0.69, 0.83, 0.93]` | `0.48` (`vault_marble`) | `[0.33, 0.40, 0.45]` *(uniform)* | `0.258` |

**Renderer / Lighting Bottlenecks (`public/js/engine/renderer_pbr.js`)**:
1. **Muted Wet-Stone Speculars (`build_textures.py:248–259` & `renderer_pbr.js:316–343`)**:
   - `env_courtyard_stone` ORM minimum roughness is `0.23` (not mirror-wet `0.06`), and `upgradeToPhysicalMaterial()` assigns `clearcoat: 0.0` and `envMapIntensity: 0.60` to all arena materials. In 2010 UE3 *Infinity Blade*, rainwater puddles in `NODE_01..NODE_05` and polished marble veins in `NODE_10..NODE_11` catch bright sky/torch reflections against matte `0.88` weathered limestone!
2. **Shadow Map Texel Density (`renderer_pbr.js:702–710`)**:
   - `sunLight.shadow.camera` is fixed at `[-8, +8]` (`16m × 16m`) over `2048 × 2048` = `128 px/m` (`7.8mm` texels) with `normalBias = 0.018`. During `2.05m–2.75m` close-quarters duels, `70%` of the shadow map is wasted outside the duel ring! Tightening the shadow ortho frustum dynamically to `±4.8m` (`9.6m × 9.6m`) in `COMBAT` / `CUTSCENE` boosts shadow resolution by **`+67%` (`213 px/m` = `4.7mm` texels)** at **zero GPU cost**!
3. **GTAO & Crevice Contrast (`renderer_pbr.js:818`)**:
   - `GTAOPass` runs with `radius: 0.34, samples: 12, blendIntensity: 0.65`. Increasing to `radius: 0.42, distanceExponent: 1.6, samples: 16, blendIntensity: 0.78` deepens Gothic archivolt, column base, and armor plate contact shadows without darkening midtones.

---

### 1.4 Dynamic Combat Camera Punch Audit (`public/js/engine/camera_rails.js`)
1. **Zero Velocity Impulse on Hits & Parries (`camera_rails.js:185–208`)**:
   - `PARRY_SUCCESS`, `PARRY_BREAK`, and `COMBO_EXECUTION` only change spring *targets* (`fov = baseFov - 3.5`), which `fovSpring` (`ω = 14`) eases over `~220ms` — missing the crisp visceral UE3 impact snap on the frame steel meets steel.
2. **Identical Finisher Framing Across `HUGE` / `MEGA` / `ULTRA` (`camera_rails.js:200–203, 360–366`)**:
   - All combo finishers trigger the exact same `slowMoTimer = 0.18, slowMoScale = 0.30, trauma = 0.42` with no tier escalation (`3-hit HUGE` vs `4-hit MEGA` vs `5-hit ULTRA`) and no slash-direction lateral camera sway.
3. **2-Step Static `SUPER_SEQUENCE` (`camera_rails.js:383–391`)**:
   - Currently jumps between two static offsets at `stateTimer === 0.45s` instead of a smooth 3-beat heroic camera arc (low wide anticipation pull-back -> sweeping orbital dolly -> tight `34°` impact zoom + Dutch roll).

---

## 2. Concrete Phase 1B / Upcoming Cycle Implementation Spec (`@tech-scout`)

1. **Dynamic Combat Camera Punch & Finisher Escalation (`public/js/engine/camera_rails.js`)**:
   - Add `triggerImpactPunch({ type, dirVec = [1, 0], comboTier = 0 })` (and wire automatic spring impulses inside `setState` so `main.js` gets immediate punch out-of-the-box AND `@combat-spec` can optionally pass `{ finisherTier: 'HUGE' | 'MEGA' | 'ULTRA', slashVector }`):
     - `PARRY_SUCCESS`: `fovSpring.impulse(-55)`, `posSpring.impulse` forward `+0.9m/s`, micro-Dutch roll `±2.2°`.
     - `PARRY_BREAK`: `fovSpring.impulse(-95)`, `posSpring.impulse` forward `+1.6m/s`, `90ms` hitstop + `0.38` trauma.
     - `COMBO_EXECUTION`: directional micro-sway along `slashVector` + escalating finisher tiers (`HUGE`: `0.16s @ 0.34x`, `fov 37°`; `MEGA`: `0.22s @ 0.26x`, `fov 35°`, `roll ±3.5°`; `ULTRA`: `0.28s @ 0.20x`, `fov 33°`, `roll ±5.0°`, heroic low-angle tilt).
     - `SUPER_SEQUENCE`: smooth 3-beat interpolated orbital arc (`0.0–0.42s` coil pull-back -> `0.42–1.55s` `28°` shoulder orbit -> `1.55–2.25s` tight impact zoom).
   - Preserve 100% of existing `NeutralStandoff` (`47°`/`52°`), `StorePortrait` (`38°`), and `TitanPvpStandoff` (`54°`) frame-0 snap coordinates so all `63/63` tests stay green.
2. **Renderer Shadow Frustum Tightening, Wet-Floor Clearcoat & GTAO Depth (`public/js/engine/renderer_pbr.js`)**:
   - Dynamically tighten `sunLight.shadow.camera` ortho bounds in `_syncThreeSceneAndRender` to `±4.8m` (`bias = -0.00024, normalBias = 0.009, radius = 2.0`) during combat/turntable/cutscenes (`+67%` shadow sharpness) and `±8.5m` during `EXPLORATION_RAIL`.
   - Upgrade `upgradeToPhysicalMaterial()` to detect arena stone/marble floors (`env_courtyard_stone`, `env_bridge_stone`, `env_vault_plaster`, `scifi_rebirth`) and enable subtle rainwater/polish `clearcoat: 0.26, clearcoatRoughness: 0.14, envMapIntensity: 0.84`.
   - Enable `generateMipmaps = true` + `LinearMipmapLinearFilter` + `anisotropy = 8` on loaded sky `bgTex` and tune `GTAOPass` (`radius: 0.42, samples: 16, blendIntensity: 0.76`).
3. **Seamless `4096 × 2048` Sky Panoramas & Specular Rainwater Puddles (`tools/texture_builders/build_textures.py`)**:
   - Upgrade `process_ai_skybox_panoramas` to `4096 × 2048` with true periodic circular seam cross-blending (`seam_err < 0.002`) + crisp multi-scale cloud-rim & horizon detail synthesis.
   - Deepen specular rainwater puddles (`roughness -> 0.06` in puddles, darkened wet stone borders, flat `[128, 128, 255]` puddle normals) on `env_courtyard_stone` and `env_bridge_stone`, plus polished veined marble speculars on `env_vault_plaster`.
4. **Arena Architecture Fixes (`tools/mesh_builders/build_arenas.py`, coordinated with `@world-story` / `@coordinator` ownership)**:
   - Anchor `add_exterior_citadel_horizon` curtain walls down to `y = -6.5m` (fixing the floating left curtain wall in `NODE_02`), rim `NODE_11` Throne Room's outer colonnade with a carved stone parapet balustrade + gold-trimmed `dark_obsidian` Throne bevels, and recess `NODE_18`'s subfloor to `y = -0.06m` to eliminate dark floor slivers.

---

## 3. Side-by-Side Visual Gap Analysis vs. Gold Reference Benchmark Plates (`docs/reference_standards/`)

1. **`gold_02_citadel_sky_architecture.jpg` vs. `build/previews/final_scene_02_courtyard_brute.png`**:
   - **Grazing Sun Angle & Specular Rainwater Puddles**: In `gold_02`, a low golden-hour sun (`elevation ~20°–26°`) rakes across beveled flagstones so dry stone stays matte (`roughness ~0.88`) while sunken puddles (`roughness ~0.05`, darkened wet stone border) mirror the golden storm clouds cleanly. In `final_scene_02`, `courtyard_stone` multiplies `roughnessFactor: 0.85 * min_orm(0.23) = 0.20` with `clearcoat: 0`, muting puddle reflections.
   - **Grounded Cliff Keep & Valley Mist**: `gold_02` anchors multi-tiered Gothic arches and flying buttresses deep into misty mountain crags; `final_scene_02` exposes an ungrounded brick curtain wall base at `y = -2.0m` on the far left.
2. **`gold_04_cutscene_throne_and_ui.jpg` vs. `build/previews/final_scene_01_throne_duel.png`**:
   - **Throne Backdrop Contrast for `#00D8FF` Infinity Blade**: `gold_04` frames Raidriar beneath a carved circular astronomical ring arch against high-detail slate-indigo storm clouds with a warm horizon break, a carved stone balustrade railing behind the dais steps, and a sculpted stone-and-iron Throne with crisp rim highlights — making *The Infinity Blade*'s cyan glow pop dramatically. By contrast, `final_scene_01` has a blurry `2048×1024` orange gradient (`107 KB`), an unrimmed floor drop-off, and a crushed pitch-black `obsidian_matte` monolith.
3. **`gold_01_combat_finisher_flourish.jpg` vs. Current Slash Ribbon & Spark Pool**:
   - `gold_01` showcases a **dual-filament slash arc** (blazing white-gold outer tip ribbon + inner cyan energy filament with fine motion striations) paired with **40–60 needle-thin golden-amber forged-steel sparks** radiating from the armor impact point and scattered stone chips on the bridge deck. Upgrading `buildRibbonFeatherTexture()` in `renderer_pbr.js` with dual-band striation filaments + fine high-count golden tangent sparks in `vfx_trails.js` will match `gold_01` directly at `120fps`!

