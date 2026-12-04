# Character pipeline contract

What a character `.glb` must contain to drop into Ebbsworn. Everything here was read out of the loader
(`public/js/engine/gltf_loader.js`), the renderer (`public/js/engine/renderer_pbr.js`) and the combat code
(`public/js/main.js`, `public/js/combat/combat_fsm.js`, `public/js/combat/gestures.js`,
`public/js/game/animation_manifest.js`). The checker enforces it:

```
node tools/character_contract/check_character_glb.mjs <file.glb> [more.glb ...] [--role foe|hero] [--json]
```

It parses the file with the game's own loader, prints `PASS` / `FAIL` with every error and warning, and exits 1
on any error. All 28 shipped fighters and all 9 hero bodies pass it (`tests/test_character_contract.mjs`).

## 1. The three rules that matter most

1. **Use the 59-bone skeleton by name** (section 3). The engine finds bones by name, never by index.
2. **Embed every clip the character needs, under the exact names in section 6.** The shared clip library is
   not a fallback for a character that embeds some clips (section 6.1).
3. **If the skin is weighted to the arm twist bones, declare it** in `asset.extras.skinFixups` (section 4).
   The engine then drives those bones itself. If the declaration is missing they stay at rest and the
   shoulder and wrist skin will not follow the arm.

## 2. File, scene and scale

| Item | Requirement |
|---|---|
| Format | Binary glTF 2.0 (`.glb`), one file per character, textures embedded as buffer views |
| Scene | One root (`Armature`) holding the skinned mesh node and the `root` bone. One skin, one mesh |
| Units | Metres. Size is baked into the mesh and the bones. No node scale other than 1 |
| Up / forward | +Y up, facing **+Z**, so `hand_l` is on +X in the bind pose |
| Origin | Feet on y = 0 (within 5 cm), centred on x = z = 0 |
| Bind pose | Relaxed A-pose, as in the shipped rigs |
| Height | Whatever the character is: shipped fighters run 1.6 m to 4.5 m. The game spawns every actor at scale 1.0 |
| Vertices | Shipped bodies are 20k to 26k vertices in one primitive; the new cast is 11k to 14k |
| Vertex attributes | `POSITION`, `NORMAL`, `TEXCOORD_0`, `JOINTS_0`, `WEIGHTS_0`; `TANGENT` if present (else flat tangents are generated) |
| Skinning | Linear blend, 4 influences per vertex (`JOINTS_1` is not read), at most 128 joints, joint indices below 256 |

Where files go:

| Role | Path | Registered in |
|---|---|---|
| Fighter | `public/assets/models/characters/foe_NN.glb` | `modelPath` of the fighter's entry in `public/js/data/enemies_db.js` |
| Hero body (one per armour, fallback) | `public/assets/models/equipment/hero_arm_NN.glb` | the equipped armour item's `modelPath`, else `hero_<armour id>.glb` |
| Hero cast body (default) | `public/assets/models/characters/cast/<cast>.glb` | `public/js/data/hero_body.js` (`?hero=0` = per-armour bodies); armour keeps its stats, no helmet item on her head |
| Fighter cast body (default) | `public/assets/models/characters/cast/<cast>.glb` | `castModelPath` of the `enemies_db.js` entry (`?cast=0` = `modelPath`) |
| Shared clip library | `public/assets/models/characters/forge_shared_clips.glb` | loaded by the renderer |

An `enemies_db.js` entry also carries `rigClass` (`RIG_A_KNIGHT`, `RIG_B_BRUTE`, `RIG_C_DUAL`, `RIG_D_GIANT`,
`RIG_E_MECH`) and `scale`. `rigClass` picks the duel distance (2.32 m; 2.52 m for brutes; 2.75 m for giants and
mechs), the camera framing and the rig-specific clip names in section 6.4. `scale` is used for the camera and the
hurtbox only; it does not resize the model, so author the mesh at its final size. Existing entries for
reference: 1.00 for a 1.88 m body, 1.26 for 2.55 m, 2.20 for 4.54 m.

After adding or replacing a file, rebuild the device asset pack index:

```
python3 tools/build_asset_manifest.py
```

Replacing `foe_NN.glb` in place needs no other change. A new fighter id needs a new `enemies_db.js` entry.

## 3. Skeleton

59 joints, UE5-style names. The 21 **core** bones are looked up by name by the retargeter, the sockets, the
hurtbox and the stab targets; a missing one is an error. The other 38 are fingers, toes and twist helpers; a
missing one is a warning and clips keyed to it are skipped. Extra joints are allowed up to 128 in total
(one shipped fighter has 64).

```
root
└─ pelvis
   ├─ spine_01 ─ spine_02 ─ spine_03
   │                         ├─ neck_01 ─ head
   │                         ├─ clavicle_l ─ upperarm_l ─┬─ lowerarm_l ─┬─ hand_l ─ (fingers)
   │                         │                           │              └─ lowerarm_twist_01_l
   │                         │                           └─ upperarm_twist_01_l
   │                         └─ clavicle_r ─ upperarm_r ─ ... (mirror)
   ├─ thigh_l ─┬─ calf_l ─ foot_l ─ ball_l
   │           └─ thigh_twist_01_l
   └─ thigh_r ─ ... (mirror)
```

Core (21): `root`, `pelvis`, `spine_01`, `spine_02`, `spine_03`, `neck_01`, `head`, `clavicle_l`, `upperarm_l`,
`lowerarm_l`, `hand_l`, `thigh_l`, `calf_l`, `foot_l`, `clavicle_r`, `upperarm_r`, `lowerarm_r`, `hand_r`,
`thigh_r`, `calf_r`, `foot_r`.

Secondary (38): `thumb_01_l`, `thumb_02_l`, `thumb_03_l`, `index_01_l`, `index_02_l`, `index_03_l`, `middle_01_l`,
`middle_02_l`, `middle_03_l`, `ring_01_l`, `ring_02_l`, `ring_03_l`, `pinky_01_l`, `pinky_02_l`, `pinky_03_l`,
`lowerarm_twist_01_l`, `upperarm_twist_01_l`, `ball_l`, `thigh_twist_01_l`, and the same with `_r`:
`thumb_01_r`, `thumb_02_r`, `thumb_03_r`, `index_01_r`, `index_02_r`, `index_03_r`, `middle_01_r`, `middle_02_r`,
`middle_03_r`, `ring_01_r`, `ring_02_r`, `ring_03_r`, `pinky_01_r`, `pinky_02_r`, `pinky_03_r`,
`lowerarm_twist_01_r`, `upperarm_twist_01_r`, `ball_r`, `thigh_twist_01_r`.

Parenting the checker enforces: `pelvis` under `root`; the spine chain; `upperarm` under `clavicle`; `lowerarm`
under `upperarm`; `hand` under `lowerarm`; `calf` under `thigh`; `foot` under `calf`; each arm twist bone under
the bone it helps (`upperarm_twist_01_*` under `upperarm_*`, `lowerarm_twist_01_*` under `lowerarm_*`).

Bones run along their local +Y towards the child. The engine does not depend on that, but the twist drive
takes the limb axis from the child's rest translation, so the child must not sit at the parent's origin.

The legacy `BONE_INDEX` table in the loader (24 entries) is only a last-resort index used when a name and all
its aliases are missing. It is never reached on a rig that follows this document.

## 4. Twist bones

Two layouts are accepted.

**A. Unweighted twist bones (all shipped rigs).** No vertex is weighted to any `*_twist_*` joint. Clips may key
those bones or not; it has no visible effect. Nothing to declare.

**B. Weighted arm twist bones (the new cast, `tools/forge_v4/skin_fixups.py`).** Shoulder-side skin is weighted
to `upperarm_twist_01_*` and wrist-side skin to `lowerarm_twist_01_*`. The file must say so:

```json
"asset": { "version": "2.0", "extras": { "skinFixups": {
  "version": 1,
  "upperarm_twist": "counter",    "upperarm_twist_frac": 0.5,
  "lowerarm_twist": "with_wrist", "lowerarm_twist_frac": 0.75,
  "blend": "linear"
} } }
```

For such a rig the engine computes the four arm twist bones for every clip, embedded or retargeted, when the
clip is loaded (`driveTwistBoneChannels` in the loader), and writes them as ordinary rotation keys on the
driver's key times. Skinning stays linear blend; there is no per-frame cost.

- `upperarm_twist_01_s` = twist(upper-arm axis, −`upperarm_twist_frac` × θ) × rest, where θ is the twist of
  `upperarm_s` about its own axis relative to its rest rotation (swing-twist decomposition of
  rest⁻¹ × local). The axis is the direction to `lowerarm_s`.
- `lowerarm_twist_01_s` = twist(forearm axis, +`lowerarm_twist_frac` × φ) × rest, where φ is the twist of
  `hand_s` about the forearm axis relative to its rest rotation (local × rest⁻¹). The axis is the direction to
  `hand_s`.
- The angle is unwrapped along the clip, so a wrist turning past 180° does not flip.

This is the same rule `tools/forge_v4/retarget.py` (`drive_twist_bones`) bakes; on the v5 animated files the
engine's result matches the baked keys to 0.04°. Keys a file carries on those four bones are therefore
overwritten, not trusted. Only the values `"counter"`, `"with_wrist"` and `"linear"` are implemented; the checker
rejects anything else. `thigh_twist_01_*` is not driven; leave it unweighted.

A skin weighted to twist bones **without** `skinFixups` is an error in the checker.

## 5. Sockets and materials

### 5.1 Sockets

Five empty nodes, not in the skin's joint list. Equipment follows the socket's world transform, so the socket's
own rest transform is the grip.

| Socket | Parent | Carries | Fallback when the node is missing |
|---|---|---|---|
| `WeaponMountR` | `hand_r` | main weapon | `hand_r`, no grip offset |
| `OffhandMountL` | `hand_l` | off-hand weapon (dual rigs) | `ShieldMountL`, then `hand_l` |
| `ShieldMountL` | `lowerarm_l` | shield | `lowerarm_l`, then `hand_l` |
| `HeadMount` | `head` | helmet | `head` |
| `ChestMount` | `spine_03` | chest piece, stab target | `spine_03` |

Weapon axis: the blade runs along the socket's local **+Y**, starting 4 cm up from the socket origin
(`getWeaponBladeSegmentWorld`). Hit tests, trails and the clash point all use that segment. A body with a weapon
declaration (5.3) uses the declared segment instead, and an attached weapon item is laid along it. Reference rest
transforms from the shipped rigs, which the new cast already copies:

| Socket | translation (m) | rotation (x, y, z, w) |
|---|---|---|
| `WeaponMountR` | −0.082, 0.113, 0.012 | 0.166, 0.225, 0.571, 0.772 |
| `OffhandMountL` | 0.064, 0.124, 0.042 | 0.506, 0.736, 0.255, 0.371 |
| `ShieldMountL` | −0.041, 0.370, 0.064 | −0.095, 0.373, 0.837, −0.389 |
| `HeadMount` | 0, −0.019, 0.015 | identity |
| `ChestMount` | −0.001, 0.039, 0.004 | 0.046, 0, 0.007, 0.999 |

Stab targets resolve by bone name: head → `head`, chest → `spine_03`, left shoulder → `upperarm_l`, right rib →
`spine_02`, stomach → `pelvis`, left knee → `calf_l`. The hurtbox is the bounding box of all joints except
fingers and sockets.

### 5.3 Weapon declaration (`asset.extras.weapons`)

A body declares the weapon its clips were animated with, as a segment in the local frame of the hand bone. Trails,
the foe blade glint, the parry-direction telegraph and the clash point read this segment; no weapon mesh is needed for
any of them.

```json
"asset": { "extras": { "weapons": {
  "version": 1,
  "mesh": "item",            // "item": no weapon geometry in the body; "baked": the weapon is part of the body mesh
  "disarm": "drop",          // "drop": a disarm removes / swaps the item; "stagger": the fighter reels, nothing drops
  "source": "gaffman_cast_animated.weapons.json",
  "segments": [
    { "slot": "weapon",  "bone": "hand_r", "base": [0.015, 0.114, 0.277], "tip": [0.66, 0.11, 1.44],
      "radius": 0.022, "kind": "spear", "name": "spear_shaft" }
  ]
} } }
```

| Field | Meaning |
|---|---|
| `segments[].slot` | `weapon` (main hand) or `offhand` (dual rigs) |
| `segments[].bone` | the bone the weapon is rigid to, normally `hand_r` / `hand_l` |
| `base`, `tip` | metres, in that bone's local (rest) frame; the blade runs base -> tip, 0.1 to 4 m long |
| `mesh` | `item`: the game attaches the fighter's `enemies_db` weapon item (the hero's equipped weapon) and lays its +Y along the segment with its origin on the segment's axis nearest the socket (`computeDeclaredWeaponGrip`). `baked`: nothing is attached; the body counts as armed (`hasWeaponSegment`) and the segment is the blade. |
| `shield` (optional) | the shield plane the clips were made around: `{ bone, center, normal, up, width, height }` in that forearm bone's local frame (normal = the face, looking away from the bone). A shield item attached to the shield socket is placed with its origin on `center`, its +Z along `normal` and its +Y along `up` (`computeDeclaredShieldGrip`); stowed elsewhere (the back) it keeps the old placement. `install_character.py` fits it to the forge's `kind: "shield"` plate capsules. |
| `disarm` | `drop` (default for `item`): giant disarm stages swap / remove the item as for the shipped rigs. `stagger` (default for `baked`): the fighter plays `Dizzy_Stun_Open` / `Shield_Break_Stagger`, nothing drops, it stays armed (`_presentBodyWeaponDisarm`). |

Engine API (`gltf_loader.js`): `parsed.weaponDecl`, `getDeclaredWeaponSegment(slot)`, `getDeclaredWeaponSegmentWorld(slot)`,
`hasWeaponSegment(slot)`, `getWeaponPresentation()`; `getWeaponBladeSegmentWorld()` uses the attached item when there is
one, else the declared segment, else the socket's +Y. `main.js` gates trails and telegraphs on `actorHoldsWeapon`.

`install_character.py` writes the declaration from the forge's `<animated stem>.weapons.json` (the capsules
`tools/forge_v4/weapon_proxies.py` swept for the clearance gate, already in hand-local coordinates): per hand, the longest
`kind: "weapon"` capsule gives `base`, the farthest point of that hand's weapon capsules (the butt behind the grip excluded)
gives `tip`. Without capsules it falls back to the socket's +Y from 4 cm up, as long as the character spec's weapon
(`tools/forge_v4/character_specs/<id>.json`, else 1 m). `--weapon-mesh item|baked` and `--disarm` set the two modes
(per character in `cast_manifest.json`). Every forge_v4 animated file so far has **no** weapon geometry (the forge's
weapons are preview proxies), so all cast entries are `item`. The checker rejects a malformed declaration and warns when a
new-contract rig has none.

### 5.4 Materials and textures

- One material, glTF metallic-roughness. The loader reads `baseColorTexture`, `metallicRoughnessTexture`
  (G = roughness, B = metallic), `normalTexture`, `emissiveTexture`, the factors and `doubleSided`.
  A separate `occlusionTexture` is not read; pack occlusion into R of the metallic-roughness image if wanted.
- Images embedded in the `.glb`. Shipped bodies use WebP (about 3 MiB per file with 60 clips); PNG also loads
  but is larger (a new-cast body is 4 to 9 MiB with 8 clips).
- The renderer upgrades materials by name. Substrings it recognises in the material or file name:
  `leather`, `cloth`, `banner`, `burlap`, `wood`, `bark` (cloth / leather response when metallic < 0.28);
  `steel`, `iron`, `plate`, `damascene`, `hero_arm_`, `wpn_`, `hlm_`, `shd_` (forged metal when metallic ≥ 0.6).
  A name with none of these gets the plain PBR path, which is correct for a baked full-body texture.
- Opaque only. Hair cards and other alpha-blended pieces are not supported on characters.

## 6. Animation clips

### 6.1 How a clip request is answered

1. If the model embeds a clip with the requested name, that plays.
2. If not, and the model embeds more than one clip, an embedded clip **of the same family** stands in
   (`playBestClip` in `main.js`): any slash, heavy or combo request → `Slash_L2R`, else `Slash_U2D`, else
   `Idle_Combat`; block → `Block_Idle`, else `Idle_Combat`; hit reaction → `Hit_React`; stagger / dizzy →
   `Dizzy_Stun_Open`, else `Hit_React`; taunt → `Intro_Taunt`; death → `Death_Collapse`; anything else →
   `Idle_Combat`.
3. Otherwise the loader's alias chain (`CLIP_FALLBACK_ALIASES`), then the model's first clip.

The shared library `forge_shared_clips.glb` is bound at spawn only to a model that embeds **no** clip. Even
then, once two clips have been fetched from it, step 2 answers later requests with those. A character with
only some of the slashes therefore telegraphs the wrong direction, and the 8-way parry reads wrongly. **Embed the
full list.** The checker reports each required clip that would be substituted.

**New-contract rigs** (those that declare `asset.extras.skinFixups`) use a stricter order, so a missing clip plays
the right move instead of a wrong-direction stand-in:

1. an embedded clip with one of the requested names (or its `_Diag_` / plain twin);
2. otherwise the shared library's clip with exactly one of those names, retargeted with the twist bones driven
   (`GLTFInstance.resolveContractClipName`; the renderer binds the library to these rigs even when they embed clips);
3. only then the same-family stand-ins of step 2 above, then the alias chain.

Rigs without `skinFixups` (every shipped model) keep the order above unchanged (`tests/test_clip_fallback_contract.mjs`).
The checker still requires the full list embedded: the library's clips were authored on another body.

Lookups also accept the `Slash_Diag_*` spelling for the four diagonals; embed the plain names.

### 6.2 Clip format

- Names exactly as below, case-sensitive.
- Rotation keys on bones; translation keys on `pelvis` only. No scale keys. The game places and turns the actor
  itself: no root motion, keep `root` unkeyed, keep the feet near where they start.
- `LINEAR` samplers.
- One-shots return to the idle on their own when they end. A clip whose name contains `Death` holds its last
  frame. Loops (`Idle_*`, `Block_Idle`, `Walk_Exploration`, `Clash_Strain_Loop`) must loop cleanly.
- First and last frame of a one-shot should be close to `Idle_Combat`; the cross-fade is 0.12 s.
- Fingers: key them or leave them; unkeyed bones stay in the bind pose.

### 6.3 Required clips

Attack directions. The clip name is in the character's own frame (`L2R` = the blade travels from the
character's left to its right). The hero plays them for the player's swipe; a fighter plays them for the swing
the player has to parry.

| Clip | Hero: swipe direction | Fighter: swing key in the combat data |
|---|---|---|
| `Slash_L2R` | Right | `L` |
| `Slash_R2L` | Left | `R` |
| `Slash_U2D` | Down | `D`, `CENTER` |
| `Slash_D2U` | Up | `U` |
| `Slash_UL2DR` | Down-Right | `DL` |
| `Slash_UR2DL` | Down-Left | `DR` |
| `Slash_DL2UR` | Up-Right | `UL` |
| `Slash_DR2UL` | Up-Left | `UR` |

Strike timing. The game scales playback so the contact frame lands on the hit; put the contact where the table
says, as a fraction of the clip length. Fighter attack clips should be longer than 0.8 s (shorter ones are
treated as apex 0.60, wind-up 0.30).

| Clip | Wind-up held until | Contact at | Follow-through pose held to |
|---|---|---|---|
| the eight `Slash_*` | 0.289 | 0.436 | 0.672 |
| `Combo_Finish_Heavy` | 0.400 | 0.580 | 0.740 |
| `Combo_Finish_Huge` / `_Mega` / `_Ultra` | 0.195 / 0.380 / 0.600 | 0.350 / 0.550 / 0.792 | 0.572 / 0.699 / 0.840 |
| `Stab_Thrust` | 0.280 | 0.450 | 0.641 |
| `Parry_Counter_Slash` | 0.340 | 0.520 | 0.740 |
| anything not in `STRIKE_CLIP_APEX_SPECS` | 0.260 | 0.420 | |

Every fighter and the hero:

| Role | Clip |
|---|---|
| Combat idle (loop) | `Idle_Combat` |
| Eight attack directions | `Slash_L2R`, `Slash_R2L`, `Slash_U2D`, `Slash_D2U`, `Slash_UL2DR`, `Slash_UR2DL`, `Slash_DL2UR`, `Slash_DR2UL` |
| Heavy finisher | `Combo_Finish_Heavy` |
| Guard held (loop) | `Block_Idle` |
| Blow lands on the guard | `Block_Impact` |
| Hit | `Hit_React` |
| Death (holds last frame) | `Death_Collapse` |
| Taunt / entrance | `Intro_Taunt` |

Fighter, additionally:

| Role | Clip |
|---|---|
| Staggered open after being parried | `Dizzy_Stun_Open` |
| Step back out of range | `Stepback_Retreat` |

Hero, additionally:

| Role | Clip |
|---|---|
| Out-of-combat idle, walk, store pose | `Idle_Exploration`, `Walk_Exploration`, `Idle_Store_Portrait` |
| Dodges | `Dodge_Left`, `Dodge_Right` |
| Parry (generic) | `Parry_Deflect` |
| Guard broken | `Shield_Break_Stagger` |
| Stab, super, magic | `Stab_Thrust`, `Super_Activation`, `Magic_Cast_Rune` |

### 6.4 Recommended clips

Asked for first where they apply; without them the family stand-in of 6.1 plays.

| Role | Clips |
|---|---|
| Hero parry by swipe direction (R, UR, U, UL, L, DL, D, DR) | `Parry_R`, `Parry_UR`, `Parry_U`, `Parry_UL`, `Parry_L`, `Parry_DL`, `Parry_D`, `Parry_DR`; then `Parry_Left` / `Parry_Right` |
| Hit reactions by side and weight | `Hit_React_Left`, `Hit_React_Right`, `Hit_React_Heavy`, `Hit_React_Light` |
| Light guard impact, parried-open | `Block_Impact_Light`, `Parry_Staggered_Open` |
| Riposte, finisher tiers, super | `Parry_Counter_Slash`, `Combo_Finish_Huge`, `Combo_Finish_Mega`, `Combo_Finish_Ultra`, `Super_Strike` |
| Blade lock (loop) | `Clash_Strain_Loop`, then `Blade_Clash_Loop` |
| Body attacks | `Attack_Shield_Bash`, `Attack_Kick_Roundhouse`, `Attack_Punch_Backhand` |
| Fighter dodge | `Dodge_Stepback` |
| Hero sheath | `Draw_Unsheathe`, `Sheathe_Stow` |
| Hero store | `Equip_Weapon_Flourish`, `Equip_Shield_Brace`, `Equip_Armor_Flex`, `Equip_Helm_Check`, `Equip_Ring_Check`, `Use_Potion_Drink` |
| Death by rig class | `Death_Collapse_Knight`, `_Brute`, `_Dual`, `_Giant`, `_Mech` (asked before `Death_Collapse`) |
| `RIG_C_DUAL` | `Dual_Cross_Scissor`, `Dual_Whirlwind`, `Dual_Flurry_L2R`, `Dual_Flurry_R2L` |
| `RIG_D_GIANT` | `Giant_Overhead_Smash`, `Giant_Pillar_Sweep`, `Giant_Foot_Stomp`, `Giant_Bear_Grab` |
| `RIG_E_MECH` | `Bellman_Hydraulic_Slam`, `Mech_Jet_Leap_Slam`, `Mech_Turret_Spin` |
| Named fighters | `foe_07`: `Keeper_Helio_Tempest`, `Keeper_Lens_Flurry`, `Keeper_Blade_Skyward`, `Intro_Taunt_Keeper`; `foe_08`: `Cantor_Mirror_Fury`; `foe_28`: `Intro_Taunt_Bellman`; `foe_25`: `Intro_Taunt_Windlass`; `foe_21`: `Intro_Taunt_Tallywife`; `foe_18`: `Intro_Taunt_Briner` |
| Any fighter's big moves | `Foe_Shield_Bash_Kick`, `Foe_Unblockable_Sky_Cleave` |
| Cutscene acting | `Cutscene_*` names used by `public/js/game/cutscene_director.js` |

The full fallback order for each of these is in `public/js/game/animation_manifest.js` and
`resolveFoeSwingAnimAndSpeed` in `main.js`.

### 6.5 Mapping from the current v5 clip set

The v5 animated files (`build/forge_v4/animated/*_v5_animated.glb`) carry eight clips each. Six already use
contract names (`Idle_Combat`, `Slash_U2D`, `Slash_R2L`, `Block_Impact`, `Hit_React`, `Death_Collapse`) plus
`Stab_Thrust` and `Shield_Break_Stagger`. Still to produce for a fighter: `Slash_L2R`, `Slash_D2U`, `Slash_UL2DR`,
`Slash_UR2DL`, `Slash_DL2UR`, `Slash_DR2UL`, `Combo_Finish_Heavy`, `Block_Idle`, `Intro_Taunt`, `Dizzy_Stun_Open`,
`Stepback_Retreat`. Files with free-form names (`Hook_Pull_Swing`, `Maul_Overhead_Smash`, `Overhead_Cleave`, ...)
need renaming to the role they fill; a signature move can go in under the fighter's rig-class or big-move name
from 6.4.

## 7. Before handing a character over

**Whole cast, re-runnable:** `python3 tools/character_contract/install_cast.py [--dry-run] [--only <cast>]` finds every
candidate for each `cast_manifest.json` entry in `build/forge_v4/animated/` and installs the best that passes:
`<cast>_cast_animated` > `*_on_<cast>_rigged_skinfix_animated` > `*_on_<cast>_rigged_animated` > `<cast>_v5_animated`
(stand-in rig), honouring `build/ebbsworn_cast/STATUS.json` (`accepted: false` skips a real mesh), newest first. It prints
the choice and the reason per character and writes `build/character_install/cast_table.{json,md}`. Size target: 10 MiB for
a real cast mesh (its 2048 colour / normal maps are kept; `--downscale-to-budget` exists but is off), 3.5 MiB for a
stand-in, each +10%. Cast bodies are on-demand media (`asset_manifest.json` `onDemand`), not in the precached pack; the
old models stay precached as the offline fallback. Role `foe` sets `castModelPath` (default on, `?cast=0` = old model);
role `hero` with target `hero` writes `public/js/data/hero_body.js` (default on, `?hero=0` = per-armour bodies). The
installed file records `asset.extras.castBody` (`kind: real|standin`, `source`).

`python3 tools/character_contract/install_character.py <animated.glb> [--target foe_NN|hero_arm_NN|hero] [--dry-run]` does
steps 1 and 2 below in one go: it re-encodes embedded PNGs as WebP (colour maps lossy at luma PSNR >= 42 dB, data
maps near-lossless), runs the checker, and copies the file into `public/` only if the checker passes, the target has
an `enemies_db.js` / `items_db.js` entry and the file is within 10% of 3.5 MiB. Crops and `report.json` go to
`build/character_install/<name>/`.

1. `node tools/character_contract/check_character_glb.mjs <file> --role foe` (or `--role hero`) prints `PASS`.
2. Copy to the path in section 2, add or update the `enemies_db.js` entry, run `python3 tools/build_asset_manifest.py`.
3. Run the test suite.

Twist-weight assertions in the suite follow the declaration: `tests/test_neural_bone_weights_v44.mjs`,
`tests/test_full_loop_multimodal_critic_v44.mjs` and `tools/qa/full_loop_multimodal_critic.py` require zero twist
weight only for rigs without `skinFixups`. A rig that declares it must weight at least one arm twist bone (all four
must be joints), use only the implemented values, and leave `thigh_twist_01_*` unweighted (`auditTwistWeights` in
the checker, `audit_twist_weights` in the critic). The loader reports `twistDriven` and does not count driven
weight as a `twistRestIntegrity` fault.
