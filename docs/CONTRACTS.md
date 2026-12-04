# Engine, Bone Socket, Asset & Integration Contracts (`docs/CONTRACTS.md`)

> **Owner**: `@tech-scout`  
> **Purpose**: Canonical API, path, shader, camera, VFX, and skeletal socket contracts for Wave 2B (3D `.glb` & `.m4a` asset builders) and Wave 2C (`main.js` full-game integration).

---

## 1. Canonical File & Asset Path Contracts

All runtime paths resolve relative to `public/` (served as web root `/`):

| Domain | Canonical Path Pattern | Notes |
| :--- | :--- | :--- |
| **Weapons (`54`)** | `assets/models/equipment/wpn_01.glb` .. `wpn_54.glb` | Origin `(0,0,0)` at grip center; blade extends along **`+Y`**, cutting edge faces **`+Z` / `-Z`**, crossguard along **`±X`**. `wpn_43` = *Dead Reckoning*, `wpn_10` = *Keelson*, `wpn_44` = *Leviathan Tooth*. |
| **Shields (`29`)** | `assets/models/equipment/shd_01.glb` .. `shd_29.glb` | Origin `(0,0,0)` at forearm strap mount (`ShieldMount.L`); outward shield boss faces **`+Z`** (or outward normal of left forearm). |
| **Helmets (`31 + 10`)** | `assets/models/equipment/hlm_01.glb` .. `hlm_31.glb` + `hlm_09_a.glb` .. `hlm_09_j.glb` | Origin `(0,0,0)` at `Head` bone pivot (base of cranium); face visor looks along **`+Z`**. |
| **Player Armors (`9`)** | `assets/models/equipment/siris_arm_01.glb` .. `siris_arm_09.glb` | 24-bone rigged knight body + armor plates (`JOINTS_0`, `WEIGHTS_0`) + embedded combat `animations[]` (matches `items_db.js` & `items_catalog.json` `modelPath`). |
| **Wreckers & Bosses (`28`)** | `assets/models/characters/titan_01.glb` .. `titan_28.glb` | Uses `RIG_A_KNIGHT` .. `RIG_E_MECH` (up to 24 joints) + rig animation clips (matches `enemies_catalog.json` `modelPath`). |
| **Stack Stages (`22`)** | `node.modelPath` in `public/assets/data/castle_nodes.json` (`assets/models/arenas/node_00_prologue_throne.glb` .. `assets/models/arenas/node_18_rebirth_chamber.glb` + `assets/models/arenas/arena_coliseum.glb`) | **22 `.glb` files** (`21` Stack nodes `NODE_00..NODE_18` incl. `03A/03B` & `14A/14B` + `ARENA_COLISEUM`). Wave 2B arena builder MUST read `node.modelPath` directly from `public/assets/data/castle_nodes.json`. |
| **Shop / UI Icons** | `assets/ui/icons/<item_id>.webp` | `256x256` RGBA studio render generated via `tools/render_glb_preview.py <glb> --icon public/assets/ui/icons/<id>.webp --size 256`. |
| **PBR Textures (`22 sets + 3 Sky Panoramas`)** | `assets/textures/<set>_{albedo,normal,orm[,emissive]}.webp` + `assets/textures/sky_{storm_cliffs,throne_golden,rebirth_cavern}.webp` | Indexed in `public/assets/textures/textures_manifest.json` (`22` `1024x1024` PBR sets incl. AI trim/masonry/flagstone/bull-gate + AmbientCG scans) & `sky_panoramas.json` (`3` seamless `2048x1024` equirectangular panoramas; `73` `.webp` files total). |
| **Audio (`Music / SFX / VO`)** | `assets/audio/music/track_01.m4a`..`track_11.m4a`, `assets/audio/sfx/<cue>.m4a`, `assets/audio/vo/<line_id>.m4a` | `128 kbps` AAC `.m4a` mastered via `/opt/homebrew/bin/ffmpeg`. |

---

## 2. Canonical 128-Joint (`humanoid_ue5` + 24-Bone) Skeleton & Socket Contracts (`BONE_INDEX` / `BONE_NAME_ALIASES`)

Exported from `public/js/engine/gltf_loader.js` (`MAX_SKIN_JOINTS = 128`) & `resolveThreeMountObject` in `public/js/engine/renderer_pbr.js`:
- **V4 Dot-Free Mount Nodes (`THREE.PropertyBinding.sanitizeNodeName` Safe)**:
  - `WeaponMountR` (right fist grip center `-0.092m`, blade `+Y`, cutting edge `±X` / `±Z`) — `attachEquipment("weapon", wpnInst)`
  - `ShieldMountL` (`72%` toward wrist on dorsal `lowerarm_l`, `45°` enarme angle, outward face `+Z`) — `attachEquipment("shield", shdInst)`
  - `OffhandMountL` (left fist grip center for `RIG_C_DUAL` twin-blade Wreckers) — `attachEquipment("offhand", wpnInst2)`
  - `HeadMount` (cranium base pivot) — `attachEquipment("helmet", helmInst)`
  - `ChestMount` (back-stow spine mount)
  - Both dot-free (`WeaponMountR`) and dotted (`WeaponMount.R`) aliases are indexed in `GLTFInstance.nodeNameMap` and `resolveThreeMountObject` so `Three.js` never falls back to raw `hand_r` or `lowerarm_l`.
- Supports both `forge-v2` 52–68 bone `humanoid_ue5` rigs (`root`, `pelvis`, `spine_01..03`, `neck_01`, `head`, `clavicle_l/r`, `upperarm_l/r`, `lowerarm_l/r`, `hand_l/r`, 30 finger joints, `thigh_l/r`, `calf_l/r`, `foot_l/r`, `ball_l/r`, plus V4 socket nodes) AND legacy 24-bone rigs.
- Shared animation bank `assets/models/characters/forge_shared_clips.glb` binds lazily with world-space bind-pose quaternion delta retargeting (`retargetSharedClipToParsed` -> `parsedClipToThreeAnimationClip`), always preferring a character's own embedded `gltf.animations` first.
- **One-Shot Animation Completion & Auto-Return to Idle**:
  - `inst.desiredIdleClip` defaults to `"Idle_Combat"` (set to `"Block_Idle"` while holding shield, or `"Idle_Exploration"` on castle rails).
  - `inst.isPlayingOneShot()` returns `true` while a non-looping clip (other than `Death_Collapse`) is `< 90%` complete so idle poll loops never interrupt active slashes/parries/dodges.
  - Both `THREE.AnimationMixer` (`"finished"` event) and `GLTFInstance.update(dt)` smoothly crossfade (`0.14s`) finished non-Death one-shot clips back into `inst.desiredIdleClip`.
- **Live 3D World Hurtboxes, Mesh AABBs & Ray/Segment Hit Math**:
  - `inst.computeWorldHurtboxBounds()` -> `{ min: Float32Array(3), max: Float32Array(3), center: Float32Array(3), radius: number }` computed from live `THREE.Bone` world matrices across skinned body joints padded by `charHeightRatio`.
  - `inst.computeWorldMeshAABB(pad = 0)` -> `{ min: Float32Array(3), max: Float32Array(3), center: Float32Array(3), radius: number }` for 3D chests, gold bags, potions, pillars, and shields.
  - `intersectRayAABB(rayOrigin, rayDir, aabbMin, aabbMax, pad = 0)` & `closestPointSegmentAABB(segA, segB, aabbMin, aabbMax)` exported from both `math.js` and `gltf_loader.js`.
- **V5 Zero-Pop World-Space Socket Handoff & Live Telemetry Introspection**:
  - `inst.attachEquipment(slot, childInstance, boneIndexOverride = null, { smoothTransferSec = 0 } = {})`: Captures live world position & quaternion before reparenting (across both `THREE.Object3D` and `GLTFInstance`) and Hermite-interpolates (`3u² - 2u³`) in world space over `smoothTransferSec` (`0.12s`) during `Draw_Unsheathe` (`ChestMount -> WeaponMountR/ShieldMountL`) and `Sheathe_Stow` (`WeaponMountR/ShieldMountL -> ChestMount`) with `0.000mm` teleport/pop.
  - `inst.getActiveAnimationState()` -> `{ clipName, time, duration, progress, loop, desiredIdleClip, threeClipName, threeTime, threeRunning }`.
  - `inst.getAttachedSocketNames()` -> `{ weapon, shield, offhand, helmet }` (reading actual resolved `Three.js` parent node names when `_threeRoot` is active).
  - V5 Diegetic & Store Clips supported in `CLIP_FALLBACK_ALIASES`: `Draw_Unsheathe`, `Sheathe_Stow`, `Equip_Weapon_Flourish`, `Equip_Shield_Brace`, `Equip_Armor_Flex`, `Equip_Helm_Check`, `Equip_Ring_Check`, `Use_Potion_Drink`.

| Joint Index | Node Name | Role & Runtime Socket Usage |
| :---: | :--- | :--- |
| `0` | `Root` | Character ground root `(0, 0, 0)` |
| `1` | `Hips` | Pelvis root |
| `2` | `Spine` | Mid-torso / **`stomach` Stab weak-point socket (`2`)** |
| `3` | `Chest` | Upper sternum / **`chest` Stab weak-point socket (`3`)** |
| `4` | `Neck` | Neck base |
| **`5`** | **`Head`** | **Helmet attachment (`attachEquipment("helmet", helmInst)`) & `head` Stab socket (`5`)** |
| `6..9` | `Clavicle.L`, `UpperArm.L`, `ForeArm.L`, `Hand.L` | Left arm (**`6` = `left_shoulder` Stab socket**) |
| **`10`** | **`ShieldMount.L`** | **Shield / Offhand blade attachment (`attachEquipment("shield", shdInst)`)** |
| `11..14` | `Clavicle.R`, `UpperArm.R`, `ForeArm.R`, `Hand.R` | Right sword arm (**`12` = `right_rib` Stab socket**) |
| **`15`** | **`WeaponMount.R`** | **Primary Sword/Weapon attachment (`attachEquipment("weapon", wpnInst)`) & `getWeaponBladeSegmentWorld(bladeLength)`** |
| `16..19` | `Thigh.L`, `Shin.L`, `Foot.L`, `Toe.L` | Left leg (**`17` = `left_knee` Stab socket**) |
| `20..23` | `Thigh.R`, `Shin.R`, `Foot.R`, `Toe.R` | Right leg |

---

## 3. Crash-Free `.glb` Turnaround & Shop-Icon CLI (`tools/render_glb_preview.py`)

Every Wave 2B `.glb` builder MUST visually inspect its generated models using `tools/render_glb_preview.py` + `read_file` (**always outputting inside `build/previews/`, NEVER `/tmp/`**):

```bash
# 1. Render 1024x1024 (2x2 SSAA) 4-view PBR turnaround sheet:
.venv/bin/python tools/render_glb_preview.py \
  public/assets/models/equipment/wpn_43.glb \
  -o build/previews/wpn_43_v1.png

# 2. Render 4-pose skeletal animation verification strip:
.venv/bin/python tools/render_glb_preview.py \
  public/assets/models/equipment/siris_arm_06.glb \
  --anim Slash_L2R --times 0.0,0.15,0.30,0.45 \
  -o build/previews/siris_slash_strip.png

# 3. Render 256x256 transparent RGBA shop icon (.webp):
.venv/bin/python tools/render_glb_preview.py \
  public/assets/models/equipment/wpn_43.glb \
  --icon public/assets/ui/icons/wpn_43.webp --size 256 --yaw 34 --pitch 18
```

---

## 4. ES2024 WebGL2 Engine API (`public/js/engine/`)

### 4.1 `InfinityBladeRenderer` (`public/js/engine/renderer_pbr.js`)
```js
import { InfinityBladeRenderer } from "./engine/renderer_pbr.js";
import { CAMERA_STATES } from "./engine/camera_rails.js";

const renderer = new InfinityBladeRenderer(canvas, { maxDpr: 2.0 });
renderer.setZoneByNode("NODE_11"); // Automatically applies ZONE_C palette, bloom & cubemap

// Load & spawn rigged character + modular equipment
const sirisAsset = await renderer.loadGLBAsset("assets/models/equipment/siris_arm_01.glb");
const swordAsset = await renderer.loadGLBAsset("assets/models/equipment/wpn_43.glb");
const shieldAsset = await renderer.loadGLBAsset("assets/models/equipment/shd_01.glb");
const helmAsset = await renderer.loadGLBAsset("assets/models/equipment/hlm_01.glb");

const siris = renderer.spawnInstance(sirisAsset);
const sword = new GLTFInstance(swordAsset);
const shield = new GLTFInstance(shieldAsset);
const helm = new GLTFInstance(helmAsset);

siris.attachEquipment("weapon", sword);
siris.attachEquipment("shield", shield);
siris.attachEquipment("helmet", helm);
siris.playAnimation("Idle_Combat", { loop: true, speed: 1.0 });

// Hologram modes for Ending: Break ('FLOOR_GLOW') & Ending: The Root ('COAST_LIGHT')
renderer.hologramMode = null; // or "FLOOR_GLOW" | "COAST_LIGHT"

// Per-frame render loop (returns { worldTimeScale, hitstopActive } from camera hitstop/slow-mo!)
const { worldTimeScale, hitstopActive } = renderer.renderFrame(rawDt);
```

### 4.2 `CameraChoreographer` (`renderer.camera`, `public/js/engine/camera_rails.js`)
- `renderer.camera.setCombatAnchors(playerPos, titanPos, { rigClass, titanScale })`: Automatically switches neutral FOV between `44°` (`RIG_A/B/C`) and `50°` (`RIG_D_GIANT` / `RIG_E_MECH`).
- `renderer.camera.setState(CAMERA_STATES.PARRY_BREAK, { focusPoint, shieldDrain, shieldBroken, comboHit, isFinisher })`: Drives spring-damped (`ζ=0.78, ω=14`) camera framing, Dutch roll (`±5.5°` dodge, `-8°` shield break), `50ms` (`Parry!`) / `90ms` (`Parry Break!!`) hitstop freeze, `0.30x` finisher slow-mo, `0.12x` `MagicRuneCanvas` slow-mo, and `0.35x` `FinishingBonusPhase`.
- `renderer.camera.setExplorationSpline(eyePoints, lookPoints)` + `renderer.camera.panExploration(dYawDeg, dPitchDeg)` (`±35°` yaw, `±20°` pitch).
- `renderer.camera.projectToViewport(worldPos, cssWidth, cssHeight)` -> `{ x, y, ndcZ, visible }` (for HUD `Stab!` reticles & Lantern diegetic circles).
- `renderer.camera.pickRay(screenX, screenY, cssWidth, cssHeight)` + `intersectRaySphere(origin, dir, center, radius)` (for 3D Chests, Gold Bags, Potions & Tide Door).

### 4.3 `SlashTrailAndParticleSystem` (`renderer.vfx`, `public/js/engine/vfx_trails.js`)
- `const [base, tip] = siris.getWeaponBladeSegmentWorld(1.25);`
- `renderer.vfx.pushBladeSample("player_sword", base, tip, renderer.elapsedTime, paletteKey);`
  - Supported `paletteKey` values: `"physical"` (`#FF5A1F` default Ebbsworn red-orange), `"infinity"` (`#00D8FF` *Ebbsworn*), `"fire"`, `"ice"`, `"shock"`, `"poison"`, `"light"`, `"dark"`, `"drain"`, `"rainbow"` (*Fid and Needle* / *Bladder Buoy*).
- `renderer.vfx.spawnParrySparks(contactWorldPos, normalVec, 36);` + `renderer.triggerContactFlash(contactWorldPos);`
- `renderer.vfx.spawnBloodAndArmorHit(hitWorldPos, slashDirVec, multiplierTier);`
- `renderer.vfx.spawnShieldShatter(shieldWorldPos);`
- `renderer.vfx.spawnElementalBurst(targetWorldPos, elementKey);`
