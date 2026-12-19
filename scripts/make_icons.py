"""Erzeugt die App-Symbole (gruenes Quadrat mit weissem "Ö")."""
import os
from PIL import Image, ImageDraw, ImageFont
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "app", "icons")
GREEN, WHITE = (11, 93, 75), (255, 255, 255)
FONTS = ["/System/Library/Fonts/Helvetica.ttc", "/System/Library/Fonts/SFNS.ttf", "/Library/Fonts/Arial Bold.ttf"]

def icon(size, path, maskable=False):
    img = Image.new("RGB", (size, size), GREEN)
    d = ImageDraw.Draw(img)
    font = None
    for f in FONTS:
        if os.path.exists(f):
            try:
                font = ImageFont.truetype(f, int(size * (0.52 if maskable else 0.62)), index=1 if f.endswith(".ttc") else 0)
                break
            except Exception:
                continue
    font = font or ImageFont.load_default()
    d.text((size / 2, size * 0.53), "Ö", fill=WHITE, font=font, anchor="mm")
    # kleine "Linie" als Haltestellen-Andeutung
    w = size * (0.36 if maskable else 0.44)
    y = size * (0.80 if maskable else 0.84)
    d.rounded_rectangle([size / 2 - w / 2, y - size * 0.025, size / 2 + w / 2, y + size * 0.025], radius=size * 0.025, fill=WHITE)
    img.save(os.path.join(OUT, path))

icon(180, "apple-touch-icon.png")
icon(192, "icon-192.png")
icon(512, "icon-512.png")
icon(512, "icon-maskable-512.png", maskable=True)
print("ok")
