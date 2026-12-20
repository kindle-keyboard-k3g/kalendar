"""
@file convert_fb.py
@purpose Convert Kindle 4 600x800 8bpp inverted /dev/fb0 raw dumps to 16-level grayscale PNGs and verify diffs.
@author Kalendar contributors
@date 2026-12-19
@version 1.0.0

Usage:
    python tests/e2e-k4/convert_fb.py <run_dir> [--raw a.raw:a.png ...]
"""
import argparse
import json
from pathlib import Path
from PIL import Image

WIDTH = 600
HEIGHT = 800
EXPECTED_BYTES = WIDTH * HEIGHT


def convert_raw_to_png(raw_path: Path, png_path: Path) -> dict:
    raw = raw_path.read_bytes()
    if len(raw) < EXPECTED_BYTES:
        raise ValueError(f"{raw_path} is too short ({len(raw)} bytes, expected {EXPECTED_BYTES})")
    raw = raw[:EXPECTED_BYTES]
    # K4 eink_fb uses 0 = white, 255 = black; invert to standard grayscale (0 = black, 255 = white).
    inverted = bytes(255 - b for b in raw)
    non_palette = sum(1 for b in inverted if b % 17 != 0)
    unique_shades = sorted(set(inverted))
    img = Image.frombytes("L", (WIDTH, HEIGHT), inverted)
    img.save(png_path, format="PNG")
    return {
        "raw": raw_path.name,
        "png": png_path.name,
        "bytes": len(raw),
        "unique_shades": len(unique_shades),
        "non_16_level_pixels": non_palette,
        "min_gray": unique_shades[0] if unique_shades else None,
        "max_gray": unique_shades[-1] if unique_shades else None,
    }


def diff_stats(first_png: Path, second_png: Path) -> dict:
    a = Image.open(first_png).convert("L").tobytes()
    b = Image.open(second_png).convert("L").tobytes()
    changed = sum(1 for x, y in zip(a, b) if x != y)
    return {
        "from": first_png.name,
        "to": second_png.name,
        "changed_pixels": changed,
        "changed_pct": round(changed * 100.0 / EXPECTED_BYTES, 2),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Convert K4 /dev/fb0 raw dumps to 600x800 grayscale PNGs.")
    parser.add_argument("run_dir", type=Path, help="Directory containing fb_*.raw dumps")
    parser.add_argument("--pairs", nargs="*", default=[
        "fb_initial.raw:fb_initial.png",
        "fb_detail.raw:fb_detail.png",
        "fb_photo2.raw:fb_photo2.png",
        "fb_menu.raw:fb_menu.png",
    ])
    args = parser.parse_args()

    conversions = []
    converted_pngs = []
    for spec in args.pairs:
        raw_name, png_name = spec.split(":", 1)
        raw_path = args.run_dir / raw_name
        if not raw_path.exists():
            continue
        png_path = args.run_dir / png_name
        info = convert_raw_to_png(raw_path, png_path)
        conversions.append(info)
        converted_pngs.append(png_path)

    if not conversions:
        raise SystemExit(f"No matching .raw files found in {args.run_dir}")

    transitions = []
    for prev_png, next_png in zip(converted_pngs, converted_pngs[1:]):
        transitions.append(diff_stats(prev_png, next_png))

    report = {"conversions": conversions, "transitions": transitions}
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
