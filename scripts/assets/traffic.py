# Turns the "Generic passenger car pack" by comrade1280 (Sketchfab, CC BY 4.0) into the cars of the town.
#
#   python traffic.py <pack.glb> <output folder>
#
# Needs bpy, numpy and pillow. Writes cars.bin (bodies and one wheel, near and far), cars.webp (colour; where it
# is see-through the paint of each car shows) and cars-gloss.webp (roughness, metal, glow).
import json
import math
import os
import struct
import sys
import tempfile

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from PIL import Image, ImageDraw, ImageFont

SOURCE, OUT = sys.argv[1:3]
CARS = {'car': 'Hatchback', 'estate': 'Wagon', 'sedan': 'Sedan', 'compact': 'Compact', 'van': 'minivan'}
PLATES = {'car': 'LN A 417', 'estate': 'LN HK 82', 'sedan': 'LN M 2306', 'compact': 'LN E 75', 'van': 'LN D 1905'}
TILE = 640
GRID = (2, 4)
FAR = 1100
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SOURCE)
scene = [o for o in bpy.data.objects if o.type == 'MESH']


def picture(material, which):
    tree = bpy.data.materials[material].node_tree
    nodes = [n for n in tree.nodes if n.type == 'TEX_IMAGE']
    node = next(n for n in nodes if any((l.to_socket.name == 'Base Color') == (which == 'colour') for l in n.outputs[0].links))
    with tempfile.TemporaryDirectory() as folder:
        node.image.filepath_raw = f'{folder}/a.png'
        node.image.file_format = 'PNG'
        node.image.save()
        return Image.open(f'{folder}/a.png').convert('RGB').resize((TILE, TILE), Image.LANCZOS)


linear = lambda a: np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
srgb = lambda a: np.where(a <= 0.0031308, a * 12.92, 1.055 * np.maximum(a, 1e-6) ** (1 / 2.4) - 0.055)


def unpaint(image):
    """Splits a painted picture into how much paint shows (shading included) and everything that is not paint."""
    a = linear(np.asarray(image, np.float32) / 255)
    spread = a.max(2) - a.min(2)
    strong = a[spread >= np.quantile(spread, 0.8)]
    paint = np.median(strong, axis=0)
    hi, lo = int(paint.argmax()), int(paint.argmin())
    amount = np.clip((a[..., hi] - a[..., lo]) / (paint[hi] - paint[lo]), 0, 1)
    rest = np.clip(a - amount[..., None] * paint, 0, 1)
    rest *= np.clip(1 - amount[..., None] * 16, 0, 1)
    amount = amount ** 0.45  # The game adds its own shade, so most of the painted one goes.
    return np.dstack([srgb(rest), 1 - amount])


colour = np.zeros((GRID[1] * TILE, GRID[0] * TILE, 4), np.float32)
gloss = np.zeros((GRID[1] * TILE, GRID[0] * TILE, 3), np.float32)
place = lambda n: ((n % GRID[0]) * TILE, (n // GRID[0]) * TILE)


def put(n, rgba, rough):
    x, y = place(n)
    colour[y:y + TILE, x:x + TILE] = rgba
    gloss[y:y + TILE, x:x + TILE] = rough


material_of = lambda part: next(o for o in scene if part in o.name).data.materials[0].name
for n, (name, part) in enumerate(CARS.items()):
    body = material_of('minivan body_Body' if name == 'van' else f'{part} Body_Body')
    rgba = unpaint(picture(body, 'colour'))
    made = np.asarray(picture(body, 'rough'), np.float32) / 255
    rough = np.clip(made[..., 1], 0.24, 0.85)
    put(n, rgba, np.dstack([rough, made[..., 2] * (rgba[..., 3] > 0.5), np.zeros_like(rough)]))
lamps = np.asarray(picture('Optics', 'colour'), np.float32) / 255
red = (lamps[..., 0] > lamps[..., 2] * 2) & (lamps[..., 0] > lamps[..., 1] * 2.5)
white = lamps.min(2) > 0.55
put(5, np.dstack([lamps, np.ones_like(red)]), np.dstack([np.full_like(lamps[..., 0], 0.16), np.zeros_like(red), red * 0.5 + white * 1.0]))
wheel = material_of('Wheel_A_Wheel')
rim = np.asarray(picture(wheel, 'rough'), np.float32) / 255
put(6, np.dstack([np.clip(np.asarray(picture(wheel, 'colour'), np.float32) / 255 * 1.25 + 0.035, 0, 1), np.ones((TILE, TILE))]), np.dstack([np.clip(rim[..., 1], 0.3, 0.85), rim[..., 2], np.zeros((TILE, TILE))]))
# The last tile: glass, plain paint, and number plates.
x, y = place(7)
last = Image.new('RGB', (TILE, TILE), (30, 30, 31))
draw = ImageDraw.Draw(last)
draw.rectangle([0, 0, 199, 199], fill=(40, 47, 50))
font = ImageFont.load_default(size=62)
spot = {}
for i, (name, text) in enumerate(PLATES.items()):
    top = 210 + i * 84
    draw.rounded_rectangle([8, top, 376, top + 78], 8, fill=(226, 226, 221), outline=(20, 20, 20), width=3)
    draw.rounded_rectangle([8, top, 42, top + 78], 8, fill=(18, 46, 146))
    draw.text((210, top + 39), text, fill=(18, 18, 20), font=font, anchor='mm')
    spot[name] = [(x + 8) / (GRID[0] * TILE), (y + top) / (GRID[1] * TILE), (x + 376) / (GRID[0] * TILE), (y + top + 78) / (GRID[1] * TILE)]
block = np.dstack([np.asarray(last, np.float32) / 255, np.ones((TILE, TILE))])
block[0:200, 220:420] = 0
made = np.zeros((TILE, TILE, 3))
made[...] = (0.5, 0, 0)
made[0:200, 0:200] = (12 / 255, 0, 0)
made[0:200, 220:420] = (0.24, 0, 0)
put(7, block, made)
GLASS = ((x + 100) / (GRID[0] * TILE), (y + 100) / (GRID[1] * TILE))
PAINT = ((x + 320) / (GRID[0] * TILE), (y + 100) / (GRID[1] * TILE))


def corners(obj, frame, uv):
    """Every triangle of a mesh in the frame of its car: position, normal, place on the sheet."""
    mesh = obj.data
    mesh.calc_loop_triangles()
    whole = frame @ obj.matrix_world
    turn = whole.to_3x3().inverted().transposed()
    layer = mesh.uv_layers.active
    out = []
    for triangle in mesh.loop_triangles:
        t = []
        for loop in triangle.loops:
            p = whole @ mesh.vertices[mesh.loops[loop].vertex_index].co
            n = (turn @ mesh.corner_normals[loop].vector).normalized()
            t.append((p, n, uv(layer.data[loop].uv if layer else (0, 0), p, n)))
        out.append(t)
    return out


def sheet(n):
    x, y = place(n)
    return lambda uv, p, no: ((x + (uv[0] % 1 if not 0 <= uv[0] <= 1 else uv[0]) * TILE) / (GRID[0] * TILE), (y + (1 - (uv[1] % 1 if not 0 <= uv[1] <= 1 else uv[1])) * TILE) / (GRID[1] * TILE))


def panes(triangles):
    """Triangles that hang together."""
    root = {}

    def find(a):
        while root.setdefault(a, a) != a:
            a = root[a]
        return a

    key = lambda p: tuple(round(v, 3) for v in p)
    for t in triangles:
        for c in t[1:]:
            root[find(key(c[0]))] = find(key(t[0][0]))
    groups = {}
    for t in triangles:
        groups.setdefault(find(key(t[0][0])), []).append(t)
    return groups.values()


def shown(triangles):
    """Only what can be seen from outside is worth drawing."""
    verts = [c[0] for t in triangles for c in t]
    tree = BVHTree.FromPolygons(verts, [(i, i + 1, i + 2) for i in range(0, len(verts), 3)])
    ways = []
    for i in range(140):
        h = 1 - 2 * (i + 0.5) / 140
        r = math.sqrt(1 - h * h)
        ways.append(Vector((r * math.cos(i * 2.39996), h, r * math.sin(i * 2.39996))))
    ways = [w for w in ways if w.y > -0.25]
    keep = []
    for t in triangles:
        mid = (t[0][0] + t[1][0] + t[2][0]) / 3
        n = (t[1][0] - t[0][0]).cross(t[2][0] - t[0][0])
        if n.length < 1e-9:
            continue
        n.normalize()
        spots = [mid] + [mid * 0.3 + c[0] * 0.7 for c in t]
        if any(tree.ray_cast(s + n * 0.002, w)[0] is None for w in ways if w.dot(n) > 0.02 for s in spots):
            keep.append(t)
    return keep


def fewer(triangles, count):
    """A light version for the distance."""
    verts, faces, uvs, seen = [], [], [], {}
    for t in triangles:
        f = []
        for p, n, uv in t:
            key = tuple(round(v, 4) for v in p)
            if key not in seen:
                seen[key] = len(verts)
                verts.append(key)
            f.append(seen[key])
        if len(set(f)) == 3:
            faces.append(f)
            uvs += [c[2] for c in t]
    mesh = bpy.data.meshes.new('far')
    mesh.from_pydata(verts, [], faces)
    layer = mesh.uv_layers.new()
    for i, uv in enumerate(uvs):
        layer.data[i].uv = uv
    obj = bpy.data.objects.new('far', mesh)
    bpy.context.collection.objects.link(obj)
    m = obj.modifiers.new('less', 'DECIMATE')
    m.ratio = count / len(faces)
    m.use_collapse_triangulate = True
    done = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    done.shade_smooth()
    done.set_sharp_from_angle(angle=0.7)
    o = bpy.data.objects.new('done', done)
    return corners(o, Matrix(), lambda uv, p, n: tuple(uv))


def pack(triangles):
    table, pos, nor, uvs, index = {}, [], [], [], []
    for t in triangles:
        for p, n, uv in t:
            key = (*(round(v * 8192) for v in p), *(round(v * 127) for v in n), *(round(max(0, min(1, v)) * 65535) for v in uv))
            if key not in table:
                table[key] = len(pos)
                pos.append(key[:3])
                nor.append((*key[3:6], 0))
                uvs.append(key[6:])
            index.append(table[key])
    return {'pos': np.array(pos, '<i2'), 'nor': np.array(nor, 'i1'), 'uv': np.array(uvs, '<u2'), 'index': np.array(index, '<u2')}


K = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))  # z up to y up
header, blocks = {}, []
at = 0


def write(name, triangles, **extra):
    global at
    header[name] = dict(extra)
    for key, array in pack(triangles).items():
        data = array.tobytes()
        header[name][key] = [at, int(array.size)]
        data += b'\0' * (-len(data) % 4)
        blocks.append(data)
        at += len(data)
    print(name, len(triangles), 'triangles', extra)


wheels_done = False
for n, (name, part) in enumerate(CARS.items()):
    mine = [o for o in scene if o.name.lower().startswith(f'{part.lower()} body_')]
    body = next(o for o in mine if '_Body_0' in o.name[-9:])
    box = [body.matrix_world @ Vector(c) for c in body.bound_box]
    middle = sum(box, Vector()) / 8
    rest = [o for o in scene if 'Wheel' in o.name and '_Body' not in o.name]
    centre = lambda o: sum((o.matrix_world @ Vector(c) for c in o.bound_box), Vector()) / 8
    near = sorted(rest, key=lambda o: (centre(o).xy - middle.xy).length)[:4]
    # The longer way between the axles is the direction of travel.
    spots = [centre(o).xy for o in near]
    a = spots[0]
    away = sorted(spots[1:], key=lambda p: (p - a).length)
    along = (away[1] - a).normalized()
    if along.dot(middle.xy) < 0:
        along = -along
    angle = math.atan2(along.y, along.x)
    # The pack stands in a circle, noses inwards.
    frame = K @ Matrix.Rotation(-angle + math.pi / 2, 4, 'Z') @ Matrix.Translation(-Vector((middle.x, middle.y, 0)))
    triangles = []
    for o in mine:
        kind = o.name.split('_')[1]
        if kind == 'Glass':
            # A panel van has no windows behind the seats.
            how = lambda uv, p, no: GLASS
        else:
            how = sheet(n if kind == 'Body' else 5)
        more = corners(o, frame, how)
        if kind == 'Glass' and name == 'van':
            for pane in panes(more):
                points = [c for t in pane for c in t]
                if sum(c[0].z for c in points) / len(points) < 0.3 and sum(abs(c[1].x) for c in points) / len(points) > 0.6:
                    for t in pane:
                        t[:] = [(p, no, PAINT) for p, no, _ in t]
        triangles += more
    triangles = shown(triangles)
    places = [frame @ centre(o) for o in near]
    low = min((frame @ (o.matrix_world @ Vector(c))).y for o in near for c in o.bound_box)
    high = max((frame @ (o.matrix_world @ Vector(c))).y for o in near for c in o.bound_box)
    radius = (high - low) / 2
    glass = [c[0] for t in triangles for c in t if c[2] == GLASS]
    print('  glass z', round(min(p.z for p in glass), 2), round(max(p.z for p in glass), 2), 'y', round(min(p.y for p in glass), 2), round(max(p.y for p in glass), 2), 'x', round(max(p.x for p in glass), 2), 'length', round(min(c[0].z for t in triangles for c in t), 2), round(max(c[0].z for t in triangles for c in t), 2))
    extra = {'wheels': [round(max(p.z for p in places), 3), round(min(p.z for p in places), 3)], 'radius': round(radius, 3), 'track': round(sum(abs(p.x) for p in places) / 4, 3)}
    # Number plates, just in front of whatever is there.
    tree = BVHTree.FromPolygons([c[0] for t in triangles for c in t], [(i, i + 1, i + 2) for i in range(0, len(triangles) * 3, 3)])
    u0, v0, u1, v1 = spot[name]
    for s in (1, -1):
        best = None
        for y in np.arange(0.36, 0.95, 0.02):
            hits = [tree.ray_cast(Vector((dx, y + dy, s * 5)), Vector((0, 0, -s)))[0] for dx in (-0.22, 0, 0.22) for dy in (-0.05, 0.05)]
            if any(h is None for h in hits):
                continue
            zs = [h.z * s for h in hits]
            score = max(zs) - min(zs) + abs(y - (0.5 if s > 0 else 0.62)) * 0.12
            if best is None or score < best[0]:
                best = (score, y, max(zs[0::2]), max(zs[1::2]))
        _, y, z0, z1 = best
        normal = Vector((0, 0, s))
        q = [(Vector((-0.25 * s, y - 0.053, s * (z0 + 0.012))), (u0, v1)), (Vector((0.25 * s, y - 0.053, s * (z0 + 0.012))), (u1, v1)), (Vector((0.25 * s, y + 0.053, s * (z1 + 0.012))), (u1, v0)), (Vector((-0.25 * s, y + 0.053, s * (z1 + 0.012))), (u0, v0))]
        triangles += [[(q[i][0], normal, q[i][1]) for i in f] for f in ((0, 1, 2), (0, 2, 3))]
    write(name, triangles, **extra)
    write(f'{name}-far', fewer(triangles, FAR), **extra)
    if name == 'sedan':
        left = max(near, key=lambda o: (frame @ centre(o)).x)
        mid = frame @ centre(left)
        r = [((p - mid) / radius, no, uv) for p, no, uv in (c for t in corners(left, frame, sheet(6)) for c in t)]
        whole = [r[i:i + 3] for i in range(0, len(r), 3)]
        write('wheel', whole)
        write('wheel-far', fewer(whole, 90))

text = json.dumps(header, separators=(',', ':')).encode()
text += b' ' * (-len(text) % 4)
open(f'{OUT}/cars.bin', 'wb').write(struct.pack('<I', len(text)) + text + b''.join(blocks))
Image.fromarray(np.uint8(np.clip(colour, 0, 1) * 255 + 0.5)).save(f'{OUT}/cars.webp', quality=86, method=6, exact=True)
Image.fromarray(np.uint8(np.clip(gloss, 0, 1) * 255 + 0.5)).save(f'{OUT}/cars-gloss.webp', quality=84, method=6)
print({f: os.path.getsize(f'{OUT}/{f}') // 1024 for f in ('cars.bin', 'cars.webp', 'cars-gloss.webp')}, 'KB')
