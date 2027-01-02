# Folds, seams and faces of the characters as normal maps, laid out like their colour pictures.
#
#   python folds.py <rocketbox checkout> <output folder> <id>=<Rocketbox name> …
import glob
import os
import sys

import numpy as np
from PIL import Image

SOURCE, OUT, *TODO = sys.argv[1:]
for job in TODO:
    name, source = job.split('=')
    folder = glob.glob(f'{SOURCE}/Assets/Avatars/*/{source}/Textures')[0]
    sheet = Image.new('RGB', (1024, 512), (128, 128, 128))
    for part, (x, y, w, h) in {'body': (0, 0, 512, 512), 'head': (512, 0, 512, 384)}.items():
        path = next(iter(sorted(glob.glob(f'{folder}/*{part}_normal.tga'))), None)
        if path:
            sheet.paste(Image.open(path).convert('RGB').resize((w, h), Image.LANCZOS), (x, y))
    # Two directions are enough, the third follows from them.
    a = np.asarray(sheet).copy()
    a[..., 2] = 128
    Image.fromarray(a).save(f'{OUT}/{name}-folds.webp', quality=66, method=6)
    print(name, os.path.getsize(f'{OUT}/{name}-folds.webp') // 1024, 'KB')
