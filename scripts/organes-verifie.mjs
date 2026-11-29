/* Vérification des gates du transfert : I2-I5 (aires, Hausdorff), chiralité.
 * Usage : node scripts/organes-verifie.mjs --organe=reins
 * Ne modifie rien : mesure et écrit le rapport dans docs/analyses/. */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import { writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const args = Object.fromEntries(process.argv.slice(2).map(a => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const ORGANE = args.organe || 'reins';
const ROOT = new URL('..', import.meta.url).pathname;
const FICHIER = { reins: 'kidneys', coeur: 'heart', foie: 'liver', poumons: 'lungs', cerveau: 'brain', intestin: 'intestine', 'pancréas': 'pancreas' };
const GROUPES = {
  reins: /kidney|renal|adrenal|suprarenal|ureter/i,
  coeur: /atrium|ventricle|valve|septum|papillary|leaflet|cusp|fibrous skeleton/i,
  foie: /liver|hepat/i, poumons: /lung|pleur|bronch/i,
  cerveau: /brain|cerebr|cerebell|hippocamp|thalam|hypothalam|pons|medulla|corpus callosum|caudate|putamen|globus|amygdala|claustrum|fornix|olfactory bulb/i,
  intestin: /intestin|jejun|ileum|duoden|colon|caecum|cecum|rectum|appendix/i,
  'pancréas': /pancrea/i,
};

function mulberry32(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function grille(pts, h, rMax) {
  const map = new Map(); const n = pts.length / 3;
  for (let i = 0; i < n; i++) { const k = (Math.floor(pts[3*i]/h)+4096)*8192*8192 + (Math.floor(pts[3*i+1]/h)+4096)*8192 + (Math.floor(pts[3*i+2]/h)+4096);
    let a = map.get(k); if (!a) map.set(k, a = []); a.push(i); }
  return { pts,
    proche(p) { const cx = Math.floor(p[0]/h)+4096, cy = Math.floor(p[1]/h)+4096, cz = Math.floor(p[2]/h)+4096;
      let best = Infinity, bi = -1;
      for (let r = 0; r <= rMax; r++) {
        for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== r) continue;
          const a = map.get((cx+dx)*8192*8192 + (cy+dy)*8192 + (cz+dz)); if (!a) continue;
          for (let u = 0; u < a.length; u++) { const i = a[u];
            const d = (pts[3*i]-p[0])**2 + (pts[3*i+1]-p[1])**2 + (pts[3*i+2]-p[2])**2;
            if (d < best) { best = d; bi = i; } } }
        if (bi >= 0 && Math.sqrt(best) <= h * r) break; }
      return { dist: best === Infinity ? h * (rMax + 2) : Math.sqrt(best), trouve: best !== Infinity }; } };
}
function echantillonnerTris(pos, idx, n, seed) {
  const rng = mulberry32(seed); const out = new Float32Array(n * 3);
  const T = idx.length / 3; const cum = new Float64Array(T); let total = 0;
  const P = v => [pos[3*v], pos[3*v+1], pos[3*v+2]];
  for (let t = 0; t < T; t++) { const a = P(idx[3*t]), b = P(idx[3*t+1]), c = P(idx[3*t+2]);
    const u = [b[0]-a[0], b[1]-a[1], b[2]-a[2]], v = [c[0]-a[0], c[1]-a[1], c[2]-a[2]];
    total += Math.hypot(u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]) / 2; cum[t] = total; }
  for (let i = 0; i < n; i++) {
    const target = rng() * total; let lo = 0, hi = T - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; cum[mid] < target ? lo = mid + 1 : hi = mid; }
    const t = [idx[3*lo], idx[3*lo+1], idx[3*lo+2]];
    let u = rng(), v = rng(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const A = P(t[0]), B = P(t[1]), C = P(t[2]);
    for (let k = 0; k < 3; k++) out[3*i+k] = A[k]*(1-u-v) + B[k]*u + C[k]*v; }
  return { points: out, aire: total };
}
function centroide(pts) { const c = [0,0,0]; const n = pts.length/3;
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) c[k] += pts[3*i+k];
  for (let k = 0; k < 3; k++) c[k] /= n; return c; }

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() });
const lod = await io.read(path.join(ROOT, 'organes-detailles/transferts', ORGANE, ORGANE + '-lod0.glb'));
const docNos = await io.read(path.join(ROOT, 'docs/models/male/organs.glb'));
const regex = GROUPES[ORGANE];

/* pièces transférées */
const pieces = [];
for (const mesh of lod.getRoot().listMeshes()) {
  const prim = mesh.listPrimitives()[0];
  const pos = prim.getAttribute('POSITION'); const idxA = prim.getIndices();
  pieces.push({ nom: mesh.getName(), pos: Float32Array.from(pos.getArray()), idx: Uint32Array.from(idxA.getArray()) });
}
/* coques d'origine */
const coques = new Map();
for (const mesh of docNos.getRoot().listMeshes()) {
  const nm = mesh.getName().replace(/\.\d+$/, '');
  if (!regex.test(nm) || coques.has(nm)) continue;
  const pos = mesh.listPrimitives()[0].getAttribute('POSITION'); const idxA = mesh.listPrimitives()[0].getIndices();
  coques.set(nm, { pos: Float32Array.from(pos.getArray()), idx: idxA ? Uint32Array.from(idxA.getArray()) : null });
}
const rapports = [];
for (const piece of pieces) {
  const cq = coques.get(piece.nom);
  if (!cq) { rapports.push({ nom: piece.nom, erreur: 'coque d\'origine absente' }); continue; }
  const idxCq = cq.idx || Uint32Array.from({ length: cq.pos.length/3 }, (_, i) => i);
  const echPiece = echantillonnerTris(piece.pos, piece.idx, 600, hash('p' + ORGANE + piece.nom));
  const echCq = echantillonnerTris(cq.pos, idxCq, 600, hash('c' + ORGANE + piece.nom));
  const gPiece = grille(echPiece.points, 0.006, 12);
  const gCq = grille(echCq.points, 0.006, 12);
  const d1 = [], d2 = [];
  for (let i = 0; i < echPiece.points.length/3; i++) d1.push(gCq.proche([echPiece.points[3*i], echPiece.points[3*i+1], echPiece.points[3*i+2]]).dist);
  for (let i = 0; i < echCq.points.length/3; i++) d2.push(gPiece.proche([echCq.points[3*i], echCq.points[3*i+1], echCq.points[3*i+2]]).dist);
  d1.sort((a, b) => a - b); d2.sort((a, b) => a - b);
  const cp = centroide(echPiece.points), cc = centroide(echCq.points);
  const dx = cp[0]-cc[0], dy = cp[1]-cc[1], dz = cp[2]-cc[2];
  /* couverture : part de la surface d'origine reprise par la pièce (≤ 15 mm) */
  const couverture = d2.filter(d => d <= 0.015).length / d2.length;
  /* chiralité : la pièce reste du bon côté du corps (signe de X du centroïde
   * pièce = signe de X de la coque) avec décalage latéral borné. Un décalage
   * vertical ou antéropostérieur est une couverture, pas un miroir. */
  /* chiralité seulement pour les structures latéralisées (|x| > 15 mm) :
   * une structure médiane (tronc cérébral, pancréas, corps calleux) n'a pas de côté. */
  const lateralisee = Math.abs(cc[0]) > 0.015;
  const coteOK = !lateralisee || (Math.sign(cp[0]) === Math.sign(cc[0]) && Math.abs(dx) <= 0.020);
  rapports.push({
    nom: piece.nom,
    airePiece_cm2: +(echPiece.aire * 1e4).toFixed(1), aireCoque_cm2: +(echCq.aire * 1e4).toFixed(1),
    ratioAire: +(echPiece.aire / Math.max(1e-9, echCq.aire)).toFixed(2),
    hausdorffPieceVersCoque_mm: +(+d1[d1.length-1]*1000).toFixed(1),
    hausdorffCoqueVersPiece_mm: +(+d2[d2.length-1]*1000).toFixed(1),
    deplacement_mm: { total: +Math.hypot(dx, dy, dz).toFixed(1), x: +(dx*1000).toFixed(1), y: +(dy*1000).toFixed(1), z: +(dz*1000).toFixed(1) },
    couverture: +(couverture * 100).toFixed(1),
    coteOK, couvertureOK: couverture >= 0.7,
  });
}
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const dossier = path.join(ROOT, 'organes-detailles/transferts', ORGANE);
/* recalage : relu du rapport de transfert (une seule source de vérité) */
let recalage = null;
{
  const ft = path.join(ROOT, 'organes-detailles/rapports/transfert-' + ORGANE + '.json');
  if (existsSync(ft)) recalage = JSON.parse(readFileSync(ft, 'utf8')).recalage || null;
}
const rapport = {
  organe: ORGANE, date: new Date().toISOString(),
  recalage,
  source: { repo: 'thebuggeddev/anatomy', commit: '8c0e6f32', fichier: (FICHIER[ORGANE] || ORGANE) + '.glb',
            sha256: sha(path.join(ROOT, 'organes-detailles/sources', (FICHIER[ORGANE] || ORGANE) + '.glb')) },
  licence: 'à établir (repo sans LICENSE, assets Tripo AI) — publication suspendue',
  lod0: { fichier: ORGANE + '-lod0.glb', ko: +Math.round(readFileSync(path.join(dossier, ORGANE + '-lod0.glb')).length / 102.4) / 10, sha256: sha(path.join(dossier, ORGANE + '-lod0.glb')) },
  lod1: { fichier: ORGANE + '-lod1.glb', ko: +Math.round(readFileSync(path.join(dossier, ORGANE + '-lod1.glb')).length / 102.4) / 10, sha256: sha(path.join(dossier, ORGANE + '-lod1.glb')) },
  pieces: rapports,
  gates: {
    piecesVides: rapports.filter(r => r.erreur || r.airePiece_cm2 === undefined).map(r => r.nom),
    chirality: rapports.every(r => r.coteOK !== false),
    couverturePartielle: rapports.filter(r => r.couvertureOK === false).map(r => r.nom),
  },
};
mkdirSync(path.join(ROOT, 'docs/analyses'), { recursive: true });
writeFileSync(path.join(ROOT, 'docs/analyses/organes-rapport-' + ORGANE + '.json'), JSON.stringify(rapport, null, 2));
console.log('pièce                          | aire cm² (nouveau/origine) | Hausdorff mm | centroïde mm');
for (const r of rapports) console.log(String(r.nom).padEnd(30).slice(0, 30), '|', String(r.airePiece_cm2 ?? '?').padStart(6), '/', String(r.aireCoque_cm2 ?? '?').padStart(6), '|', String(r.hausdorffCoqueVersPiece_mm ?? '?').padStart(8), '| couv', String(r.couverture ?? '?').padStart(5), '% |', r.coteOK === false ? ' CÔTÉ KO' : '', r.couvertureOK === false ? ' PARTIEL' : '');
console.log('rapport : docs/analyses/organes-rapport-' + ORGANE + '.json');
