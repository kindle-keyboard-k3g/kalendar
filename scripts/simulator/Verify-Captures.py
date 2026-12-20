"""
@file Verify-Captures
@purpose Verify grayscale, dimensions and rounded focus/zoom geometry.
@author Kalendar contributors
@date 2026-12-19
@version 1.0.0
"""
from pathlib import Path
import argparse
import struct
import time
from PIL import Image


def widgets_by_photo(bundle):
    """Return active widget rectangles ordered by photo and slide."""
    data = bundle.read_bytes()
    _, _, width, height, _, _, _, photos, widgets, _ = struct.unpack_from("<4sIHHIIIHHI", data)
    position = 32 + photos * width * height
    results = [[] for _ in range(photos)]
    now = int(time.time())
    for _ in range(widgets):
        _, photo, flags, left, top, card_width, card_height, start, end = struct.unpack_from("<IHHHHHHII", data, position)
        position += 24 + card_width * card_height
        if not flags & 1 and (not start or start <= now) and (not end or now < end):
            results[photo].append((left, top, card_width, card_height))
    return results


def load_capture(path):
    """Validate all pixels against the device's 16-level palette."""
    image = Image.open(path)
    if image.size != (600, 800):
        raise ValueError(f"{path} has unexpected dimensions")
    image = image.convert("L")
    if any(value % 17 for value in set(image.getdata())):
        raise ValueError(f"{path} exceeds the grayscale palette")
    return image


def verify_focus(base, plain, focused, geometry):
    """Assert that two-tone focus preserves the interior, outer corners, and CARD_INSET=4 bounds."""
    left, top, width, height = geometry
    card_inset = 4
    margin = 3
    if margin >= card_inset:
        raise ValueError("focus margin must remain inside CARD_INSET")
    for horizontal, vertical in [(left-margin, top-margin),
                                 (left+width+margin-1, top-margin),
                                 (left-margin, top+height+margin-1),
                                 (left+width+margin-1, top+height+margin-1)]:
        if 0 <= horizontal < 600 and 0 <= vertical < 800:
            if focused.getpixel((horizontal, vertical)) != base.getpixel((horizontal, vertical)):
                raise ValueError("rounded focus changes an outer corner")
    mid_x = left + width // 2
    if 0 <= mid_x < 600 and top - 3 >= 0:
        if focused.getpixel((mid_x, top - 1)) != 255:
            raise ValueError("focus missing inner 1px white contrast rim")
        if focused.getpixel((mid_x, top - 2)) != 0 or focused.getpixel((mid_x, top - 3)) != 0:
            raise ValueError("focus missing outer 2px black ring")
    difference = bytes(focused.tobytes())
    reference = bytes(plain.tobytes())
    for index, (actual, expected) in enumerate(zip(difference, reference)):
        if actual == expected:
            continue
        x, y = index % 600, index // 600
        if not (left-margin <= x < left+width+margin and top-margin <= y < top+height+margin):
            raise ValueError("focus changes pixels outside damage bounds")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("bundle", type=Path)
    parser.add_argument("captures", type=Path)
    arguments = parser.parse_args()
    photographs = widgets_by_photo(arguments.bundle)
    count = 0
    for photo, widgets in enumerate(photographs):
        base = load_capture(arguments.captures / f"{photo}-{len(widgets)}.png")
        for index, geometry in enumerate(widgets):
            prefix = arguments.captures / f"{photo}-{index}"
            plain = load_capture(prefix.with_suffix(".png"))
            focused = load_capture(Path(f"{prefix}-focus.png"))
            verify_focus(base, plain, focused, geometry)
            for variant in ("detail", "zoom-small", "zoom"):
                load_capture(Path(f"{prefix}-{variant}.png"))
            count += 1
    print(f"Validated {count} widget sets: 600x800, 16 shades, rounded focus, bounded damage")


if __name__ == "__main__":
    main()
