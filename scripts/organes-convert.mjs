/* Conversion propre des organes Tripo : déquantification, weld, purge des
 * extensions coûteuses, extraction des textures. Zéro écriture hors organes-detailles/.
 * Usage : node scripts/organes-convert.mjs [organe ...]
 * Référence : PLAN-ORGANES-DETAILLES §4 phase 0 (A3, A6). */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize, weld, prune, dedup, unpartition } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const SRC = path.join(ROOT, 'organes-detailles/sources');
const OUT = path.join(ROOT, 'organes-detailles/convertis');
const RAP = path.join(ROOT, 'organes-detailles/rapports');
mkdirSync(OUT, { recursive: true }); mkdirSync(RAP, { recursive: true });

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.decoder': MeshoptDecoder,
});

/* A3 : retourne chaque composante connexe si son volume signé est négatif.
 * Un maillage IA a souvent des orientations mixtes : on normalise. */
function orienterComposantes(doc) {
  let flippees = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION'); const idx = prim.getIndices();
      const n = idx ? idx.getCount() : pos.getCount();
      const tri = (i) => [0, 1, 2].map(k => idx ? idx.getScalar(i + k) : i + k);
      /* composantes par union-find sur les arêtes */
      const parent = new Map(); const find = (v) => { while (parent.get(v) !== v) { parent.set(v, parent.get(parent.get(v))); v = parent.get(v); } return v; };
      for (let i = 0; i < pos.getCount(); i++) parent.set(i, i);
      for (let i = 0; i < n; i += 3) { const t = tri(i); for (let k = 0; k < 3; k++) parent.set(find(t[k]), find(t[(k + 1) % 3])); }
      const vol = new Map();
      const get = (v, k) => pos.getScalar(v, k);
      for (let i = 0; i < n; i += 3) {
        const t = tri(i); const r = find(t[0]);
        const a = [get(t[0], 0), get(t[0], 1), get(t[0], 2)];
        const b = [get(t[1], 0), get(t[1], 1), get(t[1], 2)];
        const c = [get(t[2], 0), get(t[2], 1), get(t[2], 2)];
        const w = (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
        vol.set(r, (vol.get(r) || 0) + w);
      }
      for (const [racine, v] of vol) {
        if (v >= 0) continue;
        flippees++;
        for (let i = 0; i < n; i += 3) {
          const t = tri(i); if (find(t[0]) !== racine) continue;
          if (idx) { const a = idx.getScalar(i), b = idx.getScalar(i + 2); idx.setScalar(i, b); idx.setScalar(i + 2, a); }
        }
      }
    }
  }
  return { composantesRetournees: flippees };
}

const ORGANES = process.argv.slice(2).length ? process.argv.slice(2)
  : ['heart', 'lungs', 'brain', 'liver', 'kidneys', 'intestine', 'pancreas', 'eyeball', 'skin'];

function stats(doc) {
  let tris = 0, verts = 0, uvs = 0;
  const edge = new Map();
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION'); const idx = prim.getIndices();
      verts += pos.getCount(); uvs += prim.getAttribute('TEXCOORD_0') ? pos.getCount() : 0;
      const n = idx ? idx.getCount() : pos.getCount();
      tris += n / 3;
      for (let i = 0; i < n; i += 3) {
        const tri = [0, 1, 2].map(k => idx ? idx.getScalar(i + k) : (i + k));
        for (let k = 0; k < 3; k++) {
          const a = tri[k], b = tri[(k + 1) % 3];
          const key = a < b ? a + ':' + b : b + ':' + a;
          edge.set(key, (edge.get(key) || 0) + 1);
        }
      }
    }
  }
  let manifold = 0; for (const c of edge.values()) if (c !== 2) manifold++;
  return { tris, verts, uvs, aretesNonManifold: manifold };
}

function bboxVolumeSigne(doc) {
  const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  let vol = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION'); const idx = prim.getIndices();
      const count = pos.getCount();
      for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) {
        const v = pos.getScalar(i, k); mn[k] = Math.min(mn[k], v); mx[k] = Math.max(mx[k], v);
      }
      const n = idx ? idx.getCount() : count;
      const get = (i, k) => idx ? pos.getScalar(idx.getScalar(i), k) : pos.getScalar(i, k);
      for (let i = 0; i < n; i += 3) {
        const a = [get(i, 0), get(i, 1), get(i, 2)];
        const b = [get(i + 1, 0), get(i + 1, 1), get(i + 1, 2)];
        const c = [get(i + 2, 0), get(i + 2, 1), get(i + 2, 2)];
        vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
      }
    }
  }
  return { mn, mx, volumeSigne: vol };
}

for (const organe of ORGANES) {
  const t0 = Date.now();
  const doc = await io.read(path.join(SRC, organe + '.glb'));
  const avant = stats(doc);
  await doc.transform(dedup(), dequantize(), unpartition(), weld(), prune());
  /* A6 : purge de la transmission volumétrique. */
  for (const mat of doc.getRoot().listMaterials()) mat.setExtension('KHR_materials_volume', null);
  /* A3 : orientation de chaque composante connexe vers l'extérieur (volume signé). */
  const orientation = orienterComposantes(doc);
  /* Sortie propre : plus de meshopt, plus de quantification (données déquantifiées). */
  for (const ext of doc.getRoot().listExtensionsUsed()) {
    if (['EXT_meshopt_compression', 'KHR_mesh_quantization'].includes(ext.extensionName)) ext.dispose();
  }
  const apres = stats(doc);
  const bb = bboxVolumeSigne(doc);
  const file = path.join(OUT, organe + '.glb');
  await io.write(file, doc);
  const rapport = {
    organe, source: 'thebuggeddev/anatomy@8c0e6f32',
    avant, apres, bboxLocale: { min: bb.mn.map(v => +v.toFixed(6)), max: bb.mx.map(v => +v.toFixed(6)) },
    volumeSigne: +bb.volumeSigne.toFixed(3),
    volumeSignePositif: bb.volumeSigne > 0,
    textures: doc.getRoot().listTextures().map(t => t.getMimeType()),
    orientation, soudures: { sommetsAvant: avant.verts, sommetsApres: apres.verts },
    conversionsKo: Math.round((Date.now() - t0) / 10) / 100,
  };
  writeFileSync(path.join(RAP, 'conversion-' + organe + '.json'), JSON.stringify(rapport, null, 2));
  console.log(organe.padEnd(10), 'tris', String(apres.tris).padStart(7), '| sommets', String(apres.verts).padStart(7),
    '| UV', apres.uvs === apres.verts ? '100%' : Math.round(100 * apres.uvs / Math.max(1, apres.verts)) + '%',
    '| non-manifold', String(apres.aretesNonManifold).padStart(5), '| vol+ :', bb.volumeSigne > 0 ? 'oui' : 'NON',
    '|', Math.round((Date.now() - t0) / 100) / 10 + 's');
}
