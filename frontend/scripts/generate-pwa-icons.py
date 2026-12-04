"""Generate Sona PWA icons from public/sona-logo.png.

Usage (from frontend/): python3 scripts/generate-pwa-icons.py

Outputs into public/icons/:
  icon-192.png            - "any" purpose, Android / desktop install
  icon-512.png            - "any" purpose, splash + store listing
  icon-maskable-512.png   - "maskable" purpose, logo kept inside the 80% safe zone
  apple-touch-icon.png    - 180x180 opaque, iOS home screen (iOS fills transparency with black)
"""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
LOGO = ROOT / "public" / "sona-logo.png"
OUT = ROOT / "public" / "icons"

SUPERSAMPLE = 2048  # render large, then downsample for crisp edges


def background(size: int) -> Image.Image:
    """Soft airy Liquid-Glass backdrop that matches the app's mesh gradient."""
    img = Image.new("RGB", (size, size), (235, 246, 255))
    px = img.load()
    # Diagonal gradient: icy white-blue (top-left) -> lavender (bottom-right)
    c0 = (246, 251, 255)
    c1 = (214, 226, 255)
    c2 = (222, 205, 255)
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2 * (size - 1))
            if t < 0.55:
                k = t / 0.55
                a, b = c0, c1
            else:
                k = (t - 0.55) / 0.45
                a, b = c1, c2
            px[x, y] = tuple(int(a[i] + (b[i] - a[i]) * k) for i in range(3))
    # Soft glow behind the logo for depth
    glow = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(glow)
    r = int(size * 0.34)
    cx = cy = size // 2
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=150)
    glow = glow.filter(ImageFilter.GaussianBlur(size * 0.12))
    white = Image.new("RGB", (size, size), (255, 255, 255))
    return Image.composite(white, img, glow.point(lambda v: int(v * 0.55)))


def compose(size: int, content_ratio: float) -> Image.Image:
    """Place the logo centred so its visible bounds fill `content_ratio` of the canvas."""
    logo = Image.open(LOGO).convert("RGBA")
    bbox = logo.getchannel("A").point(lambda a: 255 if a > 8 else 0).getbbox()
    assert bbox, "logo has no visible pixels"
    logo = logo.crop(bbox)

    work = SUPERSAMPLE
    canvas = background(work // 4).resize((work, work), Image.Resampling.BICUBIC)

    target = int(work * content_ratio)
    scale = target / max(logo.size)
    logo = logo.resize(
        (max(1, round(logo.width * scale)), max(1, round(logo.height * scale))),
        Image.Resampling.LANCZOS,
    )
    x = (work - logo.width) // 2
    y = (work - logo.height) // 2

    # Gentle drop shadow so the glass S lifts off the tile
    shadow = Image.new("RGBA", (work, work), (0, 0, 0, 0))
    alpha = logo.getchannel("A").point(lambda a: int(a * 0.28))
    tint = Image.new("RGBA", logo.size, (60, 70, 160, 0))
    tint.putalpha(alpha)
    shadow.paste(tint, (x, y + int(work * 0.012)), tint)
    shadow = shadow.filter(ImageFilter.GaussianBlur(work * 0.016))

    out = canvas.convert("RGBA")
    out.alpha_composite(shadow)
    out.alpha_composite(logo, (x, y))
    return out.convert("RGB").resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    targets = [
        ("icon-192.png", 192, 0.66),
        ("icon-512.png", 512, 0.66),
        ("icon-maskable-512.png", 512, 0.52),  # fits inside the 80% maskable safe zone
        ("apple-touch-icon.png", 180, 0.66),
    ]
    for name, size, ratio in targets:
        compose(size, ratio).save(OUT / name, optimize=True)
        print("wrote", OUT / name)


if __name__ == "__main__":
    main()
