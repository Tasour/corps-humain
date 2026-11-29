#!/usr/bin/env python3
"""Mesure la distance signée pièce par pièce, par coquille réparée.

Chaque coquille de peau est réparée séparément (0 mm de déplacement), puis
un sommet est considéré comme dedans s'il est dans une coquille pleine.
"""
import json
import sys
from datetime import datetime
from pathlib import Path

import numpy as np
import pymeshfix
import trimesh

ROOT = Path('/home/tasour/corps-humain')
DIR = ROOT / 'docs/analyses'
CELL = 0.08
TOL = 0.001

sex = 'm' if len(sys.argv) > 1 and sys.argv[1] == 'm' else 'f'

v = np.fromfile(DIR / f'qa-{sex}-skin-v.bin', dtype=np.float32).reshape(-1, 3).astype(np.float64)
f = np.fromfile(DIR / f'qa-{sex}-skin-f.bin', dtype=np.uint32).reshape(-1, 3).astype(np.int64)
parts = json.loads((DIR / f'qa-{sex}-parts.json').read_text())
pv = np.fromfile(DIR / f'qa-{sex}-parts.bin', dtype=np.float32).reshape(-1, 3).astype(np.float64)

base = trimesh.Trimesh(vertices=v, faces=f, process=False)
comps = trimesh.graph.connected_components(base.face_adjacency, nodes=np.arange(len(base.faces)))

shells, skipped = [], 0
for comp in comps:
    sub = base.submesh([np.asarray(comp)], append=True)
    if len(sub.faces) < 4:
        skipped += 1
        continue
    mf = pymeshfix.MeshFix(sub.vertices, sub.faces)
    mf.repair()
    shell = trimesh.Trimesh(vertices=np.asarray(mf.points, dtype=np.float64),
                            faces=np.asarray(mf.faces, dtype=np.int64), process=False)
    if not shell.is_watertight:
        skipped += 1
        continue
    if shell.volume < 0:
        shell.invert()
    shells.append(shell)

print(f'{sex}: {len(comps)} coquilles, {len(shells)} étanches, {skipped} écartées')

# Grille des points pour ne tester que les coquilles candidates.
origin = pv.min(axis=0)
cells = np.floor((pv - origin) / CELL).astype(np.int32)
keys = (cells[:, 0].astype(np.int64) * 1_000_000 + cells[:, 1] * 1000 + cells[:, 2])
order = np.argsort(keys)
sorted_keys = keys[order]
bounds = np.searchsorted(sorted_keys, np.arange(sorted_keys[-1] + 2), side='left')
uniq, start = np.unique(sorted_keys, return_index=True)

def indices_in_box(box_min, box_max):
    lo = np.floor((box_min - origin) / CELL).astype(np.int64)
    hi = np.floor((box_max - origin) / CELL).astype(np.int64)
    take = []
    for cx in range(lo[0], hi[0] + 1):
        for cy in range(lo[1], hi[1] + 1):
            for cz in range(lo[2], hi[2] + 1):
                k = cx * 1_000_000 + cy * 1000 + cz
                pos = np.searchsorted(uniq, k)
                if pos < len(uniq) and uniq[pos] == k:
                    s, e = start[pos], (start[pos + 1] if pos + 1 < len(start) else len(sorted_keys))
                    take.append(order[s:e])
    return np.concatenate(take) if take else np.empty(0, dtype=np.int64)

part_max = np.full(len(parts), -np.inf)
part_outside = np.zeros(len(parts), dtype=np.int64)
part_hits = np.zeros(len(parts), dtype=np.int64)

for shell in shells:
    smin, smax = shell.bounds
    cand = indices_in_box(smin, smax)
    if not len(cand):
        continue
    pts = pv[cand]
    mask = np.all((pts >= smin) & (pts <= smax), axis=1)
    if not mask.any():
        continue
    sel = cand[mask]
    closest, dist, tid = trimesh.proximity.closest_point(shell, pv[sel])
    vec = pv[sel] - closest
    sign = (vec * shell.face_normals[tid]).sum(axis=1)
    signed = np.where(sign < 0, -dist, dist)
    # agrégation par pièce
    pid = np.empty(len(sel), dtype=np.int64)
    starts = np.array([p['start'] for p in parts], dtype=np.int64)
    ends = starts + np.array([p['count'] for p in parts], dtype=np.int64)
    pid[:] = np.searchsorted(starts, sel, side='right') - 1
    valid = (pid >= 0) & (pid < len(parts))
    if not valid.any():
        continue
    pid, signed = pid[valid], signed[valid]
    np.maximum.at(part_max, pid, signed)
    np.add.at(part_hits, pid, 1)
    np.add.at(part_outside, pid, (signed > TOL).astype(np.int64))

# Validation sur points de contrôle.
probes = {'center': (0, 0.85, 0), 'front': (0, 0.85, 0.6),
          'headcenter': (0, 1.55, 0), 'outsideHead': (0, 1.55, 0.4)}
probe_result = {}
for name, pt in probes.items():
    p = np.array([pt], dtype=np.float64)
    best_signed = None
    for shell in shells:
        closest, d, tid = trimesh.proximity.closest_point(shell, p)
        sign = float(((p - closest[0]) * shell.face_normals[tid[0]]).sum())
        signed = -float(d[0]) if sign < 0 else float(d[0])
        if best_signed is None or abs(signed) < abs(best_signed):
            best_signed = signed
    probe_result[name] = round(float(best_signed), 4)

checks = {
    'centerInside': probe_result['center'] < 0,
    'frontOutside': probe_result['front'] > 0,
    'headInside': probe_result['headcenter'] < 0,
    'headOutside': probe_result['outsideHead'] > 0,
}
print('probes', probe_result, 'checks', checks)
if not all(checks.values()):
    print('ECHEC validation de la métrique')
    sys.exit(2)

results = []
for i, part in enumerate(parts):
    if np.isneginf(part_max[i]):
        continue
    results.append({'layer': part['layer'], 'name': part['name'],
                    'maxMm': round(float(part_max[i]) * 1000, 3),
                    'outside': int(part_outside[i])})

results.sort(key=lambda r: -r['maxMm'])
failing = [r for r in results if r['maxMm'] > 1.0]
report = {
    'date': datetime.now().isoformat(), 'sex': sex, 'toleranceMm': 1,
    'shells': len(shells), 'skippedShells': skipped,
    'probes': probe_result, 'checks': checks,
    'partsMeasured': len(results), 'failing': len(failing),
    'worst': failing[:40],
}
(DIR / f'modele-qa-items-{sex}.json').write_text(json.dumps(report, indent=1, ensure_ascii=False))
print(f'{sex}: {len(failing)}/{len(results)} pièces > 1 mm')
for r in failing[:12]:
    print(f"  {r['maxMm']} mm  {r['layer']}  {r['name']}")
sys.exit(1 if failing else 0)
