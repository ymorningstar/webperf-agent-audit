"""Regenerate the demo photography with Pillow.

These are intentionally heavy JPEGs so the audit has real oversized images to
flag. Run from the project root:

    python scripts/generate_images.py
"""

from pathlib import Path
import math
import random

from PIL import Image, ImageDraw, ImageFilter

OUT = Path("examples/atlas-travel/assets")


def scene(path: Path, width: int, height: int, seed: int, *, dunes: int = 5, pyramids: bool = True) -> None:
    rng = random.Random(seed)
    image = Image.new("RGB", (width, height))
    pixels = image.load()
    top, middle, bottom = (247, 214, 166), (226, 155, 96), (88, 52, 45)
    for y in range(height):
        fraction = y / max(1, height - 1)
        if fraction < 0.55:
            t = fraction / 0.55
            color = tuple(int(top[i] * (1 - t) + middle[i] * t) for i in range(3))
        else:
            t = (fraction - 0.55) / 0.45
            color = tuple(int(middle[i] * (1 - t) + bottom[i] * t) for i in range(3))
        for x in range(width):
            noise = int(rng.gauss(0, 4))
            pixels[x, y] = tuple(max(0, min(255, color[i] + noise)) for i in range(3))

    draw = ImageDraw.Draw(image, "RGBA")
    draw.ellipse(
        [width * 0.62, height * 0.18, width * 0.62 + width * 0.13, height * 0.18 + width * 0.13],
        fill=(255, 238, 190, 235),
    )
    draw.ellipse(
        [width * 0.6, height * 0.16, width * 0.6 + width * 0.17, height * 0.16 + width * 0.17],
        fill=(255, 226, 160, 70),
    )

    if pyramids:
        for cx, base, peak in [(0.3, 0.62, 0.34), (0.42, 0.68, 0.25), (0.52, 0.7, 0.19)]:
            left, right = width * (cx - 0.13), width * (cx + 0.13)
            y_base, y_peak = height * base, height * (base - peak)
            draw.polygon([(left, y_base), (right, y_base), (width * cx, y_peak)], fill=(123, 78, 56, 235))
            draw.polygon(
                [(width * cx, y_peak), (right, y_base), (width * (cx + 0.055), y_base)],
                fill=(92, 55, 44, 255),
            )
            draw.line(
                [(left, y_base), (width * cx, y_peak)],
                fill=(196, 147, 105, 90),
                width=max(1, width // 500),
            )

    for index in range(dunes):
        base = height * (0.62 + index * 0.075)
        amplitude = height * (0.035 + rng.random() * 0.04)
        points = [(0, height)]
        for x in range(0, width + 20, 20):
            y = base + math.sin(x / width * math.pi * 2 + index * 1.7) * amplitude + rng.uniform(-4, 4)
            points.append((x, y))
        points.append((width, height))
        shade = (176 - index * 19, 108 - index * 11, 68 - index * 6, 255)
        draw.polygon(points, fill=shade)

    grain = Image.effect_noise((width, height), 18).convert("L")
    image = Image.composite(image, Image.new("RGB", (width, height), (0, 0, 0)), grain.point(lambda v: 235 + v // 12))
    image = image.filter(ImageFilter.GaussianBlur(0.4))
    image.save(path, "JPEG", quality=93, optimize=True)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    scene(OUT / "hero.jpg", 2200, 1400, 7)
    scene(OUT / "siwa.jpg", 1200, 820, 21, dunes=4, pyramids=False)
    scene(OUT / "luxor.jpg", 1200, 820, 33, dunes=3)
    scene(OUT / "aswan.jpg", 1200, 820, 44, dunes=6, pyramids=False)
    for path in sorted(OUT.glob("*.jpg")):
        print(f"{path} {path.stat().st_size} bytes")


if __name__ == "__main__":
    main()
