"""Generate the PWA icons (web/icons/*.png). Dev-time only, needs Pillow.

    python tools/make_icons.py

The icon is the site's mascot (the same 32x32 grid as web/mascot.js, idle
face) drawn as ember-coloured dots on black.
"""

from pathlib import Path

from PIL import Image, ImageDraw

GRID = 32
BG = (5, 5, 5, 255)
BODY_TOP, BODY_BOTTOM = (255, 223, 114), (230, 67, 28)
COLORS = {1: (138, 35, 18), 3: (181, 49, 25), 4: (34, 16, 6), 5: (255, 242, 194), 6: (255, 215, 94)}
OUT = Path(__file__).resolve().parent.parent / "web" / "icons"


def mascot_grid() -> dict[tuple[int, int], int]:
    g: dict[tuple[int, int], int] = {}

    def rect(x, y, w, h, v):
        for j in range(h):
            for i in range(w):
                g[(x + i, y + j)] = v

    def pts(points, v):
        for p in points:
            g[p] = v

    rect(15, 1, 3, 2, 6); rect(16, 3, 1, 3, 3)
    rect(4, 12, 2, 6, 3); rect(27, 12, 2, 6, 3); rect(5, 13, 1, 4, 2); rect(27, 13, 1, 4, 2)
    rect(6, 6, 21, 18, 1); rect(7, 7, 19, 16, 2); rect(7, 20, 19, 3, 3)
    pts([(6, 6), (26, 6), (6, 23), (26, 23)], 0); pts([(7, 7), (25, 7), (7, 22), (25, 22)], 1)
    rect(9, 9, 15, 10, 4); pts([(9, 9), (23, 9), (9, 18), (23, 18)], 2)
    pts([(10, 21), (12, 21)], 1); pts([(22, 21)], 6)
    rect(14, 24, 5, 1, 3); rect(10, 25, 13, 5, 1); rect(11, 25, 11, 4, 2); rect(11, 28, 11, 1, 3); rect(15, 26, 3, 2, 6)
    rect(11, 30, 4, 2, 3); rect(18, 30, 4, 2, 3); rect(8, 26, 2, 3, 3); rect(23, 26, 2, 3, 3)
    rect(12, 12, 2, 3, 5); rect(19, 12, 2, 3, 5); rect(15, 16, 3, 1, 5)     # idle face
    return g


def body_color(y: int) -> tuple[int, int, int]:
    k = max(0.0, min(1.0, (y - 6) / 24))
    return tuple(round(a + (b - a) * k) for a, b in zip(BODY_TOP, BODY_BOTTOM))


def draw_icon(size: int, *, maskable: bool) -> Image.Image:
    scale = 4  # supersample for smooth dots
    s = size * scale
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if maskable:
        d.rectangle([0, 0, s, s], fill=BG)       # full bleed: the OS crops the shape
        inner = 0.68
    else:
        d.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.18), fill=BG)
        inner = 0.84

    cell = s * inner / GRID
    left = (s - cell * 33) / 2                   # the drawing spans x = 0..32
    top = (s - cell * 31) / 2 - cell             # ... and y = 1..31
    for (x, y), v in mascot_grid().items():
        if not v:
            continue
        color = body_color(y) if v == 2 else COLORS[v]
        cx, cy = left + x * cell, top + y * cell
        gap = cell * 0.06
        d.ellipse([cx + gap, cy + gap, cx + cell - gap, cy + cell - gap], fill=color)
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for size in (192, 512):
        draw_icon(size, maskable=False).save(OUT / f"icon-{size}.png")
    draw_icon(512, maskable=True).save(OUT / "icon-maskable-512.png")
    draw_icon(180, maskable=False).save(OUT / "apple-touch-icon.png")
    print("wrote", sorted(p.name for p in OUT.iterdir()))


if __name__ == "__main__":
    main()
