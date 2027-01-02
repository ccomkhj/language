# Turns the plain jumper of the player (Rocketbox Male_Adult_06) into a college jacket: cream sleeves,
# dark cuffs, hem and collar with stripes, a zip, and the L of Letternau on the back.
#
#   python jacket.py <m1.webp as people.py writes it> <output.webp>
import sys

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

image = Image.open(sys.argv[1]).convert('RGBA')
a = np.asarray(image, np.float32)
h, w = a.shape[:2]
k = w / 1000
rgb = a[..., :3]
yy, xx = np.mgrid[0:h, 0:w] / k
cloth = (rgb[..., 0] > rgb[..., 1] * 1.75) & (rgb[..., 0] > rgb[..., 2] * 1.75) & (xx < 500)
light = rgb.max(axis=2)
blur = lambda v: np.asarray(Image.fromarray(np.uint8(v)).filter(ImageFilter.GaussianBlur(14 * k)), np.float32)
soft = blur(light * cloth) / np.maximum(blur(cloth * 255) / 255, 0.02)  # Only cloth counts, not the black around it.
fold = np.clip(1 + (light - soft) / np.maximum(soft, 30) * 2.1, 0.45, 1.5)  # Deeper folds than in the scan.
torso = (xx > 158) & (xx < 342) & (yy < 425)
sleeve = cloth & ~torso
RED, CREAM, NAVY = (132, 22, 24), (196, 184, 158), (26, 32, 48)
paint = Image.new('RGB', (w, h), RED)
d = ImageDraw.Draw(paint)
box = lambda x0, y0, x1, y1, c: d.rectangle([x0 * k, y0 * k, x1 * k, y1 * k], fill=c)
box(0, 222, 156, 400, CREAM)
box(344, 222, 500, 400, CREAM)
for x0, x1, y in ((0, 156, 344), (344, 500, 376)):  # Cuffs.
    box(x0, y, x1, y + 50, NAVY)
    box(x0, y + 5, x1, y + 8, CREAM)
for y0, y1, s in ((20, 58, 51), (400, 432, 405)):  # Hem at the back and at the front.
    box(160, y0, 340, y1, NAVY)
    box(160, s, 340, s + 3, CREAM)
d.ellipse([215 * k, 206 * k, 285 * k, 262 * k], fill=NAVY)
d.ellipse([219 * k, 210 * k, 281 * k, 258 * k], outline=CREAM, width=max(1, round(2 * k)))
box(248.6, 250, 251.4, 401, (150, 152, 156))
box(246.6, 250, 247.6, 401, (70, 12, 14))
box(252.4, 250, 253.4, 401, (70, 12, 14))
for x in (196, 296):  # Pockets.
    d.line([(x * k, 352 * k), ((x + (12 if x < 250 else -12)) * k, 384 * k)], fill=(60, 10, 12), width=max(2, round(3 * k)))
# The letter, upside down, because the back lies upside down on the sheet.
letter = Image.new('L', (int(90 * k), int(90 * k)), 0)
q = ImageDraw.Draw(letter)
for x0, y0, x1, y1 in ((24, 10, 44, 78), (24, 60, 70, 78), (18, 10, 50, 18), (62, 50, 70, 78)):
    q.rectangle([x0 * k, y0 * k, x1 * k, y1 * k], fill=255)
letter = letter.rotate(180)
at = (int((250 - 45) * k), int(88 * k))
paint.paste(NAVY, at, letter.filter(ImageFilter.MaxFilter(5)))
paint.paste(CREAM, at, letter)
p = np.asarray(paint, np.float32) * fold[..., None]
mask = np.asarray(Image.fromarray(np.uint8((cloth | (torso & (light > 12))) * 255)).filter(ImageFilter.GaussianBlur(0.6)), np.float32)[..., None] / 255
hole = ((xx - 250) / 21) ** 2 + ((yy - 237) / 13) ** 2 < 1
mask[hole] = 0
out = a.copy()
out[..., :3] = rgb * (1 - mask) + np.clip(p, 0, 255) * mask
Image.fromarray(np.uint8(out)).save(sys.argv[2], quality=86, method=6)
