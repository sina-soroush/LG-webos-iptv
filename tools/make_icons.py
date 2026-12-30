"""Draws the app icons: a satellite on its arc. Run from the project folder."""
import os
from PIL import Image, ImageDraw
S = 1040
im = Image.new('RGB', (S, S))
d = ImageDraw.Draw(im)
top, low = (13, 38, 88), (92, 150, 180)
for y in range(S):
    k = (y / S) ** 1.3
    d.line([(0, y), (S, y)], fill=tuple(round(a + (b - a) * k) for a, b in zip(top, low)))
beam = Image.new('L', (S, S))
ImageDraw.Draw(beam).polygon([(520, 430), (930, S), (110, S)], fill=70)
im.paste((255, 255, 255), mask=beam)
d.arc([-560, 400, 1600, 2560], 180, 360, fill=(170, 195, 220), width=16)
sat = Image.new('RGBA', (S, S))
s = ImageDraw.Draw(sat)
s.rounded_rectangle([170, 330, 420, 510], 34, fill=(191, 214, 234))
s.rounded_rectangle([620, 330, 870, 510], 34, fill=(191, 214, 234))
s.rectangle([410, 404, 630, 436], fill='white')
s.rounded_rectangle([440, 270, 600, 570], 56, fill='white')
sat = sat.rotate(24, center=(520, 420), resample=Image.BICUBIC)
im.paste(sat, mask=sat)
os.makedirs('icons', exist_ok=True)
for n in (80, 130):
    im.resize((n, n), Image.LANCZOS).save(f'icons/icon{n}.png')
im.resize((420, 420), Image.LANCZOS).save('icons/preview.tmp.png')
