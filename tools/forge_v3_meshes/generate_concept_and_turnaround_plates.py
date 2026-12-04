#!/usr/bin/env python3
"""
v47 Neural Concept, Veo 3.1 Ingredient & Orthographic Studio Turnaround Generator
(`tools/forge_v3_meshes/generate_concept_and_turnaround_plates.py`)

Uses locally cached `black-forest-labs/FLUX.2-klein-base-4B`, `black-forest-labs/FLUX.2-klein-4B`,
and `ZhengPeng7/BiRefNet` (100% offline from `~/.cache/huggingface/hub` on Apple Metal MPS) to:
  1. Generate 6 photorealistic 16:9 *Elden Ring × Demon's Souls Remake* reference Ingredient PNGs
     (`ref_wren.png`, `ref_hero.png`, `ref_keeper.png`, `ref_reeve.png`,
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
        "filename": "ref_wren.png",
        "seed": 4701,
        "prompt": (
            "Cinematic 16:9 painterly-realist maritime folk-gothic film still, overcast teal coastal light, wet "
            "surfaces, salt crust, medium shot on the night deck of the merchant ship Patient Wren, a ship's mate "
            "in a wet wool watch coat and sou'wester holding a storm lantern over a paper chart, a steady yellow "
            "light far off on the wrong bearing, rain on tarred timber, hemp rigging, 85mm lens, shallow depth of "
            "field, no armor, no weapons, zero text"
        ),
    },
    {
        "filename": "ref_hero.png",
        "seed": 4702,
        "prompt": (
            "Cinematic 16:9 painterly-realist maritime folk-gothic film still, overcast teal coastal light, wet "
            "surfaces, salt crust, medium shot of a weathered woman navigator about forty, cropped hair grey at "
            "the temples, face visible under a brim, knee-length tar-black oilskin coat with a high storm collar, "
            "cork life-vest worn as a breastplate, an inked list of names on one bare forearm, rope-soled boots, "
            "brass sounding-lead at the hip, carrying a ship's cutlass and a hatch-cover shield with a rope grip, "
            "basalt sea-stack behind, no plate armor, no cape, zero text"
        ),
    },
    {
        "filename": "ref_keeper.png",
        "seed": 4703,
        "prompt": (
            "Cinematic 16:9 painterly-realist maritime folk-gothic film still, overcast teal coastal light, wet "
            "surfaces, salt crust, low-angle medium shot of a tall gaunt lighthouse keeper at work in a lantern "
            "room, a lens-crown of prism segments worn as a wide collar and brow throwing moving bars of tallow- "
            "yellow light, burn-gold oilskin mantle scorched at the hem hiding the face, asbestos-white cloth "
            "gloves, holding a lamplighter's pole ending in a hooked bell-shaped snuffer and a hand-held bullseye "
            "lens, clean geometric lamp glass and brass behind, no throne, no plate armor, zero text"
        ),
    },
    {
        "filename": "ref_reeve.png",
        "seed": 4704,
        "prompt": (
            "Cinematic 16:9 painterly-realist maritime folk-gothic film still, overcast teal coastal light, wet "
            "surfaces, salt crust, medium full shot of a wide, low boarding master on a shingle beach, a carved "
            "wooden ship's figurehead of a woman with flaking blue and gilt paint strapped across his left "
            "shoulder as a pauldron, mantle of coiled tarred rope, bare tattooed forearms, carrying an anchor- "
            "fluke maul and a hatch-cover shield bound in chain, tar black and red-lead rust, wreck timbers "
            "behind, no plate armor, no horns, zero text"
        ),
    },
    {
        "filename": "ref_throne_room.png",
        "seed": 4705,
        "prompt": (
            "Cinematic 16:9 painterly-realist maritime folk-gothic environment wide shot, overcast teal coastal "
            "light, wet surfaces, salt crust, the lantern room at the top of a basalt sea-stack, a great rotating "
            "lens of prism segments on a brass carriage, precise clean geometry unlike the wreck-built stack "
            "below, stern-light windows, a narrow rotating gallery walkway, whale-oil reservoir and trimming "
            "tools, night beams sweeping over black water, the only warm tallow-yellow light in the frame, no "
            "throne, no statues, zero text"
        ),
    },
    {
        "filename": "ref_river_bridge.png",
        "seed": 4706,
        "prompt": (
            "Cinematic 16:9 painterly-realist maritime folk-gothic environment wide shot, overcast teal coastal "
            "light, wet surfaces, salt crust, a tidal causeway of hexagonal basalt columns leading to a sea-stack "
            "built over with ship hulls, ribs and masts put to second use, kelp and standing water between the "
            "columns, patched sailcloth awnings, hemp rope handlines, low grey cloud, no castle, no carved stone "
            "parapets, zero text"
        ),
    },
]


TURNAROUND_SPECS: List[Dict] = [
    # Hero Characters / Armors (orthographic studio plates on uniform #808080 neutral background)
    {
        "id": "hero_arm_01",
        "seed": 4801,
        "prompt": (
            "Orthographic front-facing 3D character asset turnaround sheet of a navigator's working rig: knee- "
            "length tar-black oilskin over wet wool, cork life-vest laced on as a breastplate, one bare forearm, "
            "rope-soled boots, sand and seawater staining, layered and tied rather than forged on a solid flat "
            "neutral mid-gray #808080 studio background, symmetric A-pose, full body, even studio light, no plate "
            "armor, no gold, no glowing tech, zero text"
        ),
    },
    {
        "id": "hero_arm_05",
        "seed": 4802,
        "prompt": (
            "Orthographic front-facing 3D character asset turnaround of the same navigator's rig grown over with "
            "frosted sea-glass plates on the collar and shield arm, teal translucency, white salt crust on the "
            "seams and knuckles, verdigris on the buckles, scavenged copper plates laced over cork and rope, "
            "asymmetric with one protected shoulder on a solid flat neutral mid-gray #808080 studio background, "
            "symmetric A-pose, full body, even studio light, no plate armor, no gold, no glowing tech, zero text"
        ),
    },
    {
        "id": "foe_07",
        "seed": 4803,
        "prompt": (
            "Orthographic front-facing 3D character asset turnaround of a tall gaunt lighthouse keeper: lens- "
            "crown of prism segments as a wide collar and brow, burn-gold oilskin mantle scorched at the hem with "
            "the hood hiding the face, asbestos-white cloth gloves, long lamplighter's snuffer pole on a solid "
            "flat neutral mid-gray #808080 studio background, symmetric A-pose, full body, even studio light, no "
            "plate armor, no gold, no glowing tech, zero text"
        ),
    },
    {
        "id": "foe_17",
        "seed": 4804,
        "prompt": (
            "Orthographic front-facing 3D character asset turnaround of a wide, low boarding master: flaking "
            "blue-and-gilt wooden figurehead strapped across the left shoulder, mantle of coiled tarred rope, "
            "bare tattooed forearms, chain-bound hatch-cover shield, anchor-fluke maul, tar black and red-lead "
            "rust on a solid flat neutral mid-gray #808080 studio background, symmetric A-pose, full body, even "
            "studio light, no plate armor, no gold, no glowing tech, zero text"
        ),
    },
    {
        "id": "foe_09",
        "seed": 4805,
        "prompt": (
            "Orthographic front-facing 3D character asset turnaround of a hulking wrecker carrying a ship's "
            "figurehead on a shoulder yoke, layered oilskin, cork and rope with scavenged verdigris copper plates "
            "laced on one side, barnacled leather, heavy capstan-bar club, wide stance on a solid flat neutral "
            "mid-gray #808080 studio background, symmetric A-pose, full body, even studio light, no plate armor, "
            "no gold, no glowing tech, zero text"
        ),
    },
    # Hero Weapons (vertical +Y blade upward, centered on flat #808080 gray)
    {
        "id": "wpn_43",
        "seed": 4811,
        "prompt": (
            "Orthographic straight-on front product render of Dead Reckoning, an old ship's officer's sword "
            "pointing straight vertically upward: plain straight blade engraved with compass bearings and "
            "sounding marks, brass guard shaped like a pair of dividers, a small lens of lamp glass set in the "
            "pommel, salt-pitted steel, tarred cord grip on a solid flat neutral mid-gray #808080 studio "
            "background, even studio light, ultra-detailed worn surfaces, no gold filigree, no glowing tech, zero "
            "text"
        ),
    },
    {
        "id": "wpn_22",
        "seed": 4812,
        "prompt": (
            "Orthographic straight-on front product render of Grapnel, a boarding weapon pointing straight "
            "vertically upward: three-fluke iron grappling hook forged onto a short ash haft, a coil of tarred "
            "hemp line whipped below the head, red-lead rust and worn bright edges on a solid flat neutral mid- "
            "gray #808080 studio background, even studio light, ultra-detailed worn surfaces, no gold filigree, "
            "no glowing tech, zero text"
        ),
    },
    {
        "id": "wpn_01",
        "seed": 4813,
        "prompt": (
            "Orthographic straight-on front product render of a plain ship's cutlass pointing straight vertically "
            "upward: short broad single-edged blade, blackened iron shell guard, cord-wrapped grip, sea rust "
            "along the spine, an honest working blade on a solid flat neutral mid-gray #808080 studio background, "
            "even studio light, ultra-detailed worn surfaces, no gold filigree, no glowing tech, zero text"
        ),
    },
    # Hero Shields (front face +Z toward camera, centered on #808080 gray)
    {
        "id": "shd_01",
        "seed": 4814,
        "prompt": (
            "Orthographic straight-on front view of a hatch-cover shield centered: a square ship's hatch cover of "
            "tarred oak planks with iron strapping, a rope grip spliced through two holes, chalk tally marks and "
            "a gouge from a boathook on a solid flat neutral mid-gray #808080 studio background, even studio "
            "light, ultra-detailed worn surfaces, no gold filigree, no glowing tech, zero text"
        ),
    },
    {
        "id": "shd_12",
        "seed": 4815,
        "prompt": (
            "Orthographic straight-on front view of Sunstorm, a round shield made from a lighthouse reflector "
            "dish centered: beaten copper bowl with a polished tin face gone cloudy, radial ribs, a ring of "
            "rivets, verdigris at the rim, rope carrying loop on a solid flat neutral mid-gray #808080 studio "
            "background, even studio light, ultra-detailed worn surfaces, no gold filigree, no glowing tech, zero "
            "text"
        ),
    },
    {
        "id": "shd_18",
        "seed": 4816,
        "prompt": (
            "Orthographic straight-on front view of Ensign Board, a tall shield made from a ship's painted name- "
            "board centered: curved plank with a weathered carved ship's name and flaking oxblood and salt-white "
            "paint, iron edge strap, sailcloth-wrapped grip bar on a solid flat neutral mid-gray #808080 studio "
            "background, even studio light, ultra-detailed worn surfaces, no gold filigree, no glowing tech, zero "
            "text"
        ),
    },
    # Hero Helms (front orthographic view centered on #808080 gray)
    {
        "id": "hlm_01",
        "seed": 4817,
        "prompt": (
            "Orthographic straight-on front view of a navigator's watch cap and storm brim centered: knitted wet "
            "wool cap under a tarred oilskin brim with a chin tie, salt stains, a brass pin shaped like a "
            "sounding lead on a solid flat neutral mid-gray #808080 studio background, even studio light, ultra- "
            "detailed worn surfaces, no gold filigree, no glowing tech, zero text"
        ),
    },
    {
        "id": "hlm_22",
        "seed": 4818,
        "prompt": (
            "Orthographic straight-on front view of Crab Shell, a wrecker's hood centered: a diving-dome "
            "faceplate of riveted copper with one round porthole, crab-carapace cheek pieces laced on with hemp, "
            "barnacles and verdigris on a solid flat neutral mid-gray #808080 studio background, even studio "
            "light, ultra-detailed worn surfaces, no gold filigree, no glowing tech, zero text"
        ),
    },
    # Modular Arena Sculptural Relief Plates (for node_00_prologue_throne & node_01_river_bridge high-poly baking)
    {
        "id": "kit_obsidian_throne",
        "seed": 4821,
        "prompt": (
            "Orthographic straight-on front view of a lamp keeper's work station centered: a brass oil reservoir "
            "and wick-trimming bench built against a basalt column, a tall three-legged stool, racks of lamp "
            "glass and prism segments, a logbook on a chain, no throne, no carving on a solid flat neutral mid- "
            "gray #808080 studio background, even studio light, ultra-detailed worn surfaces, no gold filigree, "
            "no glowing tech, zero text"
        ),
    },
    {
        "id": "kit_gothic_gargoyle_pier",
        "seed": 4822,
        "prompt": (
            "Orthographic straight-on front view of a wreck-built pier centered: a hexagonal basalt column "
            "sistered with a curved oak hull rib and iron knees, a ship's figurehead lashed on as a bracket, kelp "
            "at the foot, hemp lashings and tar on a solid flat neutral mid-gray #808080 studio background, even "
            "studio light, ultra-detailed worn surfaces, no gold filigree, no glowing tech, zero text"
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
