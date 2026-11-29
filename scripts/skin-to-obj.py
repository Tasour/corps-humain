"""Exporte la peau en OBJ pour le remesh voxel."""
import sys
from pathlib import Path

import numpy as np

ROOT = Path('/home/tasour/corps-humain')
DIR = ROOT / 'docs/analyses'
sex = 'm' if len(sys.argv) > 1 and sys.argv[1] == 'm' else 'f'

v = np.fromfile(DIR / f'qa-{sex}-skin-v.bin', dtype=np.float32).reshape(-1, 3)
f = np.fromfile(DIR / f'qa-{sex}-skin-f.bin', dtype=np.uint32).reshape(-1, 3)

out = DIR / f'skin-{sex}-raw.obj'
with out.open('w') as fh:
    fh.write(f'# skin {sex}\n')
    for x, y, z in v:
        fh.write(f'v {x:.6f} {y:.6f} {z:.6f}\n')
    for a, b, c in f:
        fh.write(f'f {a + 1} {b + 1} {c + 1}\n')
print('écrit', out, len(v), 'sommets', len(f), 'faces')
