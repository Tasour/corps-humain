#!/usr/bin/env python3
"""Mesure la distance signée pièce par pièce sur un solide voxelisé.

1. Rasterise la coque de peau étanche sur une grille de 1 mm.
2. Remplit l'intérieur (trous bouchés).
3. Valide 4 points de contrôle.
4. Mesure chaque pièce : distance exacte au triangle + signe de la grille.
"""
import json
import sys
from datetime import datetime
from pathlib import Path

import numpy as np
import trimesh
from scipy.ndimage import binary_dilation, binary_propagation

ROOT = Path('/home/tasour/corps-humain')
DIR = ROOT / 'docs/analyses'
PITCH = 0.001
DILATE = int(sys.argv[2]) if len(sys.argv) > 2 else 1
TOL = 0.001
CHUNK = 2000

sex = 'm' if len(sys.argv) > 1 and sys.argv[1] == 'm' else 'f'

shell = trimesh.load(DIR / f'skin-{sex}-remesh.ply', process=False)
skin_v = np.fromfile(DIR / f'qa-{sex}-skin-v.bin', dtype=np.float32).reshape(-1, 3).astype(np.float64)
parts = json.loads((DIR / f'qa-{sex}-parts.json').read_text())
pv = np.fromfile(DIR / f'qa-{sex}-parts.bin', dtype=np.float32).reshape(-1, 3).astype(np.float64)

# Grille alignée sur la boîte englobante.
origin = shell.bounds[0] - PITCH
dims = np.ceil((shell.bounds[1] - origin) / PITCH).astype(int) + 2
surface = np.zeros(dims, dtype=bool)

RP = PITCH * 0.5
n_samples = int(shell.area / (RP * RP)) + 1
pts, _ = trimesh.sample.sample_surface(shell, n_samples, seed=0)
idx = np.floor((pts - origin) / PITCH).astype(int)
valid = np.all((idx >= 0) & (idx < dims), axis=1)
idx = idx[valid]
surface[idx[:, 0], idx[:, 1], idx[:, 2]] = True
print(f'{sex}: échantillons {n_samples}')

print(f'{sex}: voxels de surface {int(surface.sum())} grille {dims.tolist()}')
closed = binary_dilation(surface, iterations=DILATE)
free = ~closed
seed = np.zeros_like(closed)
seed[0, :, :] = True; seed[-1, :, :] = True
seed[:, 0, :] = True; seed[:, -1, :] = True
seed[:, :, 0] = True; seed[:, :, -1] = True
seed &= free
outside = binary_propagation(seed, structure=np.ones((3, 3, 3), dtype=bool), mask=free)
interior = ~outside
print(f'{sex}: dilaté {int(closed.sum())} voxels, extérieur {int(outside.sum())}, intérieur {int(interior.sum())}')
inside_voxels = int(interior.sum())
print(f'{sex}: voxels intérieurs {inside_voxels}')

def probe(pt):
    p = np.asarray(pt, dtype=np.float64)
    i = np.floor((p - origin) / PITCH).astype(int)
    if np.any(i < 0) or np.any(i >= dims):
        return False
    return bool(interior[tuple(i)])

checks = {
    'centerInside': probe((0, 0.85, 0)),
    'headInside': probe((0, 1.55, 0)),
    'frontOutside': not probe((0, 0.85, 0.6)),
    'aboveHeadOutside': not probe((0, 1.75, 0)),
}
print('probes', checks)
if not all(checks.values()):
    print('ECHEC validation de la grille')
    sys.exit(2)

part_max = np.full(len(parts), -np.inf)
part_out = np.zeros(len(parts), dtype=np.int64)
part_n = np.zeros(len(parts), dtype=np.int64)
starts = np.array([p['start'] for p in parts], dtype=np.int64)
ends = starts + np.array([p['count'] for p in parts], dtype=np.int64)

query = trimesh.proximity.ProximityQuery(shell)
n = len(pv)
for s in range(0, n, CHUNK):
    e = min(s + CHUNK, n)
    chunk = pv[s:e]
    _, dist, _ = query.on_surface(chunk)
    vox = np.floor((chunk - origin) / PITCH).astype(int)
    vox = np.clip(vox, 0, dims - 1)
    sign = np.array([interior[tuple(v)] for v in vox], dtype=bool)
    signed = np.where(sign, -dist, dist)
    pid = np.searchsorted(starts, np.arange(s, e), side='right') - 1
    valid = (pid >= 0) & (pid < len(parts))
    np.maximum.at(part_max, pid[valid], signed[valid])
    np.add.at(part_n, pid[valid], 1)
    np.add.at(part_out, pid[valid], (signed[valid] > TOL).astype(np.int64))

results = []
for i, part in enumerate(parts):
    if np.isneginf(part_max[i]):
        continue
    results.append({'layer': part['layer'], 'name': part['name'],
                    'maxMm': round(float(part_max[i]) * 1000, 3),
                    'outside': int(part_out[i]), 'n': int(part_n[i])})
results.sort(key=lambda r: -r['maxMm'])
failing = [r for r in results if r['maxMm'] > 1.0]
report = {'date': datetime.now().isoformat(), 'sex': sex, 'toleranceMm': 1,
          'gridPitchMm': PITCH * 1000, 'voxelsInside': inside_voxels,
          'checks': checks, 'partsMeasured': len(results), 'failing': len(failing),
          'worst': failing[:40]}
(DIR / f'modele-qa-items-{sex}.json').write_text(json.dumps(report, indent=1, ensure_ascii=False))
print(f'{sex}: {len(failing)}/{len(results)} pièces > 1 mm')
for r in failing[:12]:
    print(f"  {r['maxMm']} mm  {r['layer']}  {r['name']}")
sys.exit(1 if failing else 0)
