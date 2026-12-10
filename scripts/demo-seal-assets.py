# Generates the demo signature and stamp PNGs of the MyDoc mock (ТЗ 5.10: подпись и печать — PNG,
# загруженные в MyDoc). Both are marked «ДЕМО» and belong to no real person or clinic.
#   python3 scripts/demo-seal-assets.py   (needs Pillow and DejaVu Sans)
import math
import os
from PIL import Image, ImageDraw, ImageFont

OUT = os.path.join(os.path.dirname(__file__), "..", "apps", "mock-mydoc", "assets")
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
INK = (28, 58, 150, 235)
SCALE = 4  # draw big, downsample for smooth edges


def signature():
    w, h = 360 * SCALE, 120 * SCALE
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pts = []
    for i in range(400):
        t = i / 399
        x = 20 + t * 300
        y = 70 - 28 * math.sin(t * math.pi * 5) * (1 - t * 0.6) - 18 * math.sin(t * math.pi * 1.3)
        pts.append((x * SCALE, y * SCALE))
    d.line(pts, fill=INK, width=4 * SCALE, joint="curve")
    d.line([(60 * SCALE, 98 * SCALE), (330 * SCALE, 88 * SCALE)], fill=INK, width=3 * SCALE)
    font = ImageFont.truetype(FONT, 13 * SCALE)
    d.text((250 * SCALE, 102 * SCALE), "ДЕМО", font=font, fill=(200, 40, 40, 220))
    return img.resize((360, 120), Image.LANCZOS)


def ring_text(d, text, cx, cy, r, font, start_deg):
    step = 360 / len(text)
    for i, ch in enumerate(text):
        ang = math.radians(start_deg + i * step)
        x, y = cx + r * math.cos(ang), cy + r * math.sin(ang)
        glyph = Image.new("RGBA", (40 * SCALE, 40 * SCALE), (0, 0, 0, 0))
        ImageDraw.Draw(glyph).text((20 * SCALE, 20 * SCALE), ch, font=font, fill=INK, anchor="mm")
        glyph = glyph.rotate(-math.degrees(ang) - 90, resample=Image.BICUBIC)
        d.paste(glyph, (int(x - 20 * SCALE), int(y - 20 * SCALE)), glyph)


def stamp():
    size = 240 * SCALE
    c = size / 2
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    for r, wd in ((114, 5), (84, 3)):
        d.ellipse([c - r * SCALE, c - r * SCALE, c + r * SCALE, c + r * SCALE], outline=INK,
                  width=wd * SCALE)
    ring_text(img, "ДЕМО-ПЕЧАТЬ • НЕ ДЛЯ ДОКУМЕНТОВ • ", c, c, 99 * SCALE,
              ImageFont.truetype(FONT, 15 * SCALE), -90)
    big = ImageFont.truetype(FONT, 30 * SCALE)
    small = ImageFont.truetype(FONT, 14 * SCALE)
    d.text((c, c - 14 * SCALE), "ДЕМО", font=big, fill=INK, anchor="mm")
    d.text((c, c + 22 * SCALE), "MyDoc Mobile", font=small, fill=INK, anchor="mm")
    return img.resize((240, 240), Image.LANCZOS)


os.makedirs(OUT, exist_ok=True)
signature().save(os.path.join(OUT, "demo-signature.png"), optimize=True)
stamp().save(os.path.join(OUT, "demo-stamp.png"), optimize=True)
print("ok")
