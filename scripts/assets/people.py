# Turns Microsoft Rocketbox characters (MIT licence) into small files for the town.
#
#   python people.py <rocketbox checkout> <output folder> clips
#   python people.py <rocketbox checkout> <output folder> <id>=<Rocketbox name> …
#
# Needs the packages bpy, numpy and pillow. Writes <id>.bin (three levels of detail), <id>.webp (one atlas)
# and f.clips.bin / m.clips.bin (movements). Every .bin starts with the length of its JSON header.
import glob
import json
import os
import struct
import sys

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from PIL import Image

SOURCE, OUT, *TODO = sys.argv[1:]
os.makedirs(OUT, exist_ok=True)
K = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))  # Blender's z up to the game's y up.
SIDED = ['Clavicle', 'UpperArm', 'Forearm', 'Hand', 'Thigh', 'Calf', 'Foot', 'Toe0']
BONES = ['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head'] + [f'{s} {b}' for s in 'LR' for b in SIDED]
JAW = ['MJaw', 'MBottomLip', 'MTongue', 'LMouthBottom', 'RMouthBottom']
LIDS = ['REyeBlinkTop', 'LEyeBlinkTop']
LEVELS = [5200, 1900, 620]
short = lambda name: name.replace('Bip01 ', '')


def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=path)
    return next(o for o in bpy.data.objects if o.type == 'ARMATURE')


def rigid(matrix):
    place, turn, _ = (K @ matrix).decompose()
    return Matrix.LocRotScale(place, turn, None)


def parents(rig):
    return {short(b.name): short(b.parent.name) if b.parent else None for b in rig.data.bones}


def pose(rig):
    bpy.context.view_layer.update()
    return {short(b.name): rigid(rig.matrix_world @ b.matrix) for b in rig.pose.bones}


def write(path, header, blocks):
    at, parts = 0, []
    for name, array in blocks.items():
        data = array.tobytes()
        header[name] = [at, int(array.size)]
        data += b'\0' * (-len(data) % 4)
        parts.append(data)
        at += len(data)
    text = json.dumps(header, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    open(path, 'wb').write(struct.pack('<I', len(text)) + text + b''.join(parts))


# ---------- Movements ----------

CLIPS = [
    # name, file, frames per second kept, longest in seconds, where to begin for men and women
    ('idle', 'static/{}_idle_neutral_01', 10, 5),
    ('look', 'static/{}_idle_look_around_01', 10, 6),
    ('walk', 'xy/{}_walk_neutral', 30, 9),
    ('run', 'xy/{}_run_neutral', 30, 9),
    ('talk', 'static/{}_gestic_talk_neutral_01', 12, 6),
    ('talk2', 'static/{}_gestic_talk_relaxed_01', 12, 6),
    ('talk3', 'static/{}_gestic_talk_neutral_02', 12, 6),
    ('listen', 'static/{}_gestic_listen_neutral_01', 10, 5),
    ('cheer', 'static/{}_cheer_01', 15, 4),
    ('sit', 'static/{}_sit_chair_idle_neutral_01', 8, 4),
    ('stand', {'m': 'static/{}_idle_neutral_08', 'f': 'static/{}_idle_neutral_06'}, 10, 6, {'m': 42.5, 'f': 21}),  # Weight on one leg.
]


def turned(world, bone, tree, by, about):
    """Turns a bone and everything below it around a point."""
    move = Matrix.Translation(about) @ by.to_matrix().to_4x4() @ Matrix.Translation(-about)
    below = {bone}
    for name in world:
        up = name
        while up and up not in below:
            up = tree[up]
        if up:
            below.add(name)
    for name in below:
        world[name] = move @ world[name]


def reach(world, tree, chain, goal, bend):
    """Two-bone inverse kinematics: shoulder, elbow, hand or hip, knee, foot."""
    a, b, c = chain
    upper = (world[b].translation - world[a].translation).length
    lower = (world[c].translation - world[b].translation).length
    way = goal - world[a].translation
    far = min(way.length, (upper + lower) * 0.998)
    way.normalize()
    side = (bend - way * bend.dot(way)).normalized()
    cos = (upper**2 + far**2 - lower**2) / (2 * upper * far)
    knee = world[a].translation + way * upper * cos + side * upper * max(0, 1 - cos * cos) ** 0.5
    turned(world, a, tree, (world[b].translation - world[a].translation).rotation_difference(knee - world[a].translation), world[a].translation)
    end = world[a].translation + way * far
    turned(world, b, tree, (world[c].translation - world[b].translation).rotation_difference(end - world[b].translation), world[b].translation)


X = Vector((1, 0, 0))


def cycling(rest, tree, i, count):
    world = {k: v.copy() for k, v in rest.items()}
    hips = world['Pelvis'].translation.copy()
    lift = Matrix.Translation(Vector((0, 1.02, -0.24)) - hips)
    for name in world:
        world[name] = lift @ world[name]
    turned(world, 'Pelvis', tree, Quaternion(X, 0.34), world['Pelvis'].translation.copy())
    turned(world, 'Spine1', tree, Quaternion(X, 0.14), world['Spine1'].translation.copy())
    turned(world, 'Spine2', tree, Quaternion(X, 0.1), world['Spine2'].translation.copy())
    turned(world, 'Neck', tree, Quaternion(X, -0.26), world['Neck'].translation.copy())
    turned(world, 'Head', tree, Quaternion(X, -0.2), world['Head'].translation.copy())
    for s, x in (('L', 1), ('R', -1)):
        a = 2 * np.pi * i / count + (0 if s == 'L' else np.pi)
        pedal = Vector((0.11 * x, 0.29 + 0.17 * np.cos(a), 0.17 * np.sin(a)))
        reach(world, tree, (f'{s} Thigh', f'{s} Calf', f'{s} Foot'), pedal + Vector((0, 0.11, -0.09)), Vector((0.12 * x, 0.3, 1)))
        foot = world[f'{s} Toe0'].translation - world[f'{s} Foot'].translation
        turned(world, f'{s} Foot', tree, foot.rotation_difference(Vector((0, -0.055 - 0.02 * np.sin(a), 0.13))), world[f'{s} Foot'].translation.copy())
        reach(world, tree, (f'{s} UpperArm', f'{s} Forearm', f'{s} Hand'), Vector((0.28 * x, 1.13, 0.05)), Vector((0.9 * x, -0.6, -0.6)))
        hand = world[f'{s} Finger2'].translation - world[f'{s} Hand'].translation
        turned(world, f'{s} Hand', tree, hand.rotation_difference(Vector((0.0, -0.035, 0.09))), world[f'{s} Hand'].translation.copy())
    return world


def driving(rest, tree):
    world = {k: v.copy() for k, v in rest.items()}
    for s, x in (('L', 1), ('R', -1)):
        reach(world, tree, (f'{s} UpperArm', f'{s} Forearm', f'{s} Hand'), world['Pelvis'].translation + Vector((0.17 * x, 0.36, 0.5)), Vector((0.7 * x, -1, -0.2)))
    return world


def clips(sex):
    frames, meta, tree, fingers = [], {}, None, None

    def keep(name, worlds, fps, **more):
        meta[name] = {'start': len(frames), 'count': len(worlds), 'fps': fps, **more}
        frames.extend(worlds)

    standing = sitting = None
    for name, file, fps, longest, *begin in CLIPS:
        file = file[sex] if isinstance(file, dict) else file
        kind, base = file.format(sex).split('/')
        rig = load(f'{SOURCE}/Assets/Animations/all_animations_max_motextr_{kind}/{base}.max.fbx')
        tree = parents(rig)
        action = rig.animation_data.action
        first, last = action.frame_range
        rate = bpy.context.scene.render.fps
        first += begin[0][sex] * rate if begin else 0
        seconds = min(longest, (last - first) / rate)
        count = max(2, round(seconds * fps))
        worlds = []
        for i in range(count):
            at = first + (last - first if seconds < longest else longest * rate) * i / count
            bpy.context.scene.frame_set(int(at), subframe=at % 1)
            worlds.append(pose(rig))
        more = {}
        if kind == 'xy':
            start, end = worlds[0]['Pelvis'].translation, worlds[-1]['Pelvis'].translation
            speed = (end.z - start.z) / (count - 1)
            more['metres'] = round(speed * count, 4)  # Ground covered in one round.
            for i, world in enumerate(worlds):
                back = Matrix.Translation(Vector((-start.x, 0, -start.z - speed * i)))
                for bone in world:
                    world[bone] = back @ world[bone]
        elif name == 'sit':
            sitting = worlds[0]
        if kind != 'xy':
            more['fade'] = round(fps * 0.8)  # The last frames lead back into the first one.
        standing = standing or worlds[0]
        print(sex, name, f'{first:.0f}-{last:.0f}', count, more)
        keep(name, worlds, fps, **more)
    keep('bike', [cycling(standing, tree, i, 20) for i in range(20)], 20)
    keep('drive', [driving(sitting, tree)] * 2, 2)

    turns = np.zeros((len(frames), len(BONES), 4), np.float32)
    hips = np.zeros((len(frames), 3), np.float32)
    for f, world in enumerate(frames):
        hips[f] = world['Pelvis'].translation
        for b, bone in enumerate(BONES):
            up = tree[bone]
            local = world[up].inverted() @ world[bone] if up else world[bone]
            q = local.to_quaternion()
            turns[f, b] = (q.x, q.y, q.z, q.w)
    for clip in meta.values():
        fade = clip.pop('fade', 0)
        for i in range(fade):
            f, first = clip['start'] + clip['count'] - fade + i, clip['start']
            t = (i + 1) / (fade + 1)
            t = t * t * (3 - 2 * t)
            near = np.where((turns[f] * turns[first]).sum(1, keepdims=True) < 0, -turns[first], turns[first])
            turns[f] = turns[f] * (1 - t) + near * t
            turns[f] /= np.linalg.norm(turns[f], axis=1, keepdims=True)
            hips[f] = hips[f] * (1 - t) + hips[first] * t
    # Hands: how the fingers lie while standing, seen from the hand.
    rest = frames[0]
    hand = {}
    for bone in tree:
        if 'Finger' in bone:
            q = (world_of(rest, tree[bone]).inverted() @ rest[bone]).to_quaternion()
            hand[bone] = [q.w, q.x, q.y, q.z]
    json.dump(hand, open(f'{OUT}/{sex}.hands.json', 'w'))
    header = {'bones': BONES, 'parents': [BONES.index(tree[b]) if tree[b] else -1 for b in BONES], 'clips': meta, 'frames': len(frames), 'hip': round(float(hips[0][1]), 4)}
    write(f'{OUT}/{sex}.clips.bin', header, {'turns': np.round(turns * 32767).astype('<i2'), 'hips': hips.astype('<f4')})


def world_of(world, bone):
    return world[bone]


# ---------- Characters ----------


def atlas(folder):
    """Body on the left, head and hair on the right."""
    sheet = Image.new('RGBA', (1024, 512), (0, 0, 0, 255))
    find = lambda part: next(iter(sorted(glob.glob(f'{folder}/*{part}_color*.tga'))), None)
    for part, (x, y, w, h) in AREAS.items():
        path = find(part)
        if path:
            image = Image.open(path).convert('RGBA').resize((w, h), Image.LANCZOS)
            if part != 'opacity':
                image.putalpha(255)
            sheet.paste(image, (x, y))
    return sheet


AREAS = {'body': (0, 0, 512, 512), 'head': (512, 0, 512, 384), 'opacity': (512, 384, 512, 128)}


def level(mesh_object, triangles):
    import bmesh
    ratio = triangles / len(mesh_object.data.polygons)
    for m in list(mesh_object.modifiers):
        mesh_object.modifiers.remove(m)
    if ratio < 1:
        m = mesh_object.modifiers.new('less', 'DECIMATE')
        m.ratio = ratio
        m.use_collapse_triangulate = True
    evaluated = mesh_object.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = bpy.data.meshes.new_from_object(evaluated, preserve_all_data_layers=True, depsgraph=bpy.context.evaluated_depsgraph_get())
    work = bmesh.new()
    work.from_mesh(mesh)
    bmesh.ops.triangulate(work, faces=work.faces)
    work.to_mesh(mesh)
    return mesh


def character(name, source):
    folder = glob.glob(f'{SOURCE}/Assets/Avatars/*/{source}')[0]
    sex = 'f' if 'Female' in source else 'm'
    rig = load(f'{folder}/Export/{source}.fbx')
    tree = parents(rig)
    rest = {short(b.name): rigid(rig.matrix_world @ b.matrix_local) for b in rig.data.bones}
    body = next(o for o in bpy.data.objects if o.type == 'MESH')
    move = K @ body.matrix_world
    turn = move.to_3x3().inverted().transposed()
    groups = [short(g.name) for g in body.vertex_groups]

    # Fingers become part of the hand, in the pose they have while standing.
    hands = json.load(open(f'{OUT}/{sex}.hands.json'))
    posed = {b: rest[b] for b in rest if 'Finger' not in b}

    def place(bone):
        if bone not in posed:
            offset = (rest[tree[bone]].inverted() @ rest[bone]).translation
            posed[bone] = place(tree[bone]) @ Matrix.LocRotScale(offset, Quaternion(hands[bone]), None)
        return posed[bone]

    shift = {b: np.array(place(b) @ rest[b].inverted()) for b in rest}

    def keep(bone):
        while bone not in BONES:
            bone = tree[bone] if bone else 'Head'
        return BONES.index(bone)

    target = [keep(g) if g in tree else BONES.index('Head') for g in groups]
    jaw = {i for i, g in enumerate(groups) if g in JAW}
    lids = {i for i, g in enumerate(groups) if g in LIDS}
    parts = [next((p for p in AREAS if p in m.name.lower()), 'body') for m in body.data.materials]

    header = {'sex': sex, 'rest': [], 'levels': []}
    for bone in BONES:
        p, q, _ = rest[bone].decompose()
        header['rest'].append([round(v, 5) for v in (*p, q.x, q.y, q.z, q.w)])
    blocks = {}
    for n, triangles in enumerate(LEVELS):
        mesh = level(body, triangles)
        uvs = mesh.uv_layers[0].data
        seen, out, index = {}, [], []
        for polygon in mesh.polygons:
            x, y, w, h = AREAS[parts[polygon.material_index]]
            for loop in polygon.loop_indices:
                v = mesh.loops[loop].vertex_index
                u = uvs[loop].uv
                nor = mesh.corner_normals[loop].vector
                uv = ((x + (u.x % 1 if not 0 <= u.x <= 1 else u.x) * w) / 1024, (y + (1 - (u.y % 1 if not 0 <= u.y <= 1 else u.y)) * h) / 512)
                key = (v, round(uv[0], 4), round(uv[1], 4), round(nor.x, 1), round(nor.y, 1), round(nor.z, 1))
                if key not in seen:
                    seen[key] = len(out)
                    weights, face = {}, [0, 0]
                    at, total = np.zeros(4), 0
                    p = np.array((*(move @ mesh.vertices[v].co), 1))
                    for g in mesh.vertices[v].groups:
                        if g.weight < 0.005:
                            continue
                        weights[target[g.group]] = weights.get(target[g.group], 0) + g.weight
                        face[0] += g.weight * (g.group in jaw)
                        face[1] += g.weight * (g.group in lids)
                        at += shift[groups[g.group]] @ p * g.weight if groups[g.group] in shift else p * g.weight
                        total += g.weight
                    at = at / total if total else p
                    best = sorted(weights.items(), key=lambda w: -w[1])[:4] or [(0, 1)]
                    whole = sum(w for _, w in best)
                    best += [(0, 0)] * (4 - len(best))
                    normal = (turn @ nor).normalized()
                    out.append((at[:3], normal, uv, [b for b, _ in best], [w / whole for _, w in best], face))
                index.append(seen[key])
        pos = np.array([o[0] for o in out])
        blocks[f'pos{n}'] = np.round(pos * 8192).astype('<i2')  # An eighth of a millimetre.
        blocks[f'nor{n}'] = np.round(np.array([(*o[1], 0) for o in out]) * 127).astype('i1')
        blocks[f'uv{n}'] = np.round(np.clip([o[2] for o in out], 0, 1) * 65535).astype('<u2')
        blocks[f'bone{n}'] = np.array([o[3] for o in out], 'u1')
        blocks[f'weight{n}'] = np.round(np.array([o[4] for o in out]) * 255).astype('u1')
        blocks[f'face{n}'] = np.array([(round(min(1, o[5][0]) * 255), round(min(1, o[5][1]) * 255), 0, 0) for o in out], 'u1')
        blocks[f'index{n}'] = np.array(index, '<u2')
        header['levels'].append([len(out), len(index)])
    write(f'{OUT}/{name}.bin', header, blocks)
    atlas(f'{folder}/Textures').save(f'{OUT}/{name}.webp', quality=82, method=6)
    print(name, source, header['levels'], os.path.getsize(f'{OUT}/{name}.bin') // 1024, 'KB +', os.path.getsize(f'{OUT}/{name}.webp') // 1024, 'KB')


if TODO == ['clips']:
    for which in 'fm':
        clips(which)
else:
    for item in TODO:
        character(*item.split('='))
