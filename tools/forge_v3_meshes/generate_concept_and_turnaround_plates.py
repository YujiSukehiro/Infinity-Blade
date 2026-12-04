#!/usr/bin/env python3
"""
v47 Neural Concept, Veo 3.1 Ingredient & Orthographic Studio Turnaround Generator
(`tools/forge_v3_meshes/generate_concept_and_turnaround_plates.py`)

Uses locally cached `black-forest-labs/FLUX.2-klein-base-4B`, `black-forest-labs/FLUX.2-klein-4B`,
and `ZhengPeng7/BiRefNet` (100% offline from `~/.cache/huggingface/hub` on Apple Metal MPS) to:
  1. Generate 6 photorealistic 16:9 *Elden Ring × Demon's Souls Remake* reference Ingredient PNGs
     (`ref_ausar.png`, `ref_siris.png`, `ref_raidriar.png`, `ref_dark_knight.png`,
      `ref_throne_room.png`, `ref_river_bridge.png`) and stage copies directly into
     `/Users/connor/.gemini/antigravity/brain/873ab0f2-b11a-4a22-a6f7-42e89e9b0f73/browser_sandbox/uploads/`.
  2. Generate isolated neutral-studio orthographic front/back/relief turnaround plates (`1024x1024`)
     and alpha-matte them via `ZhengPeng7/BiRefNet` for high-poly neural 3D sculpting & baking.
"""
from __future__ import annotations

import argparse
import gc
import glob
import json
import os
import shutil
import sys
import time
from pathlib import Path
from typing import Dict, List

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

import numpy as np
import torch
from PIL import Image, ImageFilter

WORKSPACE = Path(__file__).resolve().parents[2]
HF_HUB = Path(os.environ.get("HF_HUB_CACHE", str(Path.home() / ".cache" / "huggingface" / "hub")))
PLATES_DIR = WORKSPACE / "build" / "v47_forge_plates"
INGREDIENTS_OUT_DIR = PLATES_DIR / "ingredients"
TURNAROUNDS_OUT_DIR = PLATES_DIR / "turnarounds"
COORDINATOR_UPLOADS_DIR = Path(
    "/Users/connor/.gemini/antigravity/brain/873ab0f2-b11a-4a22-a6f7-42e89e9b0f73/browser_sandbox/uploads"
)


def latest_snapshot(repo_folder: str) -> Path:
    snaps = sorted(glob.glob(str(HF_HUB / repo_folder / "snapshots" / "*")))
    if not snaps:
        raise FileNotFoundError(f"Missing cached snapshot for {repo_folder} under {HF_HUB}")
    return Path(snaps[-1])


INGREDIENT_SPECS: List[Dict] = [
    {
        "filename": "ref_ausar.png",
        "seed": 4701,
        "prompt": (
            "Cinematic 16:9 photorealistic dark fantasy film still in the style of Demon's Souls PS5 Remake "
            "and Elden Ring, medium shot of Ausar the fallen Ancestor warrior-king wearing ornate battle-scarred "
            "dark silver-steel and tarnished bronze fluted Gothic Adamant plate armor with a fierce horned samurai-knight "
            "crest visor helm, intricate acid-etched filigree, dents and scratches on real forged metal, gripping a "
            "jagged dark-steel saw-backed broadsword and emblazoned iron heater shield, standing defiant inside a "
            "vaulted stone Gothic throne room with warm torchlight and golden storm-light shafts, 85mm cinema lens, "
            "shallow depth of field, ultra-detailed micro-surface metal wear, zero cartoon, zero text"
        ),
    },
    {
        "filename": "ref_siris.png",
        "seed": 4702,
        "prompt": (
            "Cinematic 16:9 photorealistic dark fantasy film still in the style of Demon's Souls PS5 Remake "
            "and Elden Ring, medium heroic shot of Siris, a young medieval knight scion wearing weathered forged "
            "gunmetal-iron breastplate and articulated gothic pauldrons over dark riveted leather brigandine with "
            "aged bronze trim and an iconic fluted steel close-helm with a narrow horizontal visor slit and brass "
            "brow band, holding a forged steel broadsword with central fuller groove and an iron-rimmed weathered oak "
            "round shield, standing on a misty ancient stone arch bridge before a towering dark stone citadel, "
            "overcast mountain light, 50mm cinema prime lens, ultra-realistic metal and leather textures, zero text"
        ),
    },
    {
        "filename": "ref_raidriar.png",
        "seed": 4703,
        "prompt": (
            "Cinematic 16:9 photorealistic dark fantasy film still in the style of Demon's Souls PS5 Remake "
            "and Elden Ring, imposing low-angle medium shot of Raidriar the immortal God King, tall aristocratic "
            "sovereign clad in masterwork brushed platinum-silver and royal gold-filigree Gothic plate armor with "
            "layered fluted pauldrons and a regal crown-helm of swept golden solar spires over a stern silver mask "
            "visor, holding the legendary Dead Reckoning—a bifurcated twin-pronged platinum relic greatsword with "
            "glowing cyan rune channels along its split fuller—inside a monumental black-obsidian Gothic throne room "
            "with golden storm clouds behind a giant stone halo arch, dramatic chiaroscuro rim lighting, 8k photorealism, zero text"
        ),
    },
    {
        "filename": "ref_dark_knight.png",
        "seed": 4704,
        "prompt": (
            "Cinematic 16:9 photorealistic dark fantasy film still in the style of Demon's Souls PS5 Remake "
            "and Elden Ring, intimidating medium full shot of The Dark Knight champion clad in heavy blackened-obsidian "
            "fluted Gothic plate armor with sharp layered spaulders, engraved dark steel cuirass, battle-worn scratches, "
            "and a menacing black steel close-helm crowned with two swept curved obsidian demon horns and a faint "
            "smoldering ember glow inside the narrow eye-slit, wielding a dark forged greatsword and iron shield on "
            "wet chiselled flagstone floor lit by flickering wrought-iron fire braziers, ultra-realistic dark metal reflections, zero text"
        ),
    },
    {
        "filename": "ref_throne_room.png",
        "seed": 4705,
        "prompt": (
            "Cinematic 16:9 photorealistic dark fantasy environment wide shot in the style of Demon's Souls PS5 Remake "
            "and Elden Ring, monumental open-air Gothic Citadel Throne Room high above golden storm clouds, featuring "
            "a colossal carved black-obsidian monolithic Throne on a stepped stone dais framed by a giant circular "
            "weathered stone halo arch and jagged gothic spires, eroded carved stone gargoyle piers, towering ribbed "
            "stone colonnades, crimson tattered banners, flickering wrought-iron fire braziers casting warm orange "
            "reflections across damp chiselled limestone flagstones, empty arena with no people, architectural photography, 24mm lens, zero text"
        ),
    },
    {
        "filename": "ref_river_bridge.png",
        "seed": 4706,
        "prompt": (
            "Cinematic 16:9 photorealistic dark fantasy environment wide shot in the style of Demon's Souls PS5 Remake "
            "and Elden Ring, ancient weathered mossy stone arch bridge with chipped carved stone parapets and eroded "
            "pilasters spanning a misty rushing mountain river gorge, gnarled dead cliffside trees and jagged wet slate "
            "boulders on the banks, leading directly toward the colossal looming stone curtain walls and iron portcullis "
            "gatehouse of Lantimor dark medieval castle under brooding silver-blue storm clouds, wet uneven flagstones, "
            "empty scene with no people, 24mm cinema lens, ultra-detailed stone masonry, zero text"
        ),
    },
]


TURNAROUND_SPECS: List[Dict] = [
    # Hero Characters / Armors (orthographic studio plates on uniform #808080 neutral background)
    {
        "id": "siris_arm_01",
        "seed": 4801,
        "prompt": (
            "Orthographic front-facing 3D character asset turnaround sheet of a medieval dark-fantasy knight suit of "
            "armor on a solid flat neutral mid-gray #808080 studio background, symmetric A-pose, forged dark gunmetal-iron "
            "fluted breastplate, articulated layered gothic pauldrons with aged bronze filigree borders, riveted dark "
            "leather brigandine tassets, steel vambraces and articulated greaves, crisp chiselled bevels, weathered "
            "battle scratches, even diffused studio lighting, isolated object, no weapon, no cape, no floor shadow"
        ),
    },
    {
        "id": "siris_arm_05",
        "seed": 4802,
        "prompt": (
            "Orthographic front-facing 3D character asset turnaround of ornate ancestral Adamant Gothic plate armor "
            "on a solid flat neutral mid-gray #808080 studio background, symmetric A-pose, brushed damascus silver-steel "
            "cuirass with deeply engraved golden-bronze relief scrollwork, tiered gothic cathedral spaulders, scalloped "
            "steel fauld and fluted greaves, battle-worn realism, Demon's Souls Remake PBR metal material, isolated object, no weapon, no floor shadow"
        ),
    },
    {
        "id": "titan_07",
        "seed": 4803,
        "prompt": (
            "Orthographic front-facing 3D character asset turnaround of Raidriar the God King sovereign Gothic plate "
            "armor on a solid flat neutral mid-gray #808080 studio background, symmetric A-pose, tall aristocratic proportions, "
            "mirror-brushed platinum-silver plate armor inlaid with deep royal-gold filigree reliefs, ornate swept "
            "golden solar-spire crown integrated into a stern silver knight face-mask visor, layered winged gothic pauldrons, "
            "articulated sabatons and gauntlets, even studio lighting, isolated object, no weapon, no floor shadow"
        ),
    },
    {
        "id": "titan_17",
        "seed": 4804,
        "prompt": (
            "Orthographic front-facing 3D character asset turnaround of The Dark Knight champion armor on a solid flat "
            "neutral mid-gray #808080 studio background, symmetric A-pose, heavy blackened-obsidian fluted Gothic plate "
            "armor, razor-edged layered gothic pauldrons with subtle dark-iron ridges, engraved breastplate plastron, "
            "visored black armet knight helm with two organically curved ribbed obsidian demon horns, weathered dark steel "
            "scratches, even studio lighting, isolated object, no weapon, no floor shadow"
        ),
    },
    {
        "id": "titan_09",
        "seed": 4805,
        "prompt": (
            "Orthographic front-facing 3D character asset turnaround of the Figurehead-Bearer colossus brute armor on a "
            "solid flat neutral mid-gray #808080 studio background, symmetric wide A-pose, hulking heavy-forged dark cast-iron "
            "and corroded bronze siege-plate cuirass, massive riveted iron pauldrons with carved ram-skull reliefs, "
            "brutal iron war-helm with two thick ridged curved ram horns, battle-dented heavy metal, even studio lighting, isolated object, no weapon, no floor shadow"
        ),
    },
    # Hero Weapons (vertical +Y blade upward, centered on flat #808080 gray)
    {
        "id": "wpn_43",
        "seed": 4811,
        "prompt": (
            "Orthographic straight-on front product render of Dead Reckoning legendary relic greatsword pointing "
            "straight vertically upward on a solid flat neutral mid-gray #808080 studio background, symmetrical bifurcated "
            "twin-pronged brushed platinum-silver blade with an elongated central cutout ring, intricate bronze-gold "
            "ancient Pangean circuitry relief and glowing cyan energy rune inlays along the fuller, sculpted angular "
            "platinum crossguard and dark leather-wrapped grip with ring pommel, razor-sharp chiselled bevels, isolated 3D game asset, no shadow"
        ),
    },
    {
        "id": "wpn_22",
        "seed": 4812,
        "prompt": (
            "Orthographic straight-on front product render of Grapnel dark-fantasy gothic broadsword pointing straight "
            "vertically upward on a solid flat neutral mid-gray #808080 studio background, forged Damascus gunmetal-steel "
            "blade with serrated talon-notched spine, deep fuller groove with tarnished bronze rune engravings, fierce "
            "sculpted iron dragon-claw crossguard, braided dark leather hilt and clawed iron pommel, Demon's Souls Remake realism, isolated asset, no shadow"
        ),
    },
    {
        "id": "wpn_01",
        "seed": 4813,
        "prompt": (
            "Orthographic straight-on front product render of a masterwork medieval knight Steel Broadsword pointing "
            "straight vertically upward on a solid flat neutral mid-gray #808080 studio background, honed high-carbon "
            "forged steel double-edged blade with crisp central fuller groove and subtle battle nicks, engraved aged-bronze "
            "cruciform crossguard, cord-wrapped dark oxblood leather grip, octagonal bevelled wheel pommel, photorealistic PBR metal, isolated asset, no shadow"
        ),
    },
    # Hero Shields (front face +Z toward camera, centered on #808080 gray)
    {
        "id": "shd_01",
        "seed": 4814,
        "prompt": (
            "Orthographic straight-on front view of a weathered medieval Wooden Round Targe Shield centered on a solid "
            "flat neutral mid-gray #808080 studio background, thick hand-hewn aged oak planks with deep woodgrain cracks "
            "and battle axe gouges, heavy hammered dark-iron rim band with forged pyramid rivets, domed central forged-iron "
            "umbo boss with Celtic-Gothic knotwork relief engraving, photorealistic Demon's Souls Remake PBR asset, isolated, no shadow"
        ),
    },
    {
        "id": "shd_12",
        "seed": 4815,
        "prompt": (
            "Orthographic straight-on front view of Sunstorm ornate Deathless royal solar round shield centered on a "
            "solid flat neutral mid-gray #808080 studio background, pierced radial spokes of chiselled antique gold and "
            "brushed platinum filigree over dark obsidian steel backing, intricate high-relief Gothic sun-rays and "
            "luminous cyan Aegis crystal core set in the central boss, photorealistic PBR metal game asset, isolated, no shadow"
        ),
    },
    {
        "id": "shd_18",
        "seed": 4816,
        "prompt": (
            "Orthographic straight-on front view of Ensign Board royal ancestral heater kite shield centered on a solid "
            "flat neutral mid-gray #808080 studio background, heavy forged dark-steel curved knight shield framed in "
            "bevelled antique-gold border trim with raised high-relief Gothic heraldic eagle-and-sword crest in the center, "
            "realistic sword dents and weathered patina, Demon's Souls Remake PBR metal, isolated asset, no shadow"
        ),
    },
    # Hero Helms (front orthographic view centered on #808080 gray)
    {
        "id": "hlm_01",
        "seed": 4817,
        "prompt": (
            "Orthographic straight-on front view of a medieval Gothic fluted Steel Close-Helm knight helmet centered on "
            "a solid flat neutral mid-gray #808080 studio background, forged brushed steel skullcap with raised central "
            "comb ridge, hinged bevelled visor with crisp horizontal ocular slit and vertical forged breathing vents, "
            "engraved aged-brass brow band and articulated gorget lames, realistic metal wear, isolated 3D asset, no shadow"
        ),
    },
    {
        "id": "hlm_22",
        "seed": 4818,
        "prompt": (
            "Orthographic straight-on front view of Crab Shell ornate dark-fantasy blademaster knight war-helm centered on a "
            "solid flat neutral mid-gray #808080 studio background, blackened Damascus steel close-visor helmet with "
            "swept gilded bronze crescent crest horns, sculpted Demon's Souls Gothic cheek-plates, narrow shadowed visor "
            "slit, layered neck guard lames and intricate gold relief trim, photorealistic PBR metal, isolated asset, no shadow"
        ),
    },
    # Modular Arena Sculptural Relief Plates (for node_00_prologue_throne & node_01_river_bridge high-poly baking)
    {
        "id": "kit_obsidian_throne",
        "seed": 4821,
        "prompt": (
            "Orthographic straight-on front view of a monolithic Gothic Obsidian Throne monument centered on a solid "
            "flat neutral mid-gray #808080 studio background, carved black volcanic obsidian and dark granite high-backed "
            "sovereign throne with sharp gothic cathedral spires, deeply carved bas-relief skulls and filigree arches, "
            "inlaid tarnished royal gold veins, chipped ancient stone edges, Elden Ring architectural sculpture, isolated asset, no shadow"
        ),
    },
    {
        "id": "kit_gothic_gargoyle_pier",
        "seed": 4822,
        "prompt": (
            "Orthographic straight-on front view of an eroded medieval Gothic carved limestone cathedral pier and "
            "crouching winged stone gargoyle corbel sculpture centered on a solid flat neutral mid-gray #808080 studio "
            "background, deeply chiselled blind tracery, clustered colonnette shafts, weathered moss in crevices, cracked "
            "ancient ashlar stone relief, Demon's Souls PS5 Remake architectural sculpture, isolated asset, no shadow"
        ),
    },
]


def load_base_flux_pipe(device: str):
    from diffusers import Flux2KleinPipeline

    base_snap = latest_snapshot("models--black-forest-labs--FLUX.2-klein-base-4B")
    dtype = torch.bfloat16 if device == "mps" else torch.float32
    pipe = Flux2KleinPipeline.from_pretrained(
        str(base_snap),
        torch_dtype=dtype,
        local_files_only=True,
    )
    pipe.to(device)
    return pipe


def swap_to_distilled_klein_transformer(pipe, device: str):
    from diffusers import Flux2Transformer2DModel

    klein_snap = latest_snapshot("models--black-forest-labs--FLUX.2-klein-4B")
    dtype = torch.bfloat16 if device == "mps" else torch.float32
    distilled_transformer = Flux2Transformer2DModel.from_pretrained(
        str(klein_snap),
        subfolder="transformer",
        torch_dtype=dtype,
        local_files_only=True,
    ).to(device)
    old = pipe.transformer
    pipe.transformer = distilled_transformer
    del old
    gc.collect()
    if device == "mps":
        torch.mps.empty_cache()


def generate_ingredients(pipe, device: str) -> List[Dict]:
    INGREDIENTS_OUT_DIR.mkdir(parents=True, exist_ok=True)
    COORDINATOR_UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    manifest = []
    for spec in INGREDIENT_SPECS:
        t0 = time.time()
        gen = torch.Generator(device="cpu").manual_seed(int(spec["seed"]))
        out = pipe(
            prompt=spec["prompt"],
            width=1280,
            height=720,
            num_inference_steps=22,
            guidance_scale=4.0,
            generator=gen,
        ).images[0]
        # Crisp 1920x1080 16:9 cinema master
        hi = out.resize((1920, 1080), Image.Resampling.LANCZOS)
        hi = hi.filter(ImageFilter.UnsharpMask(radius=1.1, percent=65, threshold=2))

        local_path = INGREDIENTS_OUT_DIR / spec["filename"]
        upload_path = COORDINATOR_UPLOADS_DIR / spec["filename"]
        hi.save(local_path, format="PNG", optimize=False)
        shutil.copy2(local_path, upload_path)
        dt = time.time() - t0
        arr = np.asarray(hi, dtype=np.float32)
        info = {
            "filename": spec["filename"],
            "localPath": str(local_path),
            "uploadPath": str(upload_path),
            "size": [1920, 1080],
            "lumaMean": round(float(arr.mean()), 2),
            "lumaStd": round(float(arr.std()), 2),
            "elapsedSec": round(dt, 2),
        }
        manifest.append(info)
        print(f"[Ingredient] {spec['filename']} -> {dt:.1f}s (mean={info['lumaMean']}, std={info['lumaStd']})", flush=True)
        if device == "mps":
            torch.mps.empty_cache()
    return manifest


def run_birefnet_alpha_matte(plate_paths: List[Path]) -> Dict[str, str]:
    from transformers import AutoModelForImageSegmentation
    from torchvision import transforms

    biref_snap = latest_snapshot("models--ZhengPeng7--BiRefNet")
    print(f"[BiRefNet] Loading segmentation model from {biref_snap.name}...", flush=True)
    # Use CPU for BiRefNet because torchvision.ops.deform_conv2d runs natively in C++ on Apple M5 Pro CPU cores
    # in ~0.35s/image without MPS fallback overhead.
    model = AutoModelForImageSegmentation.from_pretrained(
        str(biref_snap),
        trust_remote_code=True,
        local_files_only=True,
    )
    model.float()
    model.eval()
    model.to("cpu")

    tfm = transforms.Compose([
        transforms.Resize((1024, 1024)),
        transforms.ToTensor(),
        transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
    ])

    rgba_map: Dict[str, str] = {}
    with torch.no_grad():
        for p in plate_paths:
            t0 = time.time()
            img = Image.open(p).convert("RGB")
            inp = tfm(img).unsqueeze(0)
            preds = model(inp)
            if isinstance(preds, (list, tuple)):
                pred = preds[-1]
            elif isinstance(preds, dict):
                pred = list(preds.values())[-1]
            else:
                pred = preds
            mask = pred.sigmoid().squeeze().cpu().numpy()
            if mask.ndim == 3:
                mask = mask[0]
            # Fallback edge guard if foreground covers <3% (never blank)
            fg_ratio = float((mask > 0.5).mean())
            if fg_ratio < 0.03:
                rgb = np.asarray(img, dtype=np.float32)
                bg_med = np.median(
                    np.concatenate([rgb[:24, :, :].reshape(-1, 3), rgb[-24:, :, :].reshape(-1, 3)], axis=0),
                    axis=0,
                )
                dist = np.linalg.norm(rgb - bg_med[None, None, :], axis=-1)
                mask = np.clip((dist - 14.0) / 22.0, 0.0, 1.0)
                fg_ratio = float((mask > 0.5).mean())

            alpha_u8 = np.clip(mask * 255.0, 0, 255).astype(np.uint8)
            alpha_img = Image.fromarray(alpha_u8, mode="L").resize(img.size, Image.Resampling.BILINEAR)
            rgba = img.copy()
            rgba.putalpha(alpha_img)
            out_rgba = p.with_name(p.stem + "_rgba.png")
            rgba.save(out_rgba, format="PNG")
            rgba_map[p.stem] = str(out_rgba)
            print(f"[BiRefNet] {out_rgba.name} fg={fg_ratio*100:.1f}% ({time.time()-t0:.2f}s)", flush=True)

    del model
    gc.collect()
    return rgba_map


def generate_turnarounds(pipe, device: str) -> List[Path]:
    TURNAROUNDS_OUT_DIR.mkdir(parents=True, exist_ok=True)
    swap_to_distilled_klein_transformer(pipe, device)
    saved_paths: List[Path] = []
    for spec in TURNAROUND_SPECS:
        t0 = time.time()
        gen = torch.Generator(device="cpu").manual_seed(int(spec["seed"]))
        img = pipe(
            prompt=spec["prompt"],
            width=1024,
            height=1024,
            num_inference_steps=6,
            guidance_scale=1.0,
            generator=gen,
        ).images[0]
        out_path = TURNAROUNDS_OUT_DIR / f"{spec['id']}.png"
        img.save(out_path, format="PNG")
        saved_paths.append(out_path)
        print(f"[Turnaround] {spec['id']}.png -> {time.time()-t0:.1f}s", flush=True)
        if device == "mps":
            torch.mps.empty_cache()
    return saved_paths


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--stage", choices=["all", "ingredients", "turnarounds", "matte-only"], default="all")
    parser.add_argument("--require-mps", action="store_true")
    args = parser.parse_args()

    device = "mps" if torch.backends.mps.is_available() else "cpu"
    if args.require_mps and device != "mps":
        raise RuntimeError("Apple Metal MPS GPU unavailable in current sandbox; rerun with Metal GPU access.")
    print(f"[ForgeV3 Plates] Starting on device={device} (stage={args.stage})", flush=True)

    PLATES_DIR.mkdir(parents=True, exist_ok=True)
    report: Dict = {"device": device, "ingredients": [], "turnarounds": {}}

    if args.stage == "matte-only":
        plate_paths = [TURNAROUNDS_OUT_DIR / f"{spec['id']}.png" for spec in TURNAROUND_SPECS if (TURNAROUNDS_OUT_DIR / f"{spec['id']}.png").is_file()]
        report["turnarounds"] = run_birefnet_alpha_matte(plate_paths)
        report["ingredients"] = [
            {"filename": spec["filename"], "localPath": str(INGREDIENTS_OUT_DIR / spec["filename"]), "uploadPath": str(COORDINATOR_UPLOADS_DIR / spec["filename"])}
            for spec in INGREDIENT_SPECS if (INGREDIENTS_OUT_DIR / spec["filename"]).is_file()
        ]
        manifest_path = PLATES_DIR / "plates_manifest.json"
        manifest_path.write_text(json.dumps(report, indent=2))
        print(f"[ForgeV3 Plates] Saved manifest -> {manifest_path}", flush=True)
        return

    pipe = load_base_flux_pipe(device)
    if args.stage in ("all", "ingredients"):
        report["ingredients"] = generate_ingredients(pipe, device)

    plate_paths: List[Path] = []
    if args.stage in ("all", "turnarounds"):
        plate_paths = generate_turnarounds(pipe, device)

    del pipe
    gc.collect()
    if device == "mps":
        torch.mps.empty_cache()

    if plate_paths:
        report["turnarounds"] = run_birefnet_alpha_matte(plate_paths)

    manifest_path = PLATES_DIR / "plates_manifest.json"
    if manifest_path.exists():
        prev = json.loads(manifest_path.read_text())
        if not report["ingredients"]:
            report["ingredients"] = prev.get("ingredients", [])
        if not report["turnarounds"]:
            report["turnarounds"] = prev.get("turnarounds", {})
    manifest_path.write_text(json.dumps(report, indent=2))
    print(f"[ForgeV3 Plates] Saved manifest -> {manifest_path}", flush=True)


if __name__ == "__main__":
    main()
