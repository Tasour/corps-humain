/* Jeu de vérité des organes détaillés : une ligne par pièce, avec la
 * représentation retenue et l'écart mesuré à la coque d'origine.
 * Usage : node scripts/organes-alignement.mjs
 * Écrit docs/analyses/organes-alignement.json — chiffres recalculés, jamais
 * recopiés à la main. */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const canon = (n) => String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/\d+$/, '');
const structures = JSON.parse(readFileSync(path.join(ROOT, 'public/models/v2/manifest.json'), 'utf8')).structures;
const manifeste = JSON.parse(readFileSync(path.join(ROOT, 'docs/models/organes-detailles/manifest.json'), 'utf8'));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

const coques = new Map();
for (const s of structures) {
  const b = s.bounds;
  const c = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
  const taille = [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
  coques.set(canon(s.en), { c, taille });
  if (s.side === 'left') coques.set(canon(s.en) + 'l', { c, taille });
  if (s.side === 'right') coques.set(canon(s.en) + 'r', { c, taille });
}

const rapport = { date: new Date().toISOString(), seuilCouverture: 50, organes: [], pieces: [] };
for (const entree of manifeste.organes) {
  const doc = await io.read(path.join(ROOT, 'docs/models/organes-detailles', entree.organe + '.glb'));
  const reps = new Map((entree.piecesDetail || []).map((p) => [p.nom, p.representation]));
  const t = [0, 0, 0];
  let det = 0, orig = 0;
  const boites = [];
  const centresPieces = [];
  for (const mesh of doc.getRoot().listMeshes()) {
    const pos = mesh.listPrimitives()[0]?.getAttribute('POSITION');
    if (!pos) continue;
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, t);
      for (let k = 0; k < 3; k++) { if (t[k] < mn[k]) mn[k] = t[k]; if (t[k] > mx[k]) mx[k] = t[k]; }
    }
    centresPieces.push({ nom: mesh.getName(), c: [0, 1, 2].map((k) => (mn[k] + mx[k]) / 2) });
  }
  const centreOrganeX = centresPieces.reduce((a, x) => a + x.c[0], 0) / Math.max(1, centresPieces.length);
  for (const mesh of doc.getRoot().listMeshes()) {
    const pos = mesh.listPrimitives()[0]?.getAttribute('POSITION');
    if (!pos) continue;
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, t);
      for (let k = 0; k < 3; k++) { if (t[k] < mn[k]) mn[k] = t[k]; if (t[k] > mx[k]) mx[k] = t[k]; }
    }
    const nom = mesh.getName();
    const r = reps.get(nom) || 'detailed';
    if (r === 'original') orig++; else det++;
    const cq = coques.get(canon(nom));
    const c = [0, 1, 2].map((k) => (mn[k] + mx[k]) / 2);
    const taille = [0, 1, 2].map((k) => mx[k] - mn[k]);
    rapport.pieces.push({
      organe: entree.organe, nom, representation: r,
      bbox: { min: mn.map((v) => +v.toFixed(4)), max: mx.map((v) => +v.toFixed(4)) },
      ecartCentre_mm: cq ? +Math.hypot(...c.map((v, k) => v - cq.c[k])).toFixed(1) : null,
      ecartTaille_mm: cq ? taille.map((v, k) => +((v - cq.taille[k]) * 1000).toFixed(1)) : null,
      coteOK: cq && Math.abs(c[0] - centreOrganeX) > 0.015 && Math.abs(cq.c[0] - centreOrganeX) > 0.015
        ? Math.sign(c[0] - centreOrganeX) === Math.sign(cq.c[0] - centreOrganeX) : null,
    });
    boites.push({ min: mn, max: mx });
  }
  rapport.organes.push({
    organe: entree.organe, pieces: boites.length, detailed: det, original: orig,
    originaux: entree.originaux || [], famille: (entree.famille || []).length,
  });
}
rapport.methode = {
  ecartCentre: 'après recalage (translation/échelle) — ne mesure pas la forme',
  forme: 'Hausdorff et couverture par pièce dans docs/analyses/organes-rapport-<organe>.json',
  representation: 'detailed si couverture >= 50 % ou si la coque n\'est pas une structure plus grande ; sinon coque d\'origine conservée',
};
rapport.gates = {
  piecesTotal: rapport.pieces.length,
  detailed: rapport.pieces.filter((p) => p.representation === 'detailed').length,
  original: rapport.pieces.filter((p) => p.representation === 'original').length,
  ecartCentreMax_mm: Math.max(...rapport.pieces.map((p) => p.ecartCentre_mm ?? 0)),
  piecesAuDelaDe5mm: rapport.pieces.filter((p) => (p.ecartCentre_mm ?? 0) > 5).length,
  coteKO: rapport.pieces.filter((p) => p.coteOK === false).map((p) => p.organe + ':' + p.nom),
};
writeFileSync(path.join(ROOT, 'docs/analyses/organes-alignement.json'), JSON.stringify(rapport, null, 2));
console.log(JSON.stringify(rapport.gates, null, 1));
