# Builds the cars of Letternau: bodies lofted from a side view, details drawn into one picture.
# No real make or model. Needs numpy and pillow.
#
#   python cars.py <output folder>
#
# cars.bin: meshes. cars.webp: colour, transparent where the paint of each car shows. cars-gloss.webp: roughness, metal, light.
import json
import struct
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

OUT = sys.argv[1]
K, SS = 150, 3  # Pixels per metre, and how much larger everything is drawn first.
LONG, WIDE, TALL = 5.2, 2.05, 2.3
SIDE, TOP, END = (0, 0), (0, TALL), (LONG, 0)
W, H = LONG + 2 * WIDE, TALL + WIDE  # One car in metres on the sheet.
SHEET = (int(W * K), int(H * K) * 3 + 160)

CARS = {
    'car': dict(
        top=[(2.1, 0.5), (2.07, 0.62), (1.98, 0.72), (1.8, 0.8), (1.4, 0.89), (1.0, 0.955), (0.9, 0.99), (0.6, 1.16), (0.3, 1.315), (0.1, 1.4), (-0.15, 1.45), (-0.6, 1.47), (-1.1, 1.445), (-1.45, 1.39), (-1.62, 1.33), (-1.8, 1.16), (-1.95, 0.97), (-2.0, 0.9), (-2.05, 0.75), (-2.08, 0.55)],
        belt=[(2.1, 0.48), (1.98, 0.68), (1.0, 0.87), (0, 0.91), (-1.2, 0.95), (-1.9, 0.93), (-2.08, 0.53)],
        half=0.885, tumble=0.36, wheels=(1.3, -1.25), radius=0.315, windows=[[(0.74, 0.97), (0.14, 1.325), (-0.34, 1.36), (-0.34, 0.955)], [(-0.42, 0.955), (-0.42, 1.36), (-1.05, 1.345), (-1.33, 1.25), (-1.5, 1.01), (-1.42, 0.975)]],
        doors=[0.86, -0.38, -1.2], screen=((0.84, 1.03), (0.17, 1.375)), back=((-1.66, 1.3), (-1.9, 1.02)), lights=(0.56, 0.72), tails=(0.68, 0.92), nose=2.1, tail=-2.08),
    'estate': dict(
        top=[(2.32, 0.5), (2.29, 0.6), (2.2, 0.69), (2.0, 0.77), (1.5, 0.86), (1.12, 0.925), (1.02, 0.95), (0.7, 1.12), (0.35, 1.3), (0.15, 1.385), (-0.15, 1.43), (-0.8, 1.45), (-1.5, 1.43), (-1.95, 1.38), (-2.08, 1.3), (-2.2, 1.12), (-2.28, 0.97), (-2.32, 0.86), (-2.36, 0.72), (-2.38, 0.55)],
        belt=[(2.32, 0.48), (2.2, 0.66), (1.1, 0.85), (0, 0.9), (-1.4, 0.94), (-2.2, 0.93), (-2.38, 0.53)],
        half=0.905, tumble=0.38, wheels=(1.45, -1.38), radius=0.325, windows=[[(0.86, 0.95), (0.2, 1.3), (-0.32, 1.345), (-0.32, 0.94)], [(-0.4, 0.94), (-0.4, 1.345), (-1.24, 1.34), (-1.24, 0.96)], [(-1.32, 0.965), (-1.32, 1.335), (-1.8, 1.3), (-2.02, 1.0)]],
        doors=[0.94, -0.36, -1.28], screen=((0.96, 0.99), (0.22, 1.355)), back=((-2.1, 1.27), (-2.25, 1.0)), lights=(0.55, 0.69), tails=(0.68, 0.94), nose=2.32, tail=-2.38),
    'van': dict(
        top=[(2.5, 0.5), (2.48, 0.72), (2.42, 0.9), (2.3, 1.02), (2.1, 1.11), (1.95, 1.19), (1.7, 1.5), (1.45, 1.8), (1.3, 1.95), (1.1, 2.04), (0.7, 2.08), (-1.2, 2.1), (-2.2, 2.08), (-2.38, 2.04), (-2.46, 1.9), (-2.5, 1.2), (-2.52, 0.55)],
        belt=[(2.5, 0.48), (2.42, 0.82), (1.9, 1.06), (1.0, 1.12), (-2.4, 1.12), (-2.52, 0.53)],
        half=0.965, tumble=0.13, wheels=(1.55, -1.45), radius=0.345, windows=[[(1.72, 1.2), (1.34, 1.74), (1.18, 1.82), (0.72, 1.84), (0.72, 1.18)]],
        doors=[1.72, 0.62, -0.5], screen=((1.88, 1.26), (1.38, 1.86)), back=None, lights=(0.66, 0.86), tails=(0.72, 1.12), nose=2.5, tail=-2.52),
}
T_NEAR = [0, 0.14, 0.34, 0.55, 0.78, 0.93, 1]
T_FAR = [0, 0.45, 0.8, 1]  # Side of the body from the sill up to the belt line.


def loft(c, row, far=False):
    """The body. The far version has about a third of the triangles."""
    T = T_FAR if far else T_NEAR
    top = np.array(c['top'][::-1])
    belt = np.array(c['belt'][::-1])
    z0, z1, R = c['tail'], c['nose'], c['radius'] + 0.055
    stations = set(np.round(top[:, 0], 3))
    for w in c['wheels']:
        stations |= set(np.round(w + R * np.cos(np.linspace(0, np.pi, 5 if far else 15)), 3)) | {round(w - R - 0.01, 3), round(w + R + 0.01, 3)}
    stations |= set(np.round(np.linspace(z0 + 0.6, z1 - 0.6, 3 if far else 12), 3))
    ends = (0, 0.1, 0.35) if far else (0, 0.012, 0.035, 0.07, 0.12, 0.19, 0.28, 0.4)
    stations |= {round(z0 + d, 3) for d in ends} | {round(z1 - d * 1.3, 3) for d in ends}
    Z = sorted(stations)
    Z = [z for i, z in enumerate(Z) if i == 0 or z - Z[i - 1] > (0.05 if far else 0.006)]
    Z[-1] = z1
    rows = []
    for z in Z:
        yt, yb = np.interp(z, top[:, 0], top[:, 1]), np.interp(z, belt[:, 0], belt[:, 1])
        yb = min(yb, yt - 0.015)
        # Seen from above the corners are round, and the whole car narrows a little towards both ends.
        back, ahead = z - z0, z1 - z
        d, reach, least = (back, 0.3, 0.84) if back < ahead else (ahead, 0.52, 0.72)
        w = c['half'] * (least + (1 - least) * np.sqrt(1 - (1 - min(d / reach, 1)) ** 2)) * (1 - 0.05 * (1 - min(d / 1.3, 1)) ** 2)
        y0 = 0.2 + 0.12 * (1 - min(d / 0.5, 1)) ** 1.5
        for wheel in c['wheels']:
            if abs(z - wheel) < R:
                y0 = max(y0, c['radius'] + np.sqrt(R * R - (z - wheel) ** 2))
        p = []
        for t in T:
            y = y0 + (yb - y0) * t
            shape = np.interp(y, [0.2, 0.32, 0.55, 0.72, 0.9, 1.15], [0.95, 0.985, 1, 0.995, 0.965, 0.95])
            p.append((w * shape, y))
        xb = p[-1][0]
        rise = yt - yb
        xt = xb - c['tumble'] * rise - 0.02
        edge = min(rise * 0.35, 0.07)
        p += [(xb - 0.02 - (xb - xt) * 0.45, yb + rise * 0.5), (xt + edge * 0.1, yt - edge), (xt - edge * 0.9, yt - edge * 0.25), (xt * 0.55, yt + 0.012), (0, yt + 0.02)]
        # Bumpers stand out a little.
        out_ = 0.055 * (1 - min(d / 0.42, 1)) * (-1 if back < ahead else 1)
        bump = lambda y: np.interp(y, [0.26, 0.31, 0.46, 0.51], [0, 1, 1, 0])
        rows.append([(x + 0.02 * (x > 0) * bump(y) * (d < 0.42), y, z + out_ * bump(y)) for x, y in p])
    # Front and back close in the middle, slightly rounded.
    first, final = rows[0], rows[-1]
    for k, more in ((0.55, 0.02), (0, 0.032)):
        rows.insert(0, [(x * k, y, z - more) for x, y, z in first])
        rows.append([(x * k, y, z + more) for x, y, z in final])
    P = np.array(rows)
    n, m, _ = P.shape
    pos, uv, tri = [], [], []
    region = []

    def smooth():
        N = np.zeros_like(P)
        for i in range(n - 1):
            for j in range(m - 1):
                a, b, c2, d = P[i, j], P[i + 1, j], P[i + 1, j + 1], P[i, j + 1]
                f = np.cross(c2 - a, d - b)
                for q in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)):
                    N[q] += f
        N[:, -1, 0] = 0
        N[0, :, 0] = N[-1, :, 0] = 0
        return N / np.maximum(np.linalg.norm(N, axis=2, keepdims=True), 1e-9)

    N = smooth()
    if N[n // 2, 3, 0] < 0:
        N = -N
    place = {
        'side': lambda p: (SIDE[0] + (z1 + 0.15 - p[2]), SIDE[1] + TALL - 0.05 - p[1]),
        'top': lambda p: (TOP[0] + (z1 + 0.15 - p[2]), TOP[1] + WIDE / 2 + p[0]),
        'front': lambda p: (END[0] + WIDE / 2 + p[0], END[1] + TALL - 0.05 - p[1]),
        'back': lambda p: (END[0] + WIDE + WIDE / 2 - p[0], END[1] + TALL - 0.05 - p[1]),
    }
    seen, out = {}, []

    def vertex(p, nor, where, key):
        k = (key, where)
        if k not in seen:
            u, v = place[where](p) if isinstance(where, str) else where
            seen[k] = len(out)
            out.append((p, nor, (u / W, (v * K + row * int(H * K)) / SHEET[1])))
        return seen[k]

    for s in (1, -1):
        flip = np.array((s, 1, 1))
        for i in range(n - 1):
            for j in range(m - 1):
                q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
                f = sum(N[a] for a in q) / 4
                where = 'front' if f[2] > 0.66 else 'back' if f[2] < -0.62 else 'side' if j < len(T) + 1 else 'top'
                ids = [vertex(P[a] * flip, N[a] * flip, where, (a, s)) for a in q]
                order = [ids[0], ids[3], ids[2], ids[0], ids[2], ids[1]] if s < 0 else [ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]]
                a, b, c2 = (out[o][0] for o in order[:3])
                if np.dot(np.cross(b - a, c2 - a), f * flip) < 0:
                    order = [order[k] for k in (0, 2, 1, 3, 5, 4)]
                tri += order
        if far:
            continue
        # Inside of the wheel arches, and the floor.
        dark = (0.02, TALL + 0.02)
        for wheel in c['wheels']:
            arc = [(wheel + R * np.cos(a), c['radius'] + R * np.sin(a)) for a in np.linspace(-0.3, np.pi + 0.3, 13)]
            for k in range(12):
                (za, ya), (zb, yb) = arc[k], arc[k + 1]
                x0, x1 = s * c['half'] * 0.992, s * c['half'] * 0.55
                pts = [(x0, ya, za), (x1, ya, za), (x1, yb, zb), (x0, yb, zb)]
                mid = np.array((0, c['radius'] - (ya + yb) / 2, wheel - (za + zb) / 2))
                ids = []
                for p in pts:
                    ids.append(len(out))
                    out.append((np.array(p), mid / np.linalg.norm(mid), (dark[0] / W, (dark[1] * K + row * int(H * K)) / SHEET[1])))
                a, b, c2 = (out[o][0] for o in ids[:3])
                o = [0, 1, 2, 0, 2, 3] if np.dot(np.cross(b - a, c2 - a), mid) > 0 else [0, 2, 1, 0, 3, 2]
                tri += [ids[k2] for k2 in o]
                centre = len(out)
                for p in ((x1, c['radius'], wheel), (x1, ya, za), (x1, yb, zb)):
                    out.append((np.array(p), np.array((s, 0, 0)), (dark[0] / W, (dark[1] * K + row * int(H * K)) / SHEET[1])))
                a, b, c2 = (out[centre + o2][0] for o2 in range(3))
                tri += [centre, centre + 1, centre + 2] if np.cross(b - a, c2 - a)[0] * s > 0 else [centre, centre + 2, centre + 1]
    if far:
        return out, tri
    # A mirror on each side.
    paint = (0.06, TALL + 0.06)
    for s in (1, -1):
        zc, yc = c['doors'][0] - 0.16, np.interp(c['doors'][0] - 0.16, belt[:, 0], belt[:, 1]) + 0.09
        xc = s * (c['half'] + 0.045)
        rings = []
        for a in np.linspace(0, np.pi, 6):
            ring = []
            for b in np.linspace(0, 2 * np.pi, 9):
                d = np.array((np.cos(a) * s, np.sin(a) * np.sin(b), np.sin(a) * np.cos(b)))
                ids = len(out)
                out.append((np.array((xc, yc, zc)) + d * (0.1, 0.07, 0.045), d, (paint[0] / W, (paint[1] * K + row * int(H * K)) / SHEET[1])))
                ring.append(ids)
            rings.append(ring)
        for r0, r1 in zip(rings, rings[1:]):
            for k in range(8):
                quad = [r0[k], r1[k], r1[k + 1], r0[k + 1]]
                o = [0, 1, 2, 0, 2, 3]
                a, b, c2 = (out[quad[q]][0] for q in (0, 1, 2))
                d, e = (out[quad[q]][0] for q in (2, 3))
                f = np.cross(b - a, c2 - a) + np.cross(d - a, e - a)
                if np.dot(f, out[quad[0]][1] + out[quad[2]][1]) < 0:
                    o = [0, 2, 1, 0, 3, 2]
                tri += [quad[q] for q in o]
    return out, tri


def wheel(far=False):
    """Radius one, standing like a wheel, outside towards +x. Scaled by the game."""
    out, tri = [], []
    profile = [(0.02, 0.0), (0.1, 0.62), (0.2, 0.69), (0.28, 0.72), (0.34, 0.9), (0.28, 0.99), (0.0, 1.0), (-0.28, 0.99), (-0.34, 0.9), (-0.3, 0.6)]
    if far:
        profile = [(0.02, 0.0), (0.3, 0.92), (0.0, 1.0)]
    cx, cy, r = 80, SHEET[1] - 80, 74
    nor = []
    for k, (x, rad) in enumerate(profile):
        a, b = profile[max(0, k - 1)], profile[min(len(profile) - 1, k + 1)]
        d = np.array((b[0] - a[0], b[1] - a[1]))
        nor.append(np.array((d[1], -d[0])) / np.linalg.norm(d))
    m = 9 if far else 20
    for k, (x, rad) in enumerate(profile):
        for i in range(m + 1):
            a = 2 * np.pi * i / m
            show = min(rad, 0.97) if k < (1 if far else 6) else 0.97
            out.append((np.array((x, np.sin(a) * rad, np.cos(a) * rad)), np.array((nor[k][0], nor[k][1] * np.sin(a), nor[k][1] * np.cos(a))), ((cx + np.cos(a) * show * r) / SHEET[0], (cy - np.sin(a) * show * r) / SHEET[1])))
    for k in range(len(profile) - 1):
        for i in range(m):
            a, b = k * (m + 1) + i, (k + 1) * (m + 1) + i
            tri += [a, b, b + 1, a, b + 1, a + 1]
    mid = 0 if far else 6
    p = [out[t][0] for t in tri[m * mid * 3:m * mid * 3 + 3]]
    n = out[tri[m * mid * 3]][1]
    if np.dot(np.cross(p[1] - p[0], p[2] - p[0]), n) < 0:
        tri = [tri[i + o] for i in range(0, len(tri), 3) for o in (0, 2, 1)]
    return out, tri


# ---------- The picture ----------

big = (SHEET[0] * SS, SHEET[1] * SS)
colour = Image.new('RGBA', big, (0, 0, 0, 0))  # Paint everywhere to begin with.
gloss = Image.new('RGB', big, (62, 40, 0))
dc, dg = ImageDraw.Draw(colour), ImageDraw.Draw(gloss)
GLASS, RUBBER, CHROME, PLASTIC = ((40, 47, 50), (12, 0, 0)), ((20, 20, 21), (190, 0, 0)), ((190, 194, 196), (50, 255, 0)), ((34, 35, 36), (140, 0, 0))
SEAT = ((20, 23, 25), (12, 0, 0))
GAP = ((14, 14, 15), (170, 0, 0))
LAMP, TAIL, AMBER = ((224, 230, 234), (24, 90, 255)), ((140, 10, 12), (40, 0, 128)), ((210, 110, 20), (40, 0, 0))


def poly(points, made, outline=None):
    q = [(x * K * SS, y * K * SS) for x, y in points]
    dc.polygon(q, fill=(*made[0], 255))
    dg.polygon(q, fill=made[1])
    if outline:
        line(points + points[:1], *outline)


def line(points, made, width):
    q = [(x * K * SS, y * K * SS) for x, y in points]
    w = max(1, int(width * K * SS))
    dc.line(q, fill=(*made[0], 255), width=w, joint='curve')
    dg.line(q, fill=made[1], width=w, joint='curve')


def rounded(x0, y0, x1, y1, r, made, outline=None):
    a = [v * K * SS for v in (x0, y0, x1, y1)]
    dc.rounded_rectangle(a, r * K * SS, fill=(*made[0], 255))
    dg.rounded_rectangle(a, r * K * SS, fill=made[1])
    if outline:
        dc.rounded_rectangle(a, r * K * SS, outline=(*outline[0][0], 255), width=int(outline[1] * K * SS))


def draw(c, row, name):
    oy = row * int(H * K) / K
    z1 = c['nose']
    side = lambda z, y: (z1 + 0.15 - z, oy + TALL - 0.05 - y)
    above = lambda z, x: (z1 + 0.15 - z, oy + TALL + WIDE / 2 + x)
    front = lambda x, y: (LONG + WIDE / 2 + x, oy + TALL - 0.05 - y)
    back = lambda x, y: (LONG + WIDE * 1.5 + x, oy + TALL - 0.05 - y)
    poly([(0, oy + TALL), (0.045, oy + TALL), (0.045, oy + TALL + 0.045), (0, oy + TALL + 0.045)], ((10, 10, 10), (230, 0, 0)))
    R = c['radius'] + 0.055
    # Side: windows, doors, handles, sill.
    for window in c['windows']:
        poly([side(*p) for p in window], GLASS, (RUBBER, 0.035))
        # Seats behind the glass.
        xs = [p[0] for p in window]
        for seat in np.arange(max(xs) - 0.62, min(xs) + 0.15, -0.82):
            floor = np.interp(seat, np.array(c['belt'][::-1])[:, 0], np.array(c['belt'][::-1])[:, 1]) + (0.1 if name != 'van' else 0.14)
            rounded(*side(seat + 0.1, floor + 0.07), *side(seat - 0.14, floor - 0.02), 0.03, SEAT)
            rounded(*side(seat + 0.02, floor + 0.2), *side(seat - 0.1, floor + 0.08), 0.03, SEAT)
    belt = np.array(c['belt'][::-1])
    at = lambda z: np.interp(z, belt[:, 0], belt[:, 1])
    line([side(z, at(z) + 0.035) for z in np.linspace(c['windows'][-1][-1][0], c['windows'][0][0][0], 20)], CHROME if name == 'estate' else RUBBER, 0.018)
    for i, z in enumerate(c['doors']):
        low = 0.3
        if any(abs(z - w) < R + 0.05 for w in c['wheels']):
            low = 0.72
        line([side(z, low), side(z + 0.01, at(z) + 0.02)], GAP, 0.012)
    line([side(c['doors'][0], 0.3), side(c['doors'][1] if name == 'car' else c['doors'][-1], 0.3)], GAP, 0.012)
    for z in c['doors'][1:]:
        rounded(*side(z + 0.24, at(z) - 0.06), *side(z + 0.08, at(z) - 0.095), 0.015, ((70, 72, 74), (60, 200, 0)))
    poly([side(c['wheels'][0] - R, 0.19), side(c['wheels'][1] + R, 0.19), side(c['wheels'][1] + R, 0.27), side(c['wheels'][0] - R, 0.27)], PLASTIC)
    for w in c['wheels']:
        arc = [side(w + (R + 0.01) * np.cos(a), c['radius'] + (R + 0.01) * np.sin(a)) for a in np.linspace(-0.2, np.pi + 0.2, 24)]
        line(arc, GAP if name != 'van' else PLASTIC, 0.03 if name != 'van' else 0.07)
    for z, s in ((c['nose'], 1), (c['tail'], -1)):
        poly([side(z + 0.1 * s, 0.1), side(z + 0.1 * s, 0.33), side(z - 0.42 * s, 0.33), side(z - 0.42 * s, 0.1)], PLASTIC)
        line([side(z + 0.1 * s, 0.5), side(z - 0.35 * s, 0.5), side(z - 0.35 * s, 0.68)], GAP, 0.01)
    y0, y1 = c['lights']
    poly([side(c['nose'] + 0.1, y0), side(c['nose'] + 0.1, y1 + 0.02), side(c['nose'] - 0.34, y1 + 0.03), side(c['nose'] - 0.2, y0 + 0.02)], LAMP, (GAP, 0.008))
    poly([side(c['nose'] - 0.22, y0 + 0.03), side(c['nose'] - 0.33, y1 + 0.02), side(c['nose'] - 0.27, y1 + 0.02), side(c['nose'] - 0.17, y0 + 0.03)], AMBER)
    t0, t1 = c['tails']
    poly([side(c['tail'] - 0.1, t0), side(c['tail'] - 0.1, t1), side(c['tail'] + 0.24, t1 - 0.01), side(c['tail'] + 0.15, t0 + 0.02)], TAIL, (GAP, 0.008))
    if name == 'van':
        line([side(0.5, 1.02), side(-2.3, 1.02)], GAP, 0.02)
        line([side(0.55, 0.34), side(0.55, 1.95), side(-0.7, 1.95), side(-0.7, 0.34)], GAP, 0.012)
    # From above: windscreen, bonnet lines, rear window, roof.
    (za, _), (zb, _) = c['screen']
    wa, wb = c['half'] * 0.84, c['half'] * (0.72 if name != 'van' else 0.8)
    poly([above(za, -wa), above(za + 0.06, 0), above(za, wa), above(zb, wb), above(zb + 0.03, 0), above(zb, -wb)], GLASS, (RUBBER, 0.045))
    for x in (-0.5, 0.05):
        line([above(za - 0.02, x), above(za - 0.14, x + 0.52)], RUBBER, 0.014)
    line([above(za + 0.1, -wa), above(c['nose'] - 0.16, -wa * 0.86), above(c['nose'] - 0.12, 0), above(c['nose'] - 0.16, wa * 0.86), above(za + 0.1, wa)], GAP, 0.011)
    for s in (-1, 1):
        line([above(zb - 0.08, s * wb * 0.98), above(c['tail'] + 0.5, s * wb * 0.94)], PLASTIC, 0.02)
    (_, ya), (_, yb) = c['screen']
    poly([front(-wa, ya), front(0, ya - 0.03), front(wa, ya), front(wb, yb), front(0, yb + 0.02), front(-wb, yb)], GLASS, (RUBBER, 0.045))
    if c['back']:
        (ya, yb) = (c['back'][0][1], c['back'][1][1])
        for view in (lambda x, y: back(x, y), lambda x, y: above(np.interp(y, [yb, ya], [c['back'][1][0], c['back'][0][0]]), x)):
            poly([view(-0.56, ya), view(0.56, ya), view(0.66, yb), view(-0.66, yb)], GLASS, (RUBBER, 0.035))
            for x in (-0.33, 0.33):
                rounded(*view(x - 0.13, yb + 0.16), *view(x + 0.13, yb + 0.03), 0.03, SEAT) if view(0, 1)[1] > view(0, 1.1)[1] else None
        line([back(-0.1, yb + 0.01), back(0.34, yb + 0.06)], RUBBER, 0.014)
    else:
        for s in (-1, 1):
            poly([back(s * 0.1, 1.82), back(s * 0.74, 1.82), back(s * 0.76, 1.3), back(s * 0.1, 1.3)], GLASS, (RUBBER, 0.03))
        line([back(0, 0.36), back(0, 2.1)], GAP, 0.014)
    # Front: grille, lamps, intake, plate.
    half = c['half']
    poly([front(-half * 1.1, 0.1), front(half * 1.1, 0.1), front(half * 1.1, 0.33), front(-half * 1.1, 0.33)], PLASTIC)
    rounded(*front(-0.42, 0.43), *front(0.42, 0.24), 0.04, GAP)
    g0, g1 = y0 + 0.02, y1 - 0.02
    rounded(*front(-0.36, g1), *front(0.36, g0), 0.03, GAP, (CHROME, 0.014))
    for y in np.linspace(g0 + 0.03, g1 - 0.03, 4):
        line([front(-0.34, y), front(0.34, y)], ((60, 62, 63), (80, 200, 0)), 0.009)
    mx, my = front(0, (g0 + g1) / 2)
    a = [v * K * SS for v in (mx - 0.05, my - 0.05, mx + 0.05, my + 0.05)]
    dc.ellipse(a, fill=(*CHROME[0], 255))
    dg.ellipse(a, fill=CHROME[1])
    for s in (-1, 1):
        poly([front(s * 0.4, y0 + 0.02), front(s * 0.44, y1), front(s * half * 1.05, y1 + 0.03), front(s * half * 1.05, y0)], LAMP, (GAP, 0.01))
        for x in (0.53, 0.67):
            bx, by = front(s * x, (y0 + y1) / 2 + 0.01)
            r = 0.05
            a = [v * K * SS for v in (bx - r, by - r, bx + r, by + r)]
            dc.ellipse(a, fill=(250, 250, 250, 255), outline=(90, 96, 100, 255), width=3 * SS)
    font = ImageFont.load_default(size=int(0.085 * K * SS))
    for view, y in ((front, 0.45), (back, 0.52 if name != 'van' else 0.6)):
        rounded(*view(-0.26, y + 0.055), *view(0.26, y - 0.055), 0.012, ((232, 232, 228), (110, 0, 0)), (GAP, 0.006))
        rounded(*view(-0.26, y + 0.055), *view(-0.215, y - 0.055), 0.01, ((20, 50, 150), (110, 0, 0)))
        px, py = view(0.02, y)
        dc.text((px * K * SS, py * K * SS), {'car': 'LN  A 417', 'estate': 'LN  HK 82', 'van': 'LN  D 1905'}[name], fill=(20, 20, 22, 255), font=font, anchor='mm')
    # Back: lamps, bumper, lid, handle, reflectors, exhaust.
    low = 0.38 if name != 'van' else 0.5
    poly([back(-half * 1.1, 0.1), back(half * 1.1, 0.1), back(half * 1.1, low), back(-half * 1.1, low)], PLASTIC)
    line([back(-half, low + 0.005), back(half, low + 0.005)], GAP, 0.012)
    for s in (-1, 1):
        rounded(*back(s * 0.62 - 0.1, 0.345), *back(s * 0.62 + 0.1, 0.305), 0.01, TAIL)
    if name != 'van':
        line([back(-0.66, 0.6), back(0.66, 0.6)], GAP, 0.012)
        rounded(*back(-0.3, 0.665), *back(0.3, 0.635), 0.01, CHROME)
        rounded(*back(-0.13, c['back'][0][1] + 0.035), *back(0.13, c['back'][0][1] + 0.012), 0.005, TAIL)
        for x in (0.42, 0.5):
            bx, by = back(-x, 0.25)
            a = [v * K * SS for v in (bx - 0.03, by - 0.03, bx + 0.03, by + 0.03)]
            dc.ellipse(a, fill=(8, 8, 8, 255), outline=(*CHROME[0], 255), width=3 * SS)
    else:
        for s in (-1, 1):
            # Hinges, and the edge of a pressed panel.
            for y in (0.72, 1.16, 1.88):
                rounded(*back(s * 0.86 - 0.035, y + 0.035), *back(s * 0.86 + 0.035, y - 0.035), 0.01, PLASTIC)
            line([back(s * 0.15, 1.22), back(s * 0.68, 1.22), back(s * 0.68, 0.74), back(s * 0.15, 0.74), back(s * 0.15, 1.22)], ((30, 30, 32), (120, 0, 0)), 0.008)
        line([back(-half, 0.66), back(half, 0.66)], GAP, 0.01)
        rounded(*back(0.04, 1.12), *back(0.1, 0.9), 0.015, PLASTIC)
        rounded(*back(-0.14, 2.03), *back(0.14, 2.005), 0.005, TAIL)
    for s in (-1, 1):
        x = 0.52 if name != 'van' else 0.74
        poly([back(s * x, t0), back(s * x, t1 - 0.02), back(s * half * 1.05, t1), back(s * half * 1.05, t0)], TAIL, (GAP, 0.01))
        m = (t0 + t1) / 2
        poly([back(s * (x + 0.05), m - 0.03), back(s * (x + 0.05), m + 0.02), back(s * half * 1.0, m + 0.02), back(s * half * 1.0, m - 0.03)], ((220, 214, 206), (40, 0, 0)))
        if name != 'van':
            line([back(s * 0.66, 0.44), back(s * 0.68, 0.98)], GAP, 0.01)


for n, (name, c) in enumerate(CARS.items()):
    draw(c, n, name)
# The wheel: tyre, rim, five double spokes.
cx, cy, r = 80 * SS, (SHEET[1] - 80) * SS, 74 * SS
disc = lambda rad, col, gl: (dc.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], fill=(*col, 255)), dg.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], fill=gl))
dc.rectangle([0, cy - r - 4 * SS, cx + r + 4 * SS, big[1]], fill=(24, 24, 25, 255))
dg.rectangle([0, cy - r - 4 * SS, cx + r + 4 * SS, big[1]], fill=(210, 0, 0))
disc(r, (27, 27, 28), (205, 0, 0))
disc(r * 0.72, (150, 153, 156), (70, 230, 0))
disc(r * 0.64, (16, 16, 17), (180, 0, 0))
disc(r * 0.45, (70, 60, 56), (110, 200, 0))
for k in range(5):
    for side_ in (-0.13, 0.13):
        a = k * 2 * np.pi / 5 + side_
        dc.line([cx, cy, cx + np.cos(a) * r * 0.68, cy + np.sin(a) * r * 0.68], fill=(168, 171, 174, 255), width=int(r * 0.1))
        dg.line([cx, cy, cx + np.cos(a) * r * 0.68, cy + np.sin(a) * r * 0.68], fill=(70, 230, 0), width=int(r * 0.1))
disc(r * 0.17, (150, 153, 156), (70, 230, 0))
disc(r * 0.09, (40, 41, 42), (100, 100, 0))

small = (1024, round(SHEET[1] * 1024 / SHEET[0]))
# Colour is multiplied by its own opacity, so edges stay clean when the picture is made smaller.
a = np.asarray(colour, np.float32).copy()
a[..., :3] *= a[..., 3:] / 255
Image.fromarray(np.uint8(a)).resize(small, Image.BOX).save(f'{OUT}/cars.webp', quality=88, method=6, exact=True)
gloss.resize(small, Image.LANCZOS).save(f'{OUT}/cars-gloss.webp', quality=84, method=6)

header, blocks, at = {}, [], 0
order = list(CARS)
for name in [*CARS, 'wheel', *(f'{k}-far' for k in CARS), 'wheel-far']:
    near, far = name.removesuffix('-far'), name.endswith('-far')
    c = CARS.get(near)
    out, tri = loft(c, order.index(near), far) if c else wheel(far)
    parts = {
        'pos': np.round(np.array([o[0] for o in out]) * 8192).astype('<i2'),
        'nor': np.round(np.array([(*o[1], 0) for o in out]) * 127).astype('i1'),
        'uv': np.round(np.clip([o[2] for o in out], 0, 1) * 65535).astype('<u2'),
        'index': np.array(tri, '<u2'),
    }
    header[name] = {}
    for key, array in parts.items():
        data = array.tobytes()
        header[name][key] = [at, int(array.size)]
        data += b'\0' * (-len(data) % 4)
        blocks.append(data)
        at += len(data)
    if c:
        header[name].update(wheels=c['wheels'], radius=c['radius'], track=round(c['half'] - 0.1, 3))
    print(name, len(out), len(tri) // 3)
text = json.dumps(header, separators=(',', ':')).encode()
text += b' ' * (-len(text) % 4)
open(f'{OUT}/cars.bin', 'wb').write(struct.pack('<I', len(text)) + text + b''.join(blocks))
