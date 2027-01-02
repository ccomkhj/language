# Packs scanned surfaces from Poly Haven (CC0) into the layers of one texture array.
#
#   python surfaces.py <folder with <name>_c/_n/_r/_a.jpg> <output folder>
#
# surface.webp: colour. relief.webp: normal x, normal y, roughness. Layers are stacked downwards.
import sys

import numpy as np
from PIL import Image

SOURCE, OUT = sys.argv[1:]
SIZE = 512
# name, how much of the scan's own colour stays (0: only light and dark, so paint can tint it), average brightness, contrast
LAYERS = [
    ('asphalt_02', 0.5, 0.42, 0.8), ('cobblestone_floor_08', 0.8, 0.52, 1.0), ('concrete_pavers_02', 0.35, 0.60, 1.0), ('cobblestone_pavement', 0.7, 0.50, 1.15),
    ('painted_plaster_wall', 0.0, 0.86, 0.75), ('white_plaster_02', 0.0, 0.84, 0.7), ('red_brick_03', 1.0, 0.45, 1.0), ('granite_tile', 0.4, 0.55, 1.2),
    ('clay_roof_tiles_02', 0.85, 0.44, 1.0), ('grey_roof_tiles', 0.45, 0.42, 1.0), ('leafy_grass', 1.0, 0.42, 1.0), ('weathered_planks', 0.0, 0.72, 1.3),
    ('bark_brown_02', 0.8, 0.42, 1.0), ('concrete_wall_008', 0.1, 0.74, 0.8), ('gravel_floor_02', 0.8, 0.60, 0.8), ('castle_brick_02_white', 0.35, 0.62, 0.9),
]
load = lambda name, kind, mode: Image.open(f'{SOURCE}/{name}_{kind}.jpg').convert(mode).resize((SIZE, SIZE), Image.LANCZOS)
colour = Image.new('RGB', (SIZE, SIZE * len(LAYERS)))
relief = Image.new('RGB', (SIZE, SIZE * len(LAYERS)))
for i, (name, keep, mean, contrast) in enumerate(LAYERS):
    c = np.asarray(load(name, 'c', 'RGB'), np.float32) / 255
    ao = np.asarray(load(name, 'a', 'L'), np.float32)[..., None] / 255
    grey = c.mean(2, keepdims=True)
    c = grey + (c - grey) * keep
    c *= 0.45 + 0.55 * ao
    c = mean + (c / c.mean() * mean - mean) * contrast
    if name == 'leafy_grass':
        c *= np.array([0.78, 1.08, 0.55])
    colour.paste(Image.fromarray(np.uint8(np.clip(c, 0, 1) * 255)), (0, SIZE * i))
    n = np.asarray(load(name, 'n', 'RGB'))
    r = np.asarray(load(name, 'r', 'L'))
    relief.paste(Image.fromarray(np.dstack([n[..., 0], n[..., 1], r])), (0, SIZE * i))
colour.save(f'{OUT}/surface.webp', quality=80, method=6)
relief.save(f'{OUT}/relief.webp', quality=84, method=6)
