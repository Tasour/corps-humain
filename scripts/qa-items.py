#!/usr/bin/env python3
"""Mesure la distance signée de chaque pièce à la peau, seuil 1 mm."""
import json
import sys
from pathlib import Path

import numpy as np
import trimesh

ROOT = Path('/home/tasour/corps-humain')
DIR = ROOT / 'docs/analyses'
sex = 'm' if len(sys.argv) > 1 and sys.argv[1] == 'm' else 'f'

skin_v = np.fromfile(DIR / f'qa-{sex}-skin-v.bin', dtype=np.float32).reshape(-1, 3)
skin_f = np.fromfile(DIR / f'qa-{sex}-skin-f.bin', dtype=np.uint32).reshape(-1, 3).astype(np.int64)
parts = json.loads((DIR / f'qa-{sex}-parts.json').read_text())
part_v = np.fromfile(DIR / f'qa-{sex}-parts.bin', dtype=np.float32).reshape(-1, 3)

mesh = trimesh.Trimesh(vertices=skin_v.astype(np.float64), faces=skin_f, process=False)

# Validation de la métrique et du signe.
normals = mesh.vertex_normals
probe = skin_v[0].astype(np.float64)
out_pt = probe + normals[0] * 0.001
in_pt = probe - normals[0] * 0.001
d_out = float(trimesh.proximity.signed_distance(mesh, [out_pt])[0])
d_in = float(trimesh.proximity.signed_distance(mesh, [in_pt])[0])
center = float(trimesh.proximity.signed_distance(mesh, [[0.0, 0.85, 0.0]])[0])
far = float(trimesh.proximity.signed_distance(mesh, [[0.0, 0.85, 0.6]])[0])
sign = np.sign(d_out) or 1.0  # +1 si dehors positif

def signed(points):
    return trimesh.proximity.signed_distance(mesh, points) * sign

checks = {
    'out1mm': round(abs(abs(d_out) - 0.001) * 1000, 4),
    'in1mm': round(abs(abs(d_in) - 0.001) * 1000, 4),
    'centerNegative': bool(d_in < 0 and center < 0),
    'farPositive': bool(far > 0),
}
if checks['out1mm'] > 0.05 or checks['in1mm'] > 0.05 or not checks['centerNegative'] or not checks['farPositive']:
    print('ECHEC validation métrique', checks)
    sys.exit(2)

results = []
chunk = 200_000
for part in parts:
    a = part_v[part['start']:part['start'] + part['count']]
    if len(a) == 0:
        continue
    best = -1e9
    outside = 0
    for i in range(0, len(a), chunk):
        d = signed(a[i:i + chunk])
        best = max(best, float(d.max()))
        outside += int((d > 0.001).sum())
    results.append({
        'layer': part['layer'], 'name': part['name'], 'verts': len(a),
        'maxMm': round(best * 1000, 3), 'outside': outside,
    })

results.sort(key=lambda r: -r['maxMm'])
failing = [r for r in results if r['maxMm'] > 1.0]
out = {
    'date': __import__('datetime').datetime.now().isoformat(),
    'sex': sex, 'toleranceMm': 1, 'validation': checks,
    'parts': len(results), 'failing': len(failing),
    'worst': failing[:40],
}
(DIR / f'modele-qa-items-{sex}.json').write_text(json.dumps(out, indent=1, ensure_ascii=False))

print(f'{sex}: validation {checks}')
print(f'{sex}: {len(failing)}/{len(results)} pièces > 1 mm')
for r in failing[:12]:
    print(f"  {r['maxMm']} mm  {r['layer']}  {r['name']}  ({r['outside']} sommets)")
sys.exit(1 if failing else 0)
