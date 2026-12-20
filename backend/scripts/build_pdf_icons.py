"""PDF raporundaki 3B ikonları üretir (lucide ikonları, ISC lisansı).

Çalıştırma:  .venv/bin/python scripts/build_pdf_icons.py
Çıktı:       app/assets/icons/*.png
"""

from pathlib import Path

import pymupdf

OUT = Path(__file__).resolve().parents[1] / "app" / "assets" / "icons"

# lucide-react v0.468.0 ikon şekilleri
ICONS: dict[str, list[tuple[str, dict[str, str]]]] = {
 "wallet": [
  [
   "path",
   {
    "d": "M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"
   }
  ],
  [
   "path",
   {
    "d": "M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"
   }
  ]
 ],
 "gauge": [
  [
   "path",
   {
    "d": "m12 14 4-4"
   }
  ],
  [
   "path",
   {
    "d": "M3.34 19a10 10 0 1 1 17.32 0"
   }
  ]
 ],
 "clock": [
  [
   "circle",
   {
    "cx": "12",
    "cy": "12",
    "r": "10"
   }
  ],
  [
   "polyline",
   {
    "points": "12 6 12 12 16 14"
   }
  ]
 ],
 "trending-up": [
  [
   "polyline",
   {
    "points": "22 7 13.5 15.5 8.5 10.5 2 17"
   }
  ],
  [
   "polyline",
   {
    "points": "16 7 22 7 22 13"
   }
  ]
 ],
 "scale": [
  [
   "path",
   {
    "d": "m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"
   }
  ],
  [
   "path",
   {
    "d": "m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"
   }
  ],
  [
   "path",
   {
    "d": "M7 21h10"
   }
  ],
  [
   "path",
   {
    "d": "M12 3v18"
   }
  ],
  [
   "path",
   {
    "d": "M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"
   }
  ]
 ],
 "calendar-clock": [
  [
   "path",
   {
    "d": "M21 7.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3.5"
   }
  ],
  [
   "path",
   {
    "d": "M16 2v4"
   }
  ],
  [
   "path",
   {
    "d": "M8 2v4"
   }
  ],
  [
   "path",
   {
    "d": "M3 10h5"
   }
  ],
  [
   "path",
   {
    "d": "M17.5 17.5 16 16.3V14"
   }
  ],
  [
   "circle",
   {
    "cx": "16",
    "cy": "16",
    "r": "6"
   }
  ]
 ],
 "hourglass": [
  [
   "path",
   {
    "d": "M5 22h14"
   }
  ],
  [
   "path",
   {
    "d": "M5 2h14"
   }
  ],
  [
   "path",
   {
    "d": "M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22"
   }
  ],
  [
   "path",
   {
    "d": "M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"
   }
  ]
 ],
 "list": [
  [
   "path",
   {
    "d": "M3 12h.01"
   }
  ],
  [
   "path",
   {
    "d": "M3 18h.01"
   }
  ],
  [
   "path",
   {
    "d": "M3 6h.01"
   }
  ],
  [
   "path",
   {
    "d": "M8 12h13"
   }
  ],
  [
   "path",
   {
    "d": "M8 18h13"
   }
  ],
  [
   "path",
   {
    "d": "M8 6h13"
   }
  ]
 ],
 "building-2": [
  [
   "path",
   {
    "d": "M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"
   }
  ],
  [
   "path",
   {
    "d": "M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"
   }
  ],
  [
   "path",
   {
    "d": "M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"
   }
  ],
  [
   "path",
   {
    "d": "M10 6h4"
   }
  ],
  [
   "path",
   {
    "d": "M10 10h4"
   }
  ],
  [
   "path",
   {
    "d": "M10 14h4"
   }
  ],
  [
   "path",
   {
    "d": "M10 18h4"
   }
  ]
 ],
 "map-pin": [
  [
   "path",
   {
    "d": "M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"
   }
  ],
  [
   "circle",
   {
    "cx": "12",
    "cy": "10",
    "r": "3"
   }
  ]
 ],
 "hash": [
  [
   "line",
   {
    "x1": "4",
    "x2": "20",
    "y1": "9",
    "y2": "9"
   }
  ],
  [
   "line",
   {
    "x1": "4",
    "x2": "20",
    "y1": "15",
    "y2": "15"
   }
  ],
  [
   "line",
   {
    "x1": "10",
    "x2": "8",
    "y1": "3",
    "y2": "21"
   }
  ],
  [
   "line",
   {
    "x1": "16",
    "x2": "14",
    "y1": "3",
    "y2": "21"
   }
  ]
 ],
 "calendar": [
  [
   "path",
   {
    "d": "M8 2v4"
   }
  ],
  [
   "path",
   {
    "d": "M16 2v4"
   }
  ],
  [
   "rect",
   {
    "width": "18",
    "height": "18",
    "x": "3",
    "y": "4",
    "rx": "2"
   }
  ],
  [
   "path",
   {
    "d": "M3 10h18"
   }
  ]
 ]
}

# Ton: (üst renk, alt renk)
TONES = {
    "brand": ("#ff4d4d", "#d40000"),
    "A": ("#4fd6a2", "#05875c"),
    "B": ("#4cd6c9", "#0b7f78"),
    "C": ("#fcd060", "#d98a06"),
    "D": ("#fdab5e", "#e35d12"),
    "E": ("#ff4d4d", "#d40000"),
}


def _shape(tag: str, attrs: dict[str, str]) -> str:
    a = " ".join(f'{k}="{v}"' for k, v in attrs.items())
    return f"<{tag} {a}/>"


def glyph_svg(icon: str) -> str:
    """Beyaz çizgili ikon, saydam zemin (MuPDF SVG gradyan desteklemediği için zemin ayrı çizilir)."""
    shapes = "".join(_shape(t, a) for t, a in ICONS[icon])
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <g transform="translate(16 16) scale(1.3333)" fill="none" stroke="#ffffff" stroke-width="2"
     stroke-linecap="round" stroke-linejoin="round">{shapes}</g>
</svg>"""


def _hex(c: str) -> tuple[int, int, int]:
    return int(c[1:3], 16), int(c[3:5], 16), int(c[5:7], 16)


SCALE = 3
SIZE = 64 * SCALE


def _coverage(x: float, y: float, x0: float, y0: float, x1: float, y1: float, r: float) -> float:
    """Yuvarlak dikdörtgenin (x, y) pikselini ne kadar kapladığı (0..1), yumuşak kenarlı."""
    cx = min(max(x, x0 + r), x1 - r)
    cy = min(max(y, y0 + r), y1 - r)
    d = ((x - cx) ** 2 + (y - cy) ** 2) ** 0.5
    if x0 + r <= x <= x1 - r or y0 + r <= y <= y1 - r:
        # düz kenar bölgesi
        edge = min(x - x0, x1 - x, y - y0, y1 - y)
        return max(0.0, min(1.0, edge + 0.5))
    return max(0.0, min(1.0, r - d + 0.5))


def render_tile(icon: str, top: str, bottom: str, path: Path) -> None:
    t, b = _hex(top), _hex(bottom)
    glyph = pymupdf.open(stream=glyph_svg(icon).encode(), filetype="svg")[0].get_pixmap(
        matrix=pymupdf.Matrix(SCALE, SCALE), alpha=True
    )
    gs = glyph.samples
    n = glyph.n  # RGBA
    out = bytearray(SIZE * SIZE * 4)
    x0, y0, x1, y1, r = 2 * SCALE, 2 * SCALE, 62 * SCALE, 62 * SCALE, 16 * SCALE
    for y in range(SIZE):
        f = min(1.0, max(0.0, (y - y0) / (y1 - y0)))
        base = [t[i] + (b[i] - t[i]) * f for i in range(3)]
        # üst yarıda beyaz parlama
        hl = max(0.0, 0.32 * (1 - (y - y0) / ((y1 - y0) * 0.5))) if y < (y0 + y1) / 2 else 0.0
        base = [c + (255 - c) * hl for c in base]
        for x in range(SIZE):
            cov = _coverage(x + 0.5, y + 0.5, x0, y0, x1, y1, r)
            gi = (y * glyph.width + x) * n if x < glyph.width and y < glyph.height else -1
            ga = gs[gi + 3] / 255 if gi >= 0 else 0.0
            col = [c * (1 - ga) + 255 * ga for c in base]
            o = (y * SIZE + x) * 4
            out[o:o + 4] = bytes([round(col[0]), round(col[1]), round(col[2]), round(255 * cov)])
    pix = pymupdf.Pixmap(pymupdf.csRGB, SIZE, SIZE, bytes(out), True)
    pix.save(str(path))


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    top, bottom = TONES["brand"]
    for name in ICONS:
        render_tile(name, top, bottom, OUT / f"{name}.png")
    for grade in "ABCDE":
        top, bottom = TONES[grade]
        render_tile("gauge", top, bottom, OUT / f"gauge-{grade}.png")
    print(f"{len(list(OUT.glob('*.png')))} ikon -> {OUT}")


if __name__ == "__main__":
    main()
