"""Compile Playwright report screenshots into docs/demo.gif.

Requires Pillow (`pip install pillow`). Run after scripts/capture_report.mjs.
"""

from pathlib import Path
import argparse

from PIL import Image, ImageDraw, ImageFont

BG = (15, 20, 26)
TEXT = (201, 209, 217)
MUTED = (139, 148, 158)
BOLD = "C:/Windows/Fonts/segoeuib.ttf"
REGULAR = "C:/Windows/Fonts/segoeui.ttf"


def font(path: str, size: int):
    try:
        return ImageFont.truetype(path, size)
    except OSError:
        return ImageFont.load_default()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dir", default="reports/gif-frames")
    parser.add_argument("--out", default="docs/demo.gif")
    parser.add_argument("--caption", default="webperf-agent-audit report")
    parser.add_argument("--duration", type=int, default=900)
    args = parser.parse_args()

    frames = sorted(Path(args.dir).glob("frame-*.png"))
    if not frames:
        raise SystemExit("no frames found")
    caption_font = font(BOLD, 22)
    small = font(REGULAR, 14)
    images = []
    for path in frames:
        with Image.open(path) as opened:
            source = opened.convert("RGB")
        width = 1100
        height = int(source.height * width / source.width)
        resized = source.resize((width, height), Image.Resampling.LANCZOS)
        canvas = Image.new("RGB", (width, height + 58), BG)
        canvas.paste(resized, (0, 0))
        draw = ImageDraw.Draw(canvas)
        draw.text((26, height + 16), args.caption, font=caption_font, fill=TEXT)
        draw.text((width - 160, height + 22), "real HTML report", font=small, fill=MUTED)
        images.append(canvas)

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    palette = [image.convert("P", palette=Image.Palette.ADAPTIVE, colors=96) for image in images]
    palette[0].save(
        out,
        save_all=True,
        append_images=palette[1:],
        duration=[args.duration] * len(palette),
        loop=0,
        optimize=True,
        disposal=2,
    )
    print(f"wrote {out} ({out.stat().st_size} bytes, {len(palette)} frames)")


if __name__ == "__main__":
    main()
