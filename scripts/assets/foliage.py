# Draws leaves, grass and flowers into one picture with holes (left: twig, right: grass, flowers, small twig, window box).
#
#   python foliage.py <output folder>
import math
import random
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

S = 4  # Drawn four times as large, then reduced, so edges are smooth.
random.seed(7)


def leaf(d, x, y, angle, length, width, colour):
    """One leaf: two halves, the one towards the light a little brighter, and a vein."""
    ca, sa = math.cos(angle), math.sin(angle)
    at = lambda u, v: (x + u * ca - v * sa, y + u * sa + v * ca)
    edge = [(t / 10, math.sin(math.pi * (t / 10) ** 0.8)) for t in range(11)]
    upper = [at(u * length, v * width) for u, v in edge]
    lower = [at(u * length, -v * width) for u, v in edge]
    lighter = tuple(min(255, int(c * 1.12)) for c in colour)
    d.polygon(upper + [at(length, 0), at(0, 0)], fill=(*colour, 255))
    d.polygon(lower + [at(length, 0), at(0, 0)], fill=(*lighter, 255))
    d.line([at(0, 0), at(length, 0)], fill=(*[min(255, int(c * 1.2)) for c in colour], 255), width=S)


def green(light):
    base = np.array([62, 92, 30]) * (0.55 + 0.75 * light) + np.array([24, 14, 0]) * random.random()
    return tuple(int(min(255, c)) for c in base)


def twig(size):
    image = Image.new('RGBA', (size * S, size * S), (58, 78, 30, 0))
    d = ImageDraw.Draw(image)
    m = size * S / 2
    fine = 0.62 if size > 300 else 0.85
    # Twigs in all directions, each with its own small cloud of leaves.
    ends = [(m + math.cos(a) * q * m, m + math.sin(a) * q * m, random.uniform(0.15, 0.24) * m) for a, q in ((i * 2.4, 0.16 + 0.58 * math.sqrt(i / 30)) for i in range(30))]
    for x, y, _ in ends:
        d.line([(m, m), (x, y)], fill=(70, 58, 38, 255), width=int(size * S * 0.006))
    for layer in range(5):
        for x0, y0, wide in ends:
            for _ in range(8 if size > 300 else 5):
                a, r = random.random() * 2 * math.pi, math.sqrt(random.random()) * wide * 1.25
                x, y = x0 + math.cos(a) * r, y0 + math.sin(a) * r
                out = math.atan2(y - m, x - m) + random.uniform(-1.3, 1.3)
                leaf(d, x, y, out, size * S * random.uniform(0.075, 0.12) * fine, size * S * random.uniform(0.02, 0.032) * fine, green(layer / 4 * 0.75 + random.random() * 0.3 - (y - y0) / wide * 0.12))
    return image.resize((size, size), Image.LANCZOS)


def spray(size):
    """A branch with side twigs, seen flat. Gaps between the leaves let sky and light through."""
    image = Image.new('RGBA', (size * S, size * S), (52, 72, 26, 0))
    d = ImageDraw.Draw(image)
    n = size * S
    twigs = []

    def grow(x, y, angle, length, depth):
        bend = random.uniform(-0.5, 0.5)
        points = []
        for i in range(13):
            points.append((x, y, angle))
            angle += bend / 12
            x += math.cos(angle) * length / 12
            y += math.sin(angle) * length / 12
        twigs.append((points, depth))
        if depth == 2:
            return
        for i in range(2 if depth else 1, 13, 2 if depth else 1):
            px, py, a = points[i]
            side = 1 if (i // (2 if depth else 1)) % 2 else -1
            grow(px, py, a + side * random.uniform(0.6, 1.15), length * random.uniform(0.28, 0.42) * (1.1 - i / 26), depth + 1)

    for start, reach in ((-0.62, 0.56), (0.02, 0.74), (0.66, 0.52)):
        grow(n * (0.5 + start * 0.1), n * 0.93, -math.pi / 2 + start, n * reach, 0)
    for points, depth in twigs:
        d.line([(x, y) for x, y, _ in points], fill=(74, 60, 42, 255), width=max(2, int(n * (0.008, 0.004, 0.002)[depth])))
    leaves = []
    for points, depth in twigs:
        own = random.random()  # Every twig hangs in its own light.
        for i in range(3 if depth < 2 else 1, 13, 2):
            x, y, a = points[i]
            for side in (-1, 1):
                if random.random() < 0.52:
                    continue
                leaves.append((own * 0.72 + random.random() * 0.28, x, y, a + side * random.uniform(0.35, 1.1)))
        x, y, a = points[-1]
        leaves.append((own * 0.72 + 0.28, x, y, a))
    leaves.sort()
    for light, x, y, a in leaves:
        if not (0.03 * n < x < 0.97 * n and 0.03 * n < y < 0.97 * n):
            continue
        leaf(d, x, y, a, n * random.uniform(0.04, 0.06), n * random.uniform(0.012, 0.018), green(-0.28 + light * 1.42))
    return image.resize((size, size), Image.LANCZOS)


def grass(w, h, flowers):
    image = Image.new('RGBA', (w * S, h * S), (70, 92, 34, 0))
    d = ImageDraw.Draw(image)
    for i in range(150):
        x = random.gauss(0.5, 0.17) * w * S
        tall = random.uniform(0.35, 0.92) * h * S * (1 - abs(x / (w * S) - 0.5))
        lean = random.uniform(-0.3, 0.3) * tall
        b = random.uniform(1.2, 2.6) * S
        light = i / 150
        colour = tuple(int(c * (0.55 + 0.6 * light)) for c in (84, 112, 40))
        points = [(x + lean * t * t + s * b * (1 - t), h * S - tall * t) for s, ts in ((-1, (0, 0.25, 0.5, 0.75, 1)), (1, (0.75, 0.5, 0.25, 0))) for t in ts]
        d.polygon(points, fill=(*colour, 255))
    if flowers:
        for _ in range(26):
            x, y = random.gauss(0.5, 0.17) * w * S, random.uniform(0.12, 0.55) * h * S
            r = random.uniform(3.2, 5.2) * S
            d.line([(x, y), (x + random.uniform(-6, 6) * S, h * S)], fill=(70, 100, 36, 255), width=S)
            for k in range(6):
                a = k * math.pi / 3
                d.ellipse([x + math.cos(a) * r - r * 0.62, y + math.sin(a) * r - r * 0.62, x + math.cos(a) * r + r * 0.62, y + math.sin(a) * r + r * 0.62], fill=(236, 232, 228, 255))
            d.ellipse([x - r * 0.5, y - r * 0.5, x + r * 0.5, y + r * 0.5], fill=(214, 160, 40, 255))
    return image.resize((w, h), Image.LANCZOS)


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


sheet = Image.new('RGBA', (1024, 512), (60, 82, 30, 0))
sheet.paste(spray(512), (0, 0))
sheet.paste(grass(256, 256, False), (512, 0))
sheet.paste(grass(256, 256, True), (768, 0))
sheet.paste(twig(256), (512, 256))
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
Image.fromarray(np.uint8(fill)).save(f'{sys.argv[1]}/leaves.webp', quality=80, method=6, exact=True)
