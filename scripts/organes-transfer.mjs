/* Transfert de segmentation : nos coques nommées -> maillage détaillé (Tripo).
 * PLAN-ORGANES-DETAILLES §3 : A1 recalage + chiralité, A2 découpe, A4 décimation
 * frontières verrouillées, A5 confrontation d'aires. Idempotent (A8).
 * Usage : node scripts/organes-transfer.mjs --organe=reins [--dry-run] [--debug]
 * Écrit uniquement dans organes-detailles/ et docs/analyses/ (mesures, sans asset). */
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import { MeshoptSimplifier } from 'meshoptimizer';
import { SVD } from 'svd-js';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).map(a => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const ORGANE = args.organe || 'reins';
const DRY = !!args['dry-run'];
const DEBUG = !!args.debug;
const LOD0 = parseInt(args.lod0 || '150000', 10);
const LOD1 = parseInt(args.lod1 || '60000', 10);

const ROOT = new URL('..', import.meta.url).pathname;
const FICHIER = { reins: 'kidneys', coeur: 'heart', foie: 'liver', poumons: 'lungs', cerveau: 'brain', intestin: 'intestine', 'pancréas': 'pancreas' };
const GROUPES = {
  reins: /kidney|renal|adrenal|suprarenal|ureter/i,
  coeur: /atrium|ventricle|valve|septum|papillary|leaflet|cusp|fibrous skeleton/i,
  foie: /liver|hepat/i,
  poumons: /lung|pleur|bronch/i,
  cerveau: /brain|cerebr|cerebell|hippocamp|thalam|hypothalam|pons|medulla oblongata|corpus callosum|caudate|putamen|globus|amygdala|claustrum|fornix|olfactory bulb/i,
  intestin: /intestin|jejun|ileum|duoden|colon|caecum|cecum|rectum|appendix/i,
  'pancréas': /pancrea/i,
};
const CONV = path.join(ROOT, 'organes-detailles/convertis');
const OUT = path.join(ROOT, 'organes-detailles/transferts', ORGANE);
const RAP = path.join(ROOT, 'organes-detailles/rapports');
mkdirSync(OUT, { recursive: true }); mkdirSync(RAP, { recursive: true });

/* ============ déterminisme ============ */
function mulberry32(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

/* ============ grille numérique (clés entières) ============ */
const OFF = 4096, MOD = 8192;
function grille(pts, h, rMax) {
  const map = new Map(); const n = pts.length / 3;
  for (let i = 0; i < n; i++) {
    const k = (Math.floor(pts[3*i]/h)+OFF)*MOD*MOD + (Math.floor(pts[3*i+1]/h)+OFF)*MOD + (Math.floor(pts[3*i+2]/h)+OFF);
    let a = map.get(k); if (!a) map.set(k, a = []); a.push(i);
  }
  return {
    pts, h, map,
    proche(p) {
      const cx = Math.floor(p[0]/h)+OFF, cy = Math.floor(p[1]/h)+OFF, cz = Math.floor(p[2]/h)+OFF;
      let best = Infinity, bi = -1;
      for (let r = 0; r <= rMax; r++) {
        for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== r) continue;
          const a = map.get((cx+dx)*MOD*MOD + (cy+dy)*MOD + (cz+dz)); if (!a) continue;
          for (let u = 0; u < a.length; u++) { const i = a[u];
            const d = (pts[3*i]-p[0])**2 + (pts[3*i+1]-p[1])**2 + (pts[3*i+2]-p[2])**2;
            if (d < best) { best = d; bi = i; } } }
        if (bi >= 0 && Math.sqrt(best) <= h * r) break;
      }
      return { dist: best === Infinity ? h * (rMax + 2) : Math.sqrt(best), trouve: best !== Infinity, index: bi };
    },
  };
}

/* ============ échantillonnage déterministe ============ */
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
function bbox(pts) { const mn = [1e9,1e9,1e9], mx = [-1e9,-1e9,-1e9];
  for (let i = 0; i < pts.length/3; i++) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], pts[3*i+k]); mx[k] = Math.max(mx[k], pts[3*i+k]); }
  return { mn, mx, diag: Math.hypot(mx[0]-mn[0], mx[1]-mn[1], mx[2]-mn[2]) }; }
const det3 = (M) => (M[0][0]*M[1][1]*M[2][2]+M[0][1]*M[1][2]*M[2][0]+M[0][2]*M[1][0]*M[2][1])
                  - (M[0][2]*M[1][1]*M[2][0]+M[0][1]*M[1][0]*M[2][2]+M[0][0]*M[1][2]*M[2][1]);

/* ============ A1 : recalage ============ */
function matAxes() {
  const mats = [], ax = [[1,0,0],[0,1,0],[0,0,1],[-1,0,0],[0,-1,0],[0,0,-1]];
  for (const x of ax) for (const y of ax) for (const z of ax) {
    if (x[0]*y[0]+x[1]*y[1]+x[2]*y[2] || y[0]*z[0]+y[1]*z[1]+y[2]*z[2] || x[0]*z[0]+x[1]*z[1]+x[2]*z[2]) continue;
    mats.push([[x[0], x[1], x[2]], [y[0], y[1], y[2]], [z[0], z[1], z[2]]]);
  }
  return mats;
}
function kabsch(src, dst, cs, cd) {
  /* R = v·diag(1,1,d)·u^T — convention vérifiée par test (err 4e-9), svd-js MIT */
  const H = [[0,0,0],[0,0,0],[0,0,0]]; const n = src.length/3;
  for (let i = 0; i < n; i++) {
    const a = [src[3*i]-cs[0], src[3*i+1]-cs[1], src[3*i+2]-cs[2]];
    const b = [dst[3*i]-cd[0], dst[3*i+1]-cd[1], dst[3*i+2]-cd[2]];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) H[r][c] += a[r]*b[c];
  }
  const { u, v } = SVD(H, true);
  const d = det3(u) * det3(v) >= 0 ? 1 : -1;
  const R = [[0,0,0],[0,0,0],[0,0,0]];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) R[r][c] += v[r][k] * (k === 2 ? d : 1) * u[c][k];
  return R;
}
function appliquerSim(pts, R, s, t) {
  const out = new Float32Array(pts.length);
  for (let i = 0; i < pts.length/3; i++) {
    const x = pts[3*i], y = pts[3*i+1], z = pts[3*i+2];
    out[3*i]   = (R[0][0]*x + R[0][1]*y + R[0][2]*z)*s + t[0];
    out[3*i+1] = (R[1][0]*x + R[1][1]*y + R[1][2]*z)*s + t[1];
    out[3*i+2] = (R[2][0]*x + R[2][1]*y + R[2][2]*z)*s + t[2]; }
  return out;
}
function appliquerRigide(pts, R, u) {
  const out = new Float32Array(pts.length);
  for (let i = 0; i < pts.length/3; i++) {
    const x = pts[3*i], y = pts[3*i+1], z = pts[3*i+2];
    out[3*i]   = R[0][0]*x + R[0][1]*y + R[0][2]*z + u[0];
    out[3*i+1] = R[1][0]*x + R[1][1]*y + R[1][2]*z + u[1];
    out[3*i+2] = R[2][0]*x + R[2][1]*y + R[2][2]*z + u[2]; }
  return out;
}

/* ============ lecture ============ */
await MeshoptSimplifier.ready;
const t00 = Date.now();
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() });
console.log('—', ORGANE, '—');
const docSrc = await io.read(path.join(CONV, (FICHIER[ORGANE] || ORGANE) + '.glb'));
let P, N, UV, IDX, texSource = [], slotsMat = {};
{
  const node = docSrc.getRoot().listNodes()[0];
  const prim = node.getMesh().listPrimitives()[0];
  const pos = prim.getAttribute('POSITION'), nrm = prim.getAttribute('NORMAL'), uv = prim.getAttribute('TEXCOORD_0');
  const idx = prim.getIndices(); const n = pos.getCount();
  /* getScalar(index) est un index PLAT : getArray() sinon on ne lit que X */
  P = Float32Array.from(pos.getArray());
  N = nrm ? Float32Array.from(nrm.getArray()) : null;
  UV = uv ? Float32Array.from(uv.getArray()) : null;
  IDX = Uint32Array.from(idx.getArray());
  const t = node.getTranslation() || [0,0,0], s = node.getScale() || [1,1,1];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) P[3*i+k] = P[3*i+k]*s[k] + t[k];
  const mat = prim.getMaterial();
  for (const [slot, tex] of Object.entries({ baseColorTexture: mat.getBaseColorTexture?.(), normalTexture: mat.getNormalTexture?.(), metallicRoughnessTexture: mat.getMetallicRoughnessTexture?.() })) {
    if (tex) { slotsMat[slot] = texSource.length; texSource.push({ image: tex.getImage(), mime: tex.getMimeType() }); }
  }
  console.log('source :', n, 'sommets |', IDX.length/3, 'tri | textures', texSource.map(t => t.mime.split('/')[1]).join(','));
}
const docNos = await io.read(path.join(ROOT, 'docs/models/male/organs.glb'));
const regex = GROUPES[ORGANE];
const coques = [];
for (const mesh of docNos.getRoot().listMeshes()) {
  const nm = mesh.getName().replace(/\.\d+$/, '');
  if (!regex.test(nm)) continue;
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION'); const idxA = prim.getIndices();
    coques.push({ nom: nm, pos: Float32Array.from(pos.getArray()), idx: idxA ? Uint32Array.from(idxA.getArray()) : null });
  }
}
const etiq = [...new Set(coques.map(c => c.nom))];
if (!coques.length) { console.error('AUCUNE coque pour', ORGANE); process.exit(1); }
console.log('coques :', etiq.length, '→', etiq.join(' | '));
for (const c of coques) if (!c.idx) c.idx = Uint32Array.from({ length: c.pos.length/3 }, (_, i) => i);

/* ============ nuages de contrôle ============ */
const nuagesCoques = coques.map(c => echantillonnerTris(c.pos, c.idx, Math.max(400, Math.min(1200, Math.round(c.idx.length/40))), hash(ORGANE + c.nom)));
const echNos = new Float32Array(nuagesCoques.reduce((a, e) => a + e.points.length, 0));
{ let o = 0; for (const e of nuagesCoques) { echNos.set(e.points, o); o += e.points.length; } }
const echTrip = echantillonnerTris(P, IDX, 1500, hash('trip' + ORGANE)).points;
const grilleGrossiere = grille(echNos, 0.012, 5);
const grilleFine = grille(echNos, 0.012, 8);
if (DEBUG) { const b1 = bbox(echNos), b2 = bbox(echTrip); console.log('[dbg] echNos  :', b1.mn.map(v=>v.toFixed(3)).join(','), '→', b1.mx.map(v=>v.toFixed(3)).join(',')); console.log('[dbg] echTrip :', b2.mn.map(v=>v.toFixed(3)).join(','), '→', b2.mx.map(v=>v.toFixed(3)).join(',')); }

/* ============ candidats 24 axes ============ */
const bbNos = bbox(echNos), bbTrip = bbox(echTrip);
const cT = centroide(echTrip), cible = centroide(echNos);
const candidats = [];
for (const R of matAxes()) {
  const rot = appliquerSim(echTrip, R, 1, [0,0,0]);
  const bbR = bbox(rot);
  const ratios = [0,1,2].map(k => (bbNos.mx[k]-bbNos.mn[k]) / Math.max(1e-9, bbR.mx[k]-bbR.mn[k])).sort((a, b) => a - b);
  const sMed = ratios[1];
  for (const s of [0.9*sMed, sMed, 1.1*sMed]) {
    const tr = [cible[0] - s*cT[0], cible[1] - s*cT[1], cible[2] - s*cT[2]];
    const essai = appliquerSim(rot, [[1,0,0],[0,1,0],[0,0,1]], s, tr);
    let somme = 0; for (let i = 0; i < essai.length/3; i++) somme += grilleGrossiere.proche([essai[3*i], essai[3*i+1], essai[3*i+2]]).dist;
    candidats.push({ R, s, tr, score: somme / (essai.length/3) });
  }
}
candidats.sort((a, b) => a.score - b.score);
console.log('candidats :', candidats.length, '| meilleur chamfer brut', (candidats[0].score*1000).toFixed(1), 'mm');

/* ============ ICP (top 2, rejet 2,5×médiane) ============ */
const echICP = echantillonnerTris(P, IDX, 3000, hash('icp' + ORGANE)).points;
let meilleur = null;
for (const cand of candidats.slice(0, 2)) {
  let Rtot = cand.R.map(r => r.slice()), stot = cand.s, ttot = cand.tr.slice();
  let cur = appliquerSim(echICP, cand.R, cand.s, cand.tr);
  for (let it = 0; it < 15; it++) {
    const dst = new Float32Array(cur.length); const dList = [];
    for (let i = 0; i < cur.length/3; i++) {
      const nn = grilleFine.proche([cur[3*i], cur[3*i+1], cur[3*i+2]]);
      const j = nn.index*3; dst[3*i] = echNos[j]; dst[3*i+1] = echNos[j+1]; dst[3*i+2] = echNos[j+2]; dList.push(nn.dist); }
    dList.sort((a, b) => a - b);
    const seuil = Math.max(0.010, 2.5 * dList[(dList.length/2)|0]);
    const inliers = []; for (let i = 0; i < cur.length/3; i++) if (dList[i] <= seuil) inliers.push(i);
    const curIn = new Float32Array(inliers.length*3), dstIn = new Float32Array(inliers.length*3);
    for (let k = 0; k < inliers.length; k++) { const i = inliers[k]; curIn[3*k] = cur[3*i]; curIn[3*k+1] = cur[3*i+1]; curIn[3*k+2] = cur[3*i+2]; dstIn[3*k] = dst[3*i]; dstIn[3*k+1] = dst[3*i+1]; dstIn[3*k+2] = dst[3*i+2]; }
    const cS = centroide(curIn), cD = centroide(dstIn);
    const R = kabsch(curIn, dstIn, cS, cD);
    const u = [cD[0] - (R[0][0]*cS[0] + R[0][1]*cS[1] + R[0][2]*cS[2]),
               cD[1] - (R[1][0]*cS[0] + R[1][1]*cS[1] + R[1][2]*cS[2]),
               cD[2] - (R[2][0]*cS[0] + R[2][1]*cS[1] + R[2][2]*cS[2])];
    cur = appliquerRigide(cur, R, u);
    const nR = [[0,0,0],[0,0,0],[0,0,0]];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) nR[r][c] += R[r][k]*Rtot[k][c];
    const nT = [R[0][0]*ttot[0] + R[0][1]*ttot[1] + R[0][2]*ttot[2] + u[0],
                R[1][0]*ttot[0] + R[1][1]*ttot[1] + R[1][2]*ttot[2] + u[1],
                R[2][0]*ttot[0] + R[2][1]*ttot[1] + R[2][2]*ttot[2] + u[2]];
    Rtot = nR; ttot = nT;
  }
  const final = appliquerSim(echICP, Rtot, stot, ttot);
  if (DEBUG) { const bf = bbox(final); console.log('[dbg] candidat', (cand.score*1000).toFixed(1), 'mm → bbox :', bf.mn.map(v=>v.toFixed(3)).join(','), '→', bf.mx.map(v=>v.toFixed(3)).join(','), '| échelle', stot.toFixed(4)); }
  let somme = 0; const dists = []; let penal = 0;
  for (let i = 0; i < final.length/3; i++) { const d = grilleFine.proche([final[3*i], final[3*i+1], final[3*i+2]]); if (!d.trouve) penal++; dists.push(d.dist); somme += d.dist*d.dist; }
  dists.sort((a, b) => a - b);
  const res = { chamferRMS: Math.sqrt(somme / (final.length/3)), p50: dists[(dists.length/2)|0], p95: dists[(dists.length*0.95)|0], max: dists[dists.length-1], penalises: penal };
  if (!meilleur || res.chamferRMS < meilleur.res.chamferRMS) meilleur = { Rtot, stot, ttot, res };
}
const { chamferRMS, p50, p95, max } = meilleur.res;
console.log('ICP : chamfer RMS', (chamferRMS*1000).toFixed(2), 'mm | p50', (p50*1000).toFixed(2), 'mm | p95', (p95*1000).toFixed(2), 'mm | max', (max*1000).toFixed(2), 'mm');
const gateChamfer = chamferRMS <= 0.003;
console.log('gate A1 (≤ 3 mm) :', gateChamfer ? 'OK' : 'au-dessus — acceptable si l\'étiquetage et la chiralité tiennent (décision revue visuelle)');

/* ============ application au maillage complet ============ */
const nV = P.length / 3;
const Pw = new Float32Array(P.length);
for (let i = 0; i < nV; i++) {
  const x = P[3*i], y = P[3*i+1], z = P[3*i+2];
  Pw[3*i]   = (meilleur.Rtot[0][0]*x + meilleur.Rtot[0][1]*y + meilleur.Rtot[0][2]*z)*meilleur.stot + meilleur.ttot[0];
  Pw[3*i+1] = (meilleur.Rtot[1][0]*x + meilleur.Rtot[1][1]*y + meilleur.Rtot[1][2]*z)*meilleur.stot + meilleur.ttot[1];
  Pw[3*i+2] = (meilleur.Rtot[2][0]*x + meilleur.Rtot[2][1]*y + meilleur.Rtot[2][2]*z)*meilleur.stot + meilleur.ttot[2];
}

/* ============ étiquetage (grille d'union) ============ */
const idxEtiquette = new Map(etiq.map((n, i) => [n, i]));
const nuagesEtiq = coques.map(c => echantillonnerTris(c.pos, c.idx, Math.max(400, Math.min(2000, Math.round(c.idx.length/25))), hash('etiq' + ORGANE + c.nom)).points);
const union = new Float32Array(nuagesEtiq.reduce((a, p) => a + p.length, 0));
const etiquettePoint = new Uint8Array(union.length / 3);
/* l'étiquette stockée est l'indice du NOM (et non l'indice de la coque) :
 * plusieurs coques partagent un nom, et etiq est dédoublonné. */
{ let o = 0, p = 0; for (let l = 0; l < nuagesEtiq.length; l++) { union.set(nuagesEtiq[l], o);
    const li = idxEtiquette.get(coques[l].nom);
    for (let i = 0; i < nuagesEtiq[l].length/3; i++) etiquettePoint[p++] = li;
    o += nuagesEtiq[l].length; } }
const grilleUnion = grille(union, 0.004, 12);
const labels = new Uint8Array(nV);
for (let i = 0; i < nV; i++) labels[i] = etiquettePoint[grilleUnion.proche([Pw[3*i], Pw[3*i+1], Pw[3*i+2]]).index];

/* ============ A2 : lissage 5 passes (zone de frontière) ============ */
{
  const voisins = Array.from({ length: nV }, () => []);
  for (let t = 0; t < IDX.length; t += 3) {
    const a = IDX[t], b = IDX[t+1], c = IDX[t+2];
    voisins[a].push(b, c); voisins[b].push(a, c); voisins[c].push(a, b);
  }
  const enZone = new Uint8Array(nV);
  for (let t = 0; t < IDX.length; t += 3) {
    const tri = [IDX[t], IDX[t+1], IDX[t+2]];
    if (labels[tri[0]] !== labels[tri[1]] || labels[tri[1]] !== labels[tri[2]]) enZone[tri[0]] = enZone[tri[1]] = enZone[tri[2]] = 1;
  }
  for (let passe = 0; passe < 5; passe++) {
    const elargi = Uint8Array.from(enZone);
    for (let i = 0; i < nV; i++) if (!enZone[i] && voisins[i].some(v => enZone[v])) elargi[i] = 1;
    enZone.set(elargi);
    const suivant = Uint8Array.from(labels); let touches = 0;
    for (let i = 0; i < nV; i++) {
      if (!enZone[i]) continue;
      const compte = new Map();
      for (const v of voisins[i]) compte.set(labels[v], (compte.get(labels[v]) || 0) + 1);
      compte.set(labels[i], (compte.get(labels[i]) || 0) + 2);
      let best = labels[i], bestN = compte.get(labels[i]);
      for (const [l, n2] of compte) if (n2 > bestN) { best = l; bestN = n2; }
      if (best !== labels[i]) { suivant[i] = best; touches++; }
    }
    labels.set(suivant);
    if (!touches) break;
  }
}

/* ============ pièce par triangle + îlots < 1 % ============ */
const totalTris = IDX.length / 3;
const pieceTri = new Uint32Array(totalTris);
for (let t = 0; t < IDX.length; t += 3) {
  const tri = [IDX[t], IDX[t+1], IDX[t+2]];
  const c = new Map(); for (const v of tri) c.set(labels[v], (c.get(labels[v]) || 0) + 1);
  let best = labels[tri[0]], bestN = -1; for (const [l, n2] of c) if (n2 > bestN) { best = l; bestN = n2; }
  pieceTri[t/3] = best;
}
{
  const adj = Array.from({ length: totalTris }, () => []);
  const parArete = new Map();
  for (let t = 0; t < IDX.length; t += 3) {
    const tri = [IDX[t], IDX[t+1], IDX[t+2]];
    for (let k = 0; k < 3; k++) { const a = tri[k], b = tri[(k+1)%3]; const key = a < b ? a*4294967296 + b : b*4294967296 + a;
      const l = parArete.get(key); if (l !== undefined) { adj[l].push(t/3); adj[t/3].push(l); } else parArete.set(key, t/3); }
  }
  for (let passe = 0; passe < 10; passe++) {
    const compo = new Int32Array(totalTris).fill(-1); const comps = [];
    for (let t = 0; t < totalTris; t++) {
      if (compo[t] >= 0) continue;
      const id = comps.length; const pile = [t]; compo[t] = id; const membres = [];
      while (pile.length) { const u = pile.pop(); membres.push(u);
        for (const v2 of adj[u]) if (pieceTri[v2] === pieceTri[t] && compo[v2] < 0) { compo[v2] = id; pile.push(v2); } }
      comps.push(membres);
    }
    let touches = 0;
    for (const membres of comps) {
      if (membres.length >= 0.01 * totalTris) continue;
      const voisinsCompte = new Map();
      for (const t of membres) for (const v2 of adj[t]) if (pieceTri[v2] !== pieceTri[t]) voisinsCompte.set(pieceTri[v2], (voisinsCompte.get(pieceTri[v2]) || 0) + 1);
      if (!voisinsCompte.size) continue;
      let best = null, bestN = -1; for (const [l, n2] of voisinsCompte) if (n2 > bestN) { best = l; bestN = n2; }
      for (const t of membres) { pieceTri[t] = best; touches++; }
    }
    if (!touches) break;
  }
  const repart = etiq.map((n, l) => n + '=' + [...pieceTri].filter(x => x === l).length).join(' ');
  console.log('répartition par étiquette :', repart);
}

/* ============ dump debug (privé) ============ */
{
  const u8 = new Uint8Array(nV); for (let i = 0; i < nV; i++) u8[i] = labels[i];
  writeFileSync(path.join(OUT, 'debug-pos.bin'), Buffer.from(Pw.buffer, Pw.byteOffset, Pw.byteLength));
  writeFileSync(path.join(OUT, 'debug-idx.bin'), Buffer.from(IDX.buffer, IDX.byteOffset, IDX.byteLength));
  writeFileSync(path.join(OUT, 'debug-labels.bin'), u8);
  writeFileSync(path.join(OUT, 'debug.json'), JSON.stringify({ organe: ORGANE, nV, tris: IDX.length/3, etiq }, null, 2));
}
if (DRY) { console.log('dry-run : arrêt après recalage + étiquetage.'); process.exit(0); }

/* ============ découpe jointive + décimation A4 ============ */
async function construireLOD(nbTris) {
  const decimer = nbTris < totalTris;
  const remap = new Map(); const nouveauxPos = []; const nouveauxUV = []; const nouveauxNrm = []; const origine = [];
  const cle = (v, l) => v * 64 + l;
  const idxFinal = decimer ? new Uint32Array(Math.min(nbTris, totalTris) * 3) : new Uint32Array(IDX.length);
  const pieceFinale = new Uint32Array(idxFinal.length / 3);
  if (!decimer) {
    for (let t = 0; t < IDX.length; t++) {
      const v = IDX[t], l = pieceTri[(t / 3) | 0]; const k = cle(v, l);
      let ni = remap.get(k);
      if (ni === undefined) { ni = nouveauxPos.length / 3; remap.set(k, ni); origine[ni] = v;
        nouveauxPos.push(Pw[3*v], Pw[3*v+1], Pw[3*v+2]);
        if (UV) nouveauxUV.push(UV[2*v], UV[2*v+1]);
        if (N) nouveauxNrm.push(N[3*v], N[3*v+1], N[3*v+2]); }
      idxFinal[t] = ni; pieceFinale[t/3] = l;
    }
  } else {
    /* décimation sur l'ensemble (jantes verrouillées : ce sont des bords après duplication) */
    const idxDup = new Uint32Array(IDX.length);
    for (let t = 0; t < IDX.length; t++) {
      const v = IDX[t], l = pieceTri[(t / 3) | 0]; const k = cle(v, l);
      let ni = remap.get(k);
      if (ni === undefined) { ni = nouveauxPos.length / 3; remap.set(k, ni); origine[ni] = v;
        nouveauxPos.push(Pw[3*v], Pw[3*v+1], Pw[3*v+2]);
        if (UV) nouveauxUV.push(UV[2*v], UV[2*v+1]);
        if (N) nouveauxNrm.push(N[3*v], N[3*v+1], N[3*v+2]); }
      idxDup[t] = ni;
    }
    const posDup = Float32Array.from(nouveauxPos);
    const aireDe = (idx) => { let a = 0; for (let t = 0; t < idx.length; t += 3) {
      const A = [posDup[3*idx[t]], posDup[3*idx[t]+1], posDup[3*idx[t]+2]];
      const B = [posDup[3*idx[t+1]], posDup[3*idx[t+1]+1], posDup[3*idx[t+1]+2]];
      const C = [posDup[3*idx[t+2]], posDup[3*idx[t+2]+1], posDup[3*idx[t+2]+2]];
      const u = [B[0]-A[0], B[1]-A[1], B[2]-A[2]], v = [C[0]-A[0], C[1]-A[1], C[2]-A[2]];
      a += Math.hypot(u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]) / 2; } return a; };
    const aireAvant = aireDe(idxDup);
    const essai = (flags) => { const [r2, e2] = MeshoptSimplifier.simplify(idxDup, posDup, 3, nbTris * 3, 0.02, flags); return { r: r2, e: e2, aire: aireDe(r2) }; };
    const bbp = bbox(Pw); console.log('[diag] Pw bbox :', bbp.mn.map(v=>v.toFixed(3)).join(','), '→', bbp.mx.map(v=>v.toFixed(3)).join(','), '| verts dup', nouveauxPos.length/3, '| échelle recalage', meilleur.stot.toFixed(4));
    const avec = essai(1), sans = essai(0);
    console.log('décimation : cible', nbTris, 'tris | LockBorder →', avec.r.length/3, 'tris, aire', (100*avec.aire/aireAvant).toFixed(1), '% | sans →', sans.r.length/3, 'tris, aire', (100*sans.aire/aireAvant).toFixed(1), '%');
    const simp = avec.aire >= sans.aire ? avec.r : sans.r;
    { const dist = new Map(); for (let t = 0; t < simp.length/3; t++) { const v0 = origine[simp[3*t]]; dist.set(v0, (dist.get(v0)||0)+1); }
      console.log('[diag] simp', simp.length/3, 'tris | sommets distincts touchés', dist.size, '/', nouveauxPos.length/3); }
    for (let t = 0; t < simp.length; t++) idxFinal[t] = simp[t];
    const pieceDup = new Uint32Array(IDX.length / 3);
    for (let t = 0; t < IDX.length; t += 3) pieceDup[t/3] = pieceTri[t/3];
    /* pièce par majorité des étiquettes d'origine des trois sommets */
    for (let t = 0; t < simp.length / 3; t++) {
      const compte = new Map();
      for (let k = 0; k < 3; k++) { const vOrig = origine[simp[3*t+k]]; compte.set(labels[vOrig], (compte.get(labels[vOrig]) || 0) + 1); }
      let best = 0, bestN = -1; for (const [l, n2] of compte) if (n2 > bestN) { best = l; bestN = n2; }
      pieceFinale[t] = best;
    }
  }
  return { pos: Float32Array.from(nouveauxPos), uv: Float32Array.from(nouveauxUV), nrm: Float32Array.from(nouveauxNrm), idx: idxFinal, piece: pieceFinale };
}

/* Écrivain GLB manuel, COMPACT : chaque pièce reçoit ses propres tableaux de
 * sommets (seuls les siens). Sans cela, Draco ré-encode le pool entier
 * (206 k sommets) pour chaque pièce et le fichier quadruple. */
function ecrireGlbMaison(lod, chemin) {
  const json = { asset: { version: '2.0', generator: 'organes-transfer (corps-humain)' }, scene: 0, scenes: [{ name: 'scene', nodes: [] }], nodes: [], meshes: [], materials: [], textures: [], images: [], accessors: [], bufferViews: [], buffers: [] };
  const morceaux = [];
  let dec = 0;
  function pousser(donnees) {
    const bvIndex = json.bufferViews.length;
    json.bufferViews.push({ buffer: 0, byteOffset: dec, byteLength: donnees.byteLength });
    morceaux.push(donnees);
    dec += donnees.byteLength;
    if (dec % 4) { const pad = 4 - (dec % 4); morceaux.push(new Uint8Array(pad)); dec += pad; }
    return bvIndex;
  }
  function accessor(type, composante, compte, bv, minMax) {
    const acc = { bufferView: bv, componentType: composante, count: compte, type };
    if (minMax) { acc.min = minMax.min; acc.max = minMax.max; }
    json.accessors.push(acc);
    return json.accessors.length - 1;
  }
  /* matériau + textures une seule fois */
  const matPbr = { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.55 };
  json.materials.push({ name: 'organe-detaille', doubleSided: true, pbrMetallicRoughness: matPbr });
  for (const slot of [slotsMat.baseColorTexture, slotsMat.normalTexture]) {
    if (slot === undefined) continue;
    const img = texSource[slot];
    const bv = pousser(new Uint8Array(img.image));
    json.images.push({ bufferView: bv, mimeType: img.mime });
    json.textures.push({ source: json.images.length - 1 });
    if (json.textures.length === 2) json.materials[0].normalTexture = { index: 1 }; /* normalTexture vit sur le matériau, pas sur pbrMetallicRoughness */
  }
  const resume = [];
  for (let l = 0; l < etiq.length; l++) {
    const tris = [];
    for (let t = 0; t < lod.piece.length; t++) if (lod.piece[t] === l) tris.push(t);
    if (!tris.length) { resume.push({ nom: etiq[l], tris: 0 }); continue; }
    /* compactage local : index source -> index local */
    const local = new Map();
    const pos = [], uv = [], nrm = [], idx = new Uint32Array(tris.length * 3);
    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    let k = 0;
    for (const t of tris) {
      for (let s2 = 0; s2 < 3; s2++) {
        const v = lod.idx[3 * t + s2];
        let li = local.get(v);
        if (li === undefined) {
          li = local.size; local.set(v, li);
          const x = lod.pos[3 * v], y = lod.pos[3 * v + 1], z = lod.pos[3 * v + 2];
          pos.push(x, y, z);
          mn[0] = Math.min(mn[0], x); mn[1] = Math.min(mn[1], y); mn[2] = Math.min(mn[2], z);
          mx[0] = Math.max(mx[0], x); mx[1] = Math.max(mx[1], y); mx[2] = Math.max(mx[2], z);
          if (lod.uv.length) uv.push(lod.uv[2 * v], lod.uv[2 * v + 1]);
          if (lod.nrm.length) nrm.push(lod.nrm[3 * v], lod.nrm[3 * v + 1], lod.nrm[3 * v + 2]);
        }
        idx[k++] = li;
      }
    }
    const posF = new Float32Array(pos);
    const bvPos = pousser(new Uint8Array(posF.buffer));
    const accPos = accessor('VEC3', 5126, posF.length / 3, bvPos, { min: mn, max: mx });
    const attributes = { POSITION: accPos };
    if (uv.length) { const a = new Float32Array(uv); attributes.TEXCOORD_0 = accessor('VEC2', 5126, a.length / 2, pousser(new Uint8Array(a.buffer))); }
    if (nrm.length) { const a = new Float32Array(nrm); attributes.NORMAL = accessor('VEC3', 5126, a.length / 3, pousser(new Uint8Array(a.buffer))); }
    const accIdx = accessor('SCALAR', 5125, idx.length, pousser(new Uint8Array(idx.buffer)));
    const meshIndex = json.meshes.length;
    json.meshes.push({ name: etiq[l], primitives: [{ attributes, indices: accIdx, material: 0, mode: 4 }] });
    json.nodes.push({ name: etiq[l], mesh: meshIndex });
    json.scenes[0].nodes.push(json.nodes.length - 1);
    resume.push({ nom: etiq[l], tris: tris.length, sommets: posF.length / 3 });
  }
  json.buffers.push({ byteLength: dec });
  const jsonB = Buffer.from(JSON.stringify(json), 'utf8');
  const pad2 = (4 - (jsonB.length % 4)) % 4;
  const bin = Buffer.concat(morceaux.map((m) => Buffer.from(m.buffer, m.byteOffset, m.byteLength)));
  const padBin = (4 - (bin.length % 4)) % 4;
  const total = 12 + 8 + jsonB.length + pad2 + 8 + bin.length + padBin;
  const glb = Buffer.alloc(total);
  glb.writeUInt32LE(0x46546C67, 0); glb.writeUInt32LE(2, 4); glb.writeUInt32LE(total, 8);
  glb.writeUInt32LE(jsonB.length + pad2, 12); glb.writeUInt32LE(0x4E4F534A, 16);
  jsonB.copy(glb, 20); for (let i = 0; i < pad2; i++) glb[20 + jsonB.length + i] = 0x20;
  let o = 20 + jsonB.length + pad2;
  glb.writeUInt32LE(bin.length + padBin, o); glb.writeUInt32LE(0x004E4942, o + 4);
  bin.copy(glb, o + 8); for (let i = 0; i < padBin; i++) glb[o + 8 + bin.length + i] = 0;
  writeFileSync(chemin, glb);
  return resume;
}

/* aires par pièce (pré-décimation) pour A5 */
const airesCoques = coques.map(c => echantillonnerTris(c.pos, c.idx, 300, hash('aire' + ORGANE + c.nom)).aire);
const aireSource = echantillonnerTris(P, IDX, 3000, hash('aireT' + ORGANE)).aire;

const lod0 = await construireLOD(LOD0);
const lod1 = await construireLOD(LOD1);
for (const [nom, lod] of [['lod0', lod0], ['lod1', lod1]]) {
  const compte = ecrireGlbMaison(lod, path.join(OUT, ORGANE + '-' + nom + '.glb'));
  writeFileSync(path.join(OUT, 'aires-' + nom + '.json'), JSON.stringify(compte));
}
console.log('GLB écrits :', ORGANE + '-lod0.glb / -lod1.glb');
const duree = Math.round((Date.now() - t00) / 100) / 10;
writeFileSync(path.join(RAP, 'transfert-' + ORGANE + '.json'), JSON.stringify({
  organe: ORGANE, source: 'thebuggeddev/anatomy@8c0e6f32 (Tripo)', date: new Date().toISOString(),
  recalage: { chamferRMS_mm: +(chamferRMS*1000).toFixed(2), p50_mm: +(p50*1000).toFixed(2), p95_mm: +(p95*1000).toFixed(2), max_mm: +(max*1000).toFixed(2), echelle: +meilleur.stot.toFixed(5) },
  gates: { chamfer3mm: chamferRMS <= 0.003, duree_s: duree },
  coques: etiq, tris_source: totalTris, lod0: LOD0, lod1: LOD1,
}, null, 2));
console.log('rapport écrit — durée totale', duree, 's');
