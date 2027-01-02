# Photographs pieces of scanned plants from Poly Haven (CC0) in front of nothing, for the leaf sheet of foliage.py.
#
#   python branches.py <folder with island_tree_01/ and grass_medium_01/ as gltf> <output folder>
#
# Needs bpy and numpy.
import math
import random
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

SOURCE, OUT = sys.argv[1:3]


def start(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.device = 'CPU'
    s.cycles.samples = 48
    s.cycles.use_denoising = False
    s.cycles.transparent_max_bounces = 24
    s.render.film_transparent = True
    s.render.image_settings.file_format = 'PNG'
    s.render.image_settings.color_mode = 'RGBA'
    s.view_settings.view_transform = 'Standard'
    world = bpy.data.worlds.new('sky')
    s.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1)
    world.node_tree.nodes['Background'].inputs[1].default_value = 1.5
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 1.6
    sun.data.angle = 0.5
    sun.rotation_euler = (0.75, 0.25, 0)
    s.collection.objects.link(sun)
    camera = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
    camera.data.type = 'ORTHO'
    camera.rotation_euler = (math.pi / 2, 0, 0)
    s.collection.objects.link(camera)
    s.camera = camera
    return s, camera


def shoot(s, camera, at, wide, size, name):
    camera.data.ortho_scale = wide
    camera.location = at + Vector((0, -6, 0))
    s.render.resolution_x = s.render.resolution_y = size
    s.render.filepath = f'{OUT}/{name}.png'
    bpy.ops.render.render(write_still=True)


s, camera = start(f'{SOURCE}/island_tree_01/island_tree_01.gltf')
tree = next(o for o in bpy.data.objects if o.type == 'MESH')
mesh = tree.data
count = len(mesh.polygons)
start_at = np.empty(count, np.int32); mesh.polygons.foreach_get('loop_start', start_at)
total = np.empty(count, np.int32); mesh.polygons.foreach_get('loop_total', total)
material = np.empty(count, np.int32); mesh.polygons.foreach_get('material_index', material)
corner = np.empty(len(mesh.loops), np.int32); mesh.loops.foreach_get('vertex_index', corner)
points = np.empty(len(mesh.vertices) * 3, np.float32); mesh.vertices.foreach_get('co', points)
points = points.reshape(-1, 3) @ np.array(tree.matrix_world.to_3x3()).T + np.array(tree.matrix_world.translation)
uv = np.empty(len(mesh.loops) * 2, np.float32); mesh.uv_layers.active.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
assert (total == 3).all()
faces = corner.reshape(-1, 3)
uvs = uv.reshape(-1, 3, 2)
middle = points[faces].mean(1)
leafy = np.array([m.name.endswith('leaves') for m in mesh.materials])[material]
wood = np.array([m.name == 'island_tree_01' for m in mesh.materials])[material]  # Trunk and boughs: too thick for a twig.
print('leaf triangles', leafy.sum())
tree.hide_render = True
random.seed(4)
axis = np.array([0, 0.1, 3.2])
spots = []
for i in range(40):
    n0 = i * 1.7
    a, up = i * 2.39996, 1 - 2 * (i + 0.5) / 40
    if up < -0.4:
        continue
    way = np.array([math.cos(a) * math.sqrt(1 - up * up), math.sin(a) * math.sqrt(1 - up * up), up])
    # Out along this way until the crown ends, then a little back in.
    d = (middle - axis) @ way
    off = np.linalg.norm(middle - axis - d[:, None] * way, axis=1)
    inside = leafy & (off < 0.5) & (d > 0)
    if inside.sum() < 400:
        continue
    c = axis + way * (np.quantile(d[inside], 0.97) - 0.5)
    way_out = middle - c
    # An uneven edge, so that nobody sees the circle it was cut from.
    edge = 0.5 + 0.075 * np.sin(way_out[:, 0] * 17 + n0) * np.sin(way_out[:, 1] * 19 + 1) + 0.06 * np.sin(way_out[:, 2] * 23 + n0 * 2)
    near = (np.linalg.norm(way_out, axis=1) < edge) & ~wood
    spots.append((int((near & leafy).sum()), way, c, near))
spots.sort(key=lambda t: -t[0])
for n, (many, way, c, near) in enumerate(spots[:12]):
    part = bpy.data.meshes.new('part')
    used, index = np.unique(faces[near], return_inverse=True)
    part.from_pydata((points[used] - c).tolist(), [], index.reshape(-1, 3).tolist())
    layer = part.uv_layers.new()
    layer.data.foreach_set('uv', uvs[near].reshape(-1))
    for m in mesh.materials:
        part.materials.append(m)
    part.polygons.foreach_set('material_index', material[near])
    obj = bpy.data.objects.new('part', part)
    s.collection.objects.link(obj)
    # Seen from the side, growing upwards.
    out = Vector(way)
    obj.matrix_world = out.rotation_difference(Vector((0, 0, 1))).to_matrix().to_4x4()
    shoot(s, camera, Vector((0, 0, 0)), 1.16, 512, f'branch{n}')
    obj.hide_render = True
    print(n, many)

s, camera = start(f'{SOURCE}/grass_medium_01/grass_medium_01.gltf')
for o in [o for o in bpy.data.objects if o.type == 'MESH']:
    o.hide_render = True
for name in ('large_a', 'large_b', 'large_c', 'mid_c', 'small_a', 'small_b'):
    o = bpy.data.objects.get(f'grass_medium_01_{name}_LOD0')
    o.hide_render = False
    box = [o.matrix_world @ Vector(c) for c in o.bound_box]
    wide = max(max(p.x for p in box) - min(p.x for p in box), max(p.z for p in box))
    shoot(s, camera, Vector(((max(p.x for p in box) + min(p.x for p in box)) / 2, 0, wide / 2)), wide, 256, f'grass_{name}')
    o.hide_render = True
