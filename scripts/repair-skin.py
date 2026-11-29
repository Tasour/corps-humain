#!/usr/bin/env python3
"""Répare la peau en maillage étanche et mesure le déplacement induit."""
import sys
from pathlib import Path

import numpy as np
import pymeshfix
import trimesh

ROOT = Path('/home/tasour/corps-humain')
DIR = ROOT / 'docs/analyses'
sex = 'm' if len(sys.argv) > 1 and sys.argv[1] == 'm' else 'f'

v = np.fromfile(DIR / f'qa-{sex}-skin-v.bin', dtype=np.float32).reshape(-1, 3).astype(np.float64)
f = np.fromfile(DIR / f'qa-{sex}-skin-f.bin', dtype=np.uint32).reshape(-1, 3).astype(np.int64)

mf = pymeshfix.MeshFix(v, f)
mf.repair()
rv = np.asarray(mf.points, dtype=np.float64)
rf = np.asarray(mf.faces, dtype=np.int64)
mesh = trimesh.Trimesh(vertices=rv, faces=rf, process=False)

# Déplacement : distance des sommets d'origine à la surface réparée.
_, dist, _ = trimesh.proximity.closest_point(mesh, v)
disp = dist.max() * 1000

np.savez_compressed(DIR / f'skin-{sex}.npz', v=rv, f=rf)
print(sex, 'watertight', mesh.is_watertight, 'volume', round(mesh.volume, 5),
      'faces', len(rf), 'displacement_max_mm', round(float(disp), 3))
sys.exit(0 if mesh.is_watertight else 1)
