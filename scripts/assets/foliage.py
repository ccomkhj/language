# Puts branches, grass and flowers into one picture with holes.
# Left: two branches. Right: grass, daisies, a small branch for hedges, a window box, and below them a third branch.
#
#   python foliage.py <pictures from branches.py> <output folder>
import math
import random
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

S = 4  # Drawn four times as large, then reduced, so edges are smooth.
random.seed(7)
SCANS, OUT = sys.argv[1:3]


def green(light):
    base = np.array([62, 92, 30]) * (0.55 + 0.75 * light) + np.array([24, 14, 0]) * random.random()
    return tuple(int(min(255, c)) for c in base)


def loose(solid, least):
    """Marks everything that hangs together in pieces smaller than this many dots."""
    parts = np.where(solid, np.arange(1, solid.size + 1).reshape(solid.shape), 0)
    while True:
        wide = np.pad(parts, 1)
        most = np.maximum.reduce([wide[1:-1, 1:-1], wide[:-2, 1:-1], wide[2:, 1:-1], wide[1:-1, :-2], wide[1:-1, 2:]])
        most = np.where(solid, most, 0)
        # A piece takes over the number its own number has found in the meantime.
        flat = most.reshape(-1)
        most = np.where(solid, np.maximum(most, flat[np.maximum(most, 1) - 1]), 0)
        if (most == parts).all():
            break
        parts = most
    numbers, where, sizes = np.unique(parts, return_inverse=True, return_counts=True)
    return solid & (sizes[where.reshape(solid.shape)] < least)


def scanned(name, size, box=None):
    """A piece of a real plant, as branches.py photographed it, without loose bits and in a summery green."""
    image = Image.open(f'{SCANS}/{name}.png').convert('RGBA')
    a = np.asarray(image, np.float32).copy()
    a[loose(a[..., 3] > 60, 260), 3] = 0
    rgb = a[..., :3] / 255
    grey = rgb.mean(2, keepdims=True)
    leafy = np.clip((rgb[..., 1:2] - rgb[..., 2:3]) * 9, 0, 1)
    rgb = grey + (rgb - grey) * (1 + 0.3 * leafy)
    rgb = np.clip(rgb * (1 + leafy * (np.array([0.86, 1.1, 0.72]) - 1)), 0, 1) ** 1.12 * 1.12
    a[..., :3] = np.clip(rgb, 0, 1) * 255
    image = Image.fromarray(np.uint8(a))
    if box is None:
        x0, y0, x1, y1 = image.getchannel('A').point(lambda v: 255 * (v > 60)).getbbox()
        box = (x0 - 3, y0 - 3, x1 + 3, y1 + 3)
    return image.crop(box).resize((size, size), Image.LANCZOS)


def grass(size, flowers):
    """A few tufts behind one another; for the meadow with daisies."""
    image = Image.new('RGBA', (size, size), (70, 92, 34, 0))
    for name, dx, wide in (('grass_large_b', -0.12, 0.9), ('grass_small_a', 0.18, 0.8), ('grass_large_c', 0.1, 0.9), ('grass_mid_c', -0.16, 0.75), ('grass_large_a', 0.0, 1.0)):
        w = int(size * wide)
        tuft = scanned(name, w, (0, 76, 256, 256))
        x = int(size * (0.5 + dx * (1 - wide) * 2) - w / 2)
        image.alpha_composite(tuft, (max(0, min(size - w, x)), size - w))
    if not flowers:
        return image
    big = image.resize((size * S, size * S), Image.LANCZOS)
    d = ImageDraw.Draw(big)
    for _ in range(24):
        x, y = random.gauss(0.5, 0.17) * size * S, random.uniform(0.06, 0.5) * size * S
        r = random.uniform(3.6, 5.6) * S
        flat = random.uniform(0.45, 1)
        d.line([(x, y), (x + random.uniform(-6, 6) * S, size * S)], fill=(78, 104, 44, 255), width=S)
        for k in range(11):
            a = k * 2 * math.pi / 11
            px, py = x + math.cos(a) * r * 0.9, y + math.sin(a) * r * 0.9 * flat
            light = int(238 - 30 * (k % 2) + 10 * math.sin(a * 3))
            d.ellipse([px - r * 0.34, py - r * 0.34 * flat, px + r * 0.34, py + r * 0.34 * flat], fill=(light, light, light - 6, 255))
        d.ellipse([x - r * 0.45, y - r * 0.45 * flat, x + r * 0.45, y + r * 0.45 * flat], fill=(206, 150, 34, 255))
    return big.resize((size, size), Image.LANCZOS)


def geraniums(w, h):
    """A window box in bloom: round leaves below, balls of petals above, a few hanging over the edge."""
    image = Image.new('RGBA', (w * S, h * S), (60, 84, 32, 0))
    d = ImageDraw.Draw(image)
    for i in range(190):
        x = random.uniform(0.05, 0.95) * w * S
        edge = 1 - abs(x / (w * S) - 0.5) * 0.35
        y = h * S * (1 - random.uniform(0.02, 0.66) * edge)
        r = random.uniform(8, 15) * S
        c = green(0.15 + 0.75 * i / 190)
        for k in range(5):
            a = k * 2 * math.pi / 5 + x
            d.ellipse([x + math.cos(a) * r * 0.4 - r * 0.55, y + math.sin(a) * r * 0.35 - r * 0.5, x + math.cos(a) * r * 0.4 + r * 0.55, y + math.sin(a) * r * 0.35 + r * 0.5], fill=(*c, 255))
        d.arc([x - r * 0.5, y - r * 0.45, x + r * 0.5, y + r * 0.45], 0, 360, fill=(*[int(v * 0.72) for v in c], 255), width=int(1.4 * S))
    kinds = [(188, 26, 34), (206, 34, 44), (214, 78, 118), (236, 226, 218), (196, 30, 52)]
    for i in range(30):
        x, y = random.uniform(0.08, 0.92) * w * S, random.uniform(0.08, 0.8) * h * S
        r = random.uniform(9, 15) * S
        kind = kinds[int(x / (w * S) * 9) * 7 % 5]
        d.line([(x, y), (x + random.uniform(-5, 5) * S, y + 40 * S)], fill=(74, 104, 38, 255), width=2 * S)
        for k in range(46):
            a, q = random.random() * 2 * math.pi, math.sqrt(random.random()) * r
            px, py, e = x + math.cos(a) * q, y + math.sin(a) * q * 0.85, r * 0.27
            light = 0.68 + 0.36 * k / 46 - 0.25 * (py - y) / r
            d.ellipse([px - e, py - e, px + e, py + e], fill=(*[max(0, min(255, int(v * light))) for v in kind], 255))
    return image.resize((w, h), Image.LANCZOS)


sheet = Image.new('RGBA', (1024, 1024), (60, 82, 30, 0))
sheet.paste(scanned('branch0', 512), (0, 0))
sheet.paste(scanned('branch3', 512), (0, 512))
sheet.paste(scanned('branch9', 512), (512, 512))
sheet.paste(grass(256, False), (512, 0))
sheet.paste(grass(256, True), (768, 0))
sheet.paste(scanned('branch0', 256), (512, 256))
sheet.paste(geraniums(256, 256), (768, 256))
# Colour runs on under the holes, so no dark seams appear at a distance.
a = np.asarray(sheet, np.float32)
fill = a.copy()
for radius in (2, 4, 8, 16, 32):
    soft = np.asarray(Image.fromarray(np.uint8(np.dstack([fill[..., :3] * (a[..., 3:] / 255), a[..., 3]]))).filter(ImageFilter.GaussianBlur(radius)), np.float32)
    hole = (a[..., 3] < 128) & (soft[..., 3] > 4)
    near = soft[..., :3] / np.maximum(soft[..., 3:], 1) * 255
    done = fill[..., 3] >= 128
    fill[hole & ~done, :3] = np.minimum(near[hole & ~done], 255)
    fill[hole, 3] = 255
fill[..., 3] = a[..., 3]
Image.fromarray(np.uint8(fill)).save(f'{OUT}/leaves.webp', quality=80, method=6, exact=True)
