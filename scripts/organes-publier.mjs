/* Publication des organes détaillés pour le web : Draco + textures 1024 WebP.
 * Usage : node scripts/organes-publier.mjs [organe ...]
 * Lit organes-detailles/transferts/<o>/<o>-lod0.glb (privé) et écrit
 * docs/models/organes-detailles/<o>.glb + manifest.json (publiés).
 * Poids mesurés sur le fichier écrit, jamais estimés. */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRDracoMeshCompression as DracoMeshCompression } from '@gltf-transform/extensions';
import { dedup, prune, weld, textureCompress } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const ORGANES = process.argv.slice(2).length ? process.argv.slice(2) : ['reins', 'coeur', 'foie', 'poumons', 'cerveau', 'intestin', 'pancréas'];
const SRC = path.join(ROOT, 'organes-detailles/transferts');
const DEST = path.join(ROOT, 'docs/models/organes-detailles');
mkdirSync(DEST, { recursive: true });

/* ---- Familles anatomiques ----------------------------------------------
 * Le masquage par nom exact laissait des doublons : le cerveau, le cervelet
 * et la trachée d'origine restaient visibles à côté du maillage détaillé.
 * On déclare donc, par organe, la famille de structures d'origine à masquer,
 * dérivée du manifeste du modèle (source unique, pas de liste à la main). */
const MODELE = path.join(ROOT, 'public/models/v2/manifest.json');
const canon = (n) => String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/\d+$/, '');
/* Yeux, oreilles, nez, bouche : dans la boîte du crâne mais pas du cerveau. */
const SENSORIEL = /eye|cornea|sclera|iris|lens|retina|chamber|vitreous|conjunctiva|lacrimal|cochlea|tympanic|auditory|stapes|malleus|incus|nasal|nose|oral|tongue|tooth|palate|uvula|mouth|salivary|parotid|submandibular|optic nerve|chiasm/i;
const MODEL_STRUCTURES = JSON.parse(readFileSync(MODELE, 'utf8')).structures;
const CENTRES = new Map();
for (const s of MODEL_STRUCTURES) {
  const b = s.bounds;
  CENTRES.set(canon(s.en), [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2]);
}
function famillesAnatomiques() {
  const fam = { cerveau: [], poumons: [], coeur: [], foie: [], reins: [], intestin: [], pancréas: [] };
  for (const s of MODEL_STRUCTURES) {
    const n = s.en || '';
    const y = (s.bounds.min[1] + s.bounds.max[1]) / 2;
    if (s.subsystem === '7: Nervous system & Sense organs' && y > 1.47 && !SENSORIEL.test(n)) fam.cerveau.push(n);
    if (/lung|bronch|trachea/i.test(n)) fam.poumons.push(n);
    if (s.subsystem === '5: Cardiovascular system' || s.subsystem === 'cardiac' || /^heart$/i.test(n)) fam.coeur.push(n);
    if (/liver|hepatic/i.test(n)) fam.foie.push(n);
    if (/kidney|renal|ureter|suprarenal|adrenal/i.test(n)) fam.reins.push(n);
    if (/intestin|colon|jejun|ileum|duodenum|cecum|caecum|rectum|appendix|anal canal/i.test(n)) fam.intestin.push(n);
    if (/pancrea/i.test(n)) fam['pancréas'].push(n);
  }
  for (const k of Object.keys(fam)) fam[k] = [...new Set(fam[k].map(canon))];
  return fam;
}
const FAMILLES = famillesAnatomiques();

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

/* Correction rigide des pièces dont le centroïde s'écarte de plus de 10 mm de
 * la coque d'origine : sur le cœur, deux feuillets valvulaires flottaient à
 * 14 et 21 mm (anneaux visibles hors du myocarde). On les recentre, rien
 * d'autre — pas de rotation globale, la pose générale est juste à 3 mm. */
/* `repli` rentre la pièce vers le centre de l'organe après recentrage : sans
 * cela le feuillet, réglé sur le centre de la coque d'origine, ressort en
 * lanières à travers l'épicarde (constaté en capture). */
const CORRIGER = { coeur: { motif: /leaflet/i, seuil_mm: 10, repli_mm: 14 } };
function corrigerPieces(doc, organe) {
  const regle = CORRIGER[organe];
  if (!regle) return [];
  const faites = [];
  /* Centre de l'organe : moyenne des centres de toutes les pièces. */
  const global = [0, 0, 0];
  let nPieces = 0;
  const centres = new Map();
  for (const mesh of doc.getRoot().listMeshes()) {
    const pos = mesh.listPrimitives()[0]?.getAttribute('POSITION');
    if (!pos) continue;
    const arr = pos.getArray();
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.getCount(); i++) {
      for (let k = 0; k < 3; k++) {
        const v = arr[i * 3 + k];
        if (v < mn[k]) mn[k] = v;
        if (v > mx[k]) mx[k] = v;
      }
    }
    const c = [0, 1, 2].map((k) => (mn[k] + mx[k]) / 2);
    centres.set(mesh, c);
    for (let k = 0; k < 3; k++) global[k] += c[k];
    nPieces++;
  }
  const centreOrgane = global.map((v) => v / Math.max(1, nPieces));
  for (const mesh of doc.getRoot().listMeshes()) {
    const nom = mesh.getName() || '';
    if (!regle.motif.test(nom)) continue;
    const cible = CENTRES.get(canon(nom));
    const pos = mesh.listPrimitives()[0]?.getAttribute('POSITION');
    if (!cible || !pos) continue;
    const arr = pos.getArray();
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.getCount(); i++) {
      for (let k = 0; k < 3; k++) {
        const v = arr[i * 3 + k];
        if (v < mn[k]) mn[k] = v;
        if (v > mx[k]) mx[k] = v;
      }
    }
    const d = [0, 1, 2].map((k) => cible[k] - (mn[k] + mx[k]) / 2);
    const mm = Math.hypot(...d) * 1000;
    if (mm < regle.seuil_mm) continue;
    /* Repli vers le centre de l'organe, appliqué au déplacement. */
    const vers = [0, 1, 2].map((k) => centreOrgane[k] - cible[k]);
    const norme = Math.hypot(...vers) || 1;
    const repli = (regle.repli_mm || 0) / 1000;
    for (let k = 0; k < 3; k++) d[k] += (vers[k] / norme) * repli;
    for (let i = 0; i < pos.getCount(); i++) {
      for (let k = 0; k < 3; k++) arr[i * 3 + k] += d[k];
    }
    pos.setArray(arr);
    faites.push({ piece: nom, deplacement_mm: +mm.toFixed(1), applique_mm: d.map((v) => +(v * 1000).toFixed(1)) });
  }
  return faites;
}

/* Manifeste fusionné : publier un seul organe ne doit pas effacer les autres
 * entrées (piège rencontré : manifeste réduit à 1 organe). */
const FICHIER_MANIFESTE = path.join(DEST, 'manifest.json');
const ancienManifeste = existsSync(FICHIER_MANIFESTE)
  ? JSON.parse(readFileSync(FICHIER_MANIFESTE, 'utf8')) : null;
const manifeste = { genere: new Date().toISOString(), source: 'thebuggeddev/anatomy (Tripo AI) — licence à établir', organes: [] };
for (const organe of ORGANES) {
  const entree = path.join(SRC, organe, organe + '-lod0.glb');
  if (!existsSync(entree)) { console.log(organe.padEnd(10), 'absent — ignoré'); continue; }
  const doc = await io.read(entree);
  const corrections = corrigerPieces(doc, organe);
  await doc.transform(
    dedup(), prune(), weld(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 82 }),
  );
  /* Draco actif : l'extension doit être créée ET marquée requise, sinon
   * l'écrivain garde des positions float32 et le fichier quadruple. */
  const draco = doc.createExtension(DracoMeshCompression).setRequired(true);
  draco.setEncoderOptions({ method: DracoMeshCompression.EncoderMethod.EDGEBREAKER, encodeSpeed: 5, decodeSpeed: 5, quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 });
  const fichier = path.join(DEST, organe + '.glb');
  await io.write(fichier, doc);
  const octets = readFileSync(fichier).length;
  const pieces = [];
  let tris = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    pieces.push(mesh.getName());
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION'); const idx = prim.getIndices();
      tris += (idx ? idx.getCount() : pos.getCount()) / 3;
    }
  }
  const textures = doc.getRoot().listTextures().map((t) => ({ mime: t.getMimeType(), octets: t.getImage()?.byteLength || 0 }));
  manifeste.organes.push({
    organe, fichier: 'organes-detailles/' + organe + '.glb', octets, ko: +(octets / 1024).toFixed(1),
    triangles: Math.round(tris), pieces: pieces.length, noms: pieces, textures,
    famille: FAMILLES[organe] || [], corrections,
    sha256: createHash('sha256').update(readFileSync(fichier)).digest('hex'),
  });
  console.log(organe.padEnd(10), String(Math.round(octets / 1024)).padStart(5), 'Ko |', String(Math.round(tris)).padStart(7), 'tris |', String(pieces.length).padStart(2), 'pièces |', textures.map((t) => Math.round(t.octets / 1024) + ' Ko').join(' + '));
}
if (ancienManifeste?.organes) {
  const traites = new Set(manifeste.organes.map((o) => o.organe));
  for (const o of ancienManifeste.organes) if (!traites.has(o.organe)) manifeste.organes.push(o);
  const ordre = ['reins', 'coeur', 'foie', 'poumons', 'cerveau', 'intestin', 'pancréas'];
  manifeste.organes.sort((a, b) => ordre.indexOf(a.organe) - ordre.indexOf(b.organe));
}
manifeste.totalKo = +manifeste.organes.reduce((a, o) => a + o.ko, 0).toFixed(1);
writeFileSync(FICHIER_MANIFESTE, JSON.stringify(manifeste, null, 2));
console.log('total publié :', manifeste.totalKo, 'Ko');
