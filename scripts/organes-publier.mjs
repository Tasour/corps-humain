/* Publication des organes détaillés pour le web : Draco + textures 1024 WebP.
 * Usage : node scripts/organes-publier.mjs [organe ...]
 * Lit organes-detailles/transferts/<o>/<o>-lod0.glb (privé) et écrit
 * docs/models/organes-detailles/<o>.glb + manifest.json (publiés).
 * Poids mesurés sur le fichier écrit, jamais estimés. */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRDracoMeshCompression as DracoMeshCompression } from '@gltf-transform/extensions';
import { dedup, mergeDocuments, prune, unpartition, weld, textureCompress } from '@gltf-transform/functions';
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
/* Bornes de mot sur les termes courts : « oral » sans \b attrapait
 * « temporal » et excluait tous les gyri temporaux du masque cerveau. */
const SENSORIEL = /\beye\b|eyeball|cornea|sclera|\biris\b|\blens\b|retina|\bchamber\b|vitreous|conjunctiva|lacrimal|cochlea|tympanic|auditory|stapes|malleus|incus|\bnasal\b|\bnose\b|\boral\b|tongue|tooth|palate|uvula of palate|mouth|salivary|parotid|submandibular|optic nerve|chiasm/i;
const MODEL_STRUCTURES = JSON.parse(readFileSync(MODELE, 'utf8')).structures;
const CENTRES = new Map();
for (const s of MODEL_STRUCTURES) {
  const b = s.bounds;
  CENTRES.set(canon(s.en), [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2]);
}
/* Motifs cérébraux : un seuil de hauteur seul laissait 69 structures en
 * double (gyri temporaux sous 1,47 m). On teste le nom, pas le sous-système. */
const BRAINISH = /gyrus|sulcus|lobule|cerebell|brain|temporal|occipital|frontal|parietal|insula|hippocamp|amygdal|thalam|hypothalam|putamen|caudate|lentiform|claustrum|fornix|corpus callosum|pons|medulla oblongata|midbrain|tegmentum|vermis|peduncle|cortex|white matter|choroid plexus|pineal|hypophysis|pituitary|aqueduct|commissure|septum pellucidum|internal capsule|optic radiation|basal ganglia|interventricular foramen|cingulate|calcarine|precuneus|cuneus|uncus|operculum/i;
/* Voies aériennes supérieures : sans elles, le tube beige reste à côté de la
 * trachée détaillée (le modèle n'a pas de structure « Larynx »). */
const AIRWAY = /larynx|epiglott|pharynx|vocal cord|arytenoid|cricoid|thyroid cartilage/i;
function famillesAnatomiques() {
  const fam = { cerveau: [], poumons: [], coeur: [], foie: [], reins: [], intestin: [], pancréas: [] };
  for (const s of MODEL_STRUCTURES) {
    const n = s.en || '';
    const y = (s.bounds.min[1] + s.bounds.max[1]) / 2;
    if (y > 1.38 && BRAINISH.test(n) && !SENSORIEL.test(n) && !/muscle|fascia|bone|node|artery|vein|sinus|dura mater|skin|hair|gland/i.test(n)) fam.cerveau.push(n);
    if (/lung|bronch|trachea|alveol|pleura/i.test(n) || AIRWAY.test(n)) fam.poumons.push(n);
    if (s.subsystem === '5: Cardiovascular system' || s.subsystem === 'cardiac' || /^heart$/i.test(n) || /pericard/i.test(n)) fam.coeur.push(n);
    if (/liver|hepatic/i.test(n)) fam.foie.push(n);
    if (/kidney|renal|ureter|suprarenal|adrenal|nephron/i.test(n)) fam.reins.push(n);
    if (/intestin|colon|jejun|ileum|duodenum|cecum|caecum|rectum|appendix|anal canal/i.test(n)) fam.intestin.push(n);
    if (/pancrea/i.test(n)) fam['pancréas'].push(n);
  }
  /* Les noms de maillage portent le côté en suffixe (« Temporal pole.l.001 »)
   * alors que le manifeste le porte dans un champ : sans ces variantes, tous
   * les gyri latéralisés restaient visibles. */
  for (const k of Object.keys(fam)) {
    const base = new Set(fam[k].map(canon));
    for (const s of MODEL_STRUCTURES) {
      if (!s.side) continue;
      const c = canon(s.en);
      if (!base.has(c)) continue;
      if (s.side === 'left') { base.add(c + 'l'); base.add(c + 'left'); }
      if (s.side === 'right') { base.add(c + 'r'); base.add(c + 'right'); }
    }
    fam[k] = [...base];
  }
  return fam;
}
const FAMILLES = famillesAnatomiques();

/* Structures osseuses du crâne classées dans la couche organes : sans cela,
 * la base du crâne et les ailes du sphénoïde restent visibles autour du
 * cerveau. On les cache en vue organes ; elles réapparaissent avec le
 * squelette. */
const HORS_ORGANES = (() => {
  const set = new Set();
  for (const s of MODEL_STRUCTURES) {
    if (s.subsystem !== '1: Skeletal system') continue;
    const y = (s.bounds.min[1] + s.bounds.max[1]) / 2;
    if (y < 1.25) continue;
    set.add(canon(s.en));
    if (s.side === 'left') { set.add(canon(s.en) + 'l'); set.add(canon(s.en) + 'left'); }
    if (s.side === 'right') { set.add(canon(s.en) + 'r'); set.add(canon(s.en) + 'right'); }
  }
  return [...set];
})();

/* Une seule représentation par structure : le maillage détaillé n'est gardé
 * que s'il couvre au moins la moitié de la coque d'origine. En dessous, la
 * coque d'origine reste affichée et la pièce détaillée est masquée — jamais
 * deux géométries au même endroit. */
const SEUIL_COUVERTURE = 50;
function representations(organe, meshes) {
  const fichier = path.join(ROOT, 'docs/analyses/organes-rapport-' + organe + '.json');
  const rapport = existsSync(fichier) ? JSON.parse(readFileSync(fichier, 'utf8')) : null;
  const parNom = new Map((rapport?.pieces || []).map((x) => [x.nom, x]));
  const map = new Map();
  for (const { nom, diag } of meshes) {
    const x = parNom.get(nom);
    const couverture = x?.couverture ?? 0;
    const cq = coqueDe(nom);
    const diagCoque = cq ? Math.hypot(...cq.taille) : 0;
    /* Une pièce n'est remplacée par sa coque d'origine que si cette coque est
     * une structure nettement plus grande (uretère, bronche, feuillet) : une
     * pièce de même taille (lobe, segment, ventricule) doit rester détaillée,
     * sinon la surface de l'organe devient une mosaïque beige et trouée. */
    const remplacable = diagCoque > 0 && diag > 0 && diagCoque / diag > 1.5;
    const garde = !!x && couverture >= SEUIL_COUVERTURE && (x.airePiece_cm2 ?? 0) > 0.1;
    map.set(nom, {
      representation: garde ? 'detailed' : (remplacable || couverture < 5 ? 'original' : 'detailed'),
      couverture: x?.couverture ?? null,
    });
  }
  return map;
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

/* Correction rigide des pièces dont le centroïde s'écarte de plus de 10 mm de
 * la coque d'origine : sur le cœur, deux feuillets valvulaires flottaient à
 * 14 et 21 mm (anneaux visibles hors du myocarde). On les recentre, rien
 * d'autre — pas de rotation globale, la pose générale est juste à 3 mm. */
/* Recalage de publication, mesuré sur les centres de coques d'origine.
 * 1) translation globale de l'organe, moyenne pondérée par l'aire des écarts
 *    centre-coque − centre-pièce (corrige foie, poumons, intestin) ;
 * 2) translation résiduelle par pièce au-delà du seuil, seulement si la pièce
 *    a une taille comparable à sa coque — un urètre court face à une coque
 *    longue n'a pas de centre comparable ;
 * 3) cœur : repli des feuillets vers le centre de l'organe pour qu'ils ne
 *    ressortent pas en lanières à travers l'épicarde. */
/* Seules les pièces listées explicitement sont translatées une à une : sur le
 * foie, un segment décalé de 56 mm ne se « recentre » pas sans se détacher de
 * ses voisins. Les autres organes ne reçoivent qu'une translation rigide. */
const REGLES = {
  coeur: { global: false, seuil_mm: 0, pieces: [{ motif: /leaflet/i, seuil_mm: 10, repli_mm: 14 }] },
  foie: { global: true, seuil_mm: 0 },
  poumons: { global: true, seuil_mm: 0 },
  intestin: { global: true, seuil_mm: 0 },
  cerveau: { global: true, seuil_mm: 0 },
  reins: { global: true, seuil_mm: 0 },
  pancréas: { global: true, seuil_mm: 0 },
};
const COQUES = (() => {
  const map = new Map();
  for (const s of MODEL_STRUCTURES) {
    const b = s.bounds;
    const c = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
    const taille = [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
    const aire = taille[0] * taille[1] + taille[1] * taille[2] + taille[0] * taille[2];
    const entree = { c, taille, aire };
    map.set(canon(s.en) + '|' + (s.side || ''), entree);
    if (!map.has(canon(s.en))) map.set(canon(s.en), entree);
  }
  return map;
})();
function coqueDe(nom) {
  const m = /\.(l|r)$/i.exec(nom);
  const base = m ? nom.slice(0, -2) : nom;
  const side = m ? (m[1].toLowerCase() === 'l' ? 'left' : 'right') : '';
  return COQUES.get(canon(base) + '|' + side) || COQUES.get(canon(base)) || COQUES.get(canon(nom)) || null;
}
function boiteDe(pos) {
  const arr = pos.getArray();
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.getCount(); i++) {
    for (let k = 0; k < 3; k++) {
      const v = arr[i * 3 + k];
      if (v < mn[k]) mn[k] = v;
      if (v > mx[k]) mx[k] = v;
    }
  }
  return { arr, c: [0, 1, 2].map((k) => (mn[k] + mx[k]) / 2), taille: [0, 1, 2].map((k) => mx[k] - mn[k]) };
}
function corrigerPieces(doc, organe, reps) {
  const regle = REGLES[organe];
  const meshes = doc.getRoot().listMeshes().filter((m) => m.listPrimitives()[0]?.getAttribute('POSITION'));
  if (!regle || !meshes.length) return [];
  const infos = meshes.map((mesh) => {
    const pos = mesh.listPrimitives()[0].getAttribute('POSITION');
    return { pos, nom: mesh.getName() || '', boite: boiteDe(pos), coque: coqueDe(mesh.getName() || '') };
  }).filter((i) => reps?.get(i.nom)?.representation !== 'original');
  if (!infos.length) return [];
  const comparable = (i) => {
    if (!i.coque) return false;
    const ratio = [0, 1, 2].map((k) => i.boite.taille[k] / Math.max(1e-6, i.coque.taille[k]));
    return ratio.every((r) => r > 0.35 && r < 2.6);
  };
  let translation = [0, 0, 0];
  let echelle = 1;
  if (regle.global !== false) {
    /* Échelle uniforme : l'IA produit des organes trop petits (cerveau 28 mm
     * plus court, poumons 26 mm plus étroits) — à taille égale, ils flottent
     * dans la cage. Médiane des rapports de boîtes, bornée. */
    const ratios = [];
    for (const i of infos) {
      if (!comparable(i)) continue;
      for (let k = 0; k < 3; k++) ratios.push(i.coque.taille[k] / Math.max(1e-6, i.boite.taille[k]));
    }
    if (ratios.length >= 3) {
      ratios.sort((a, b) => a - b);
      echelle = Math.min(1.3, Math.max(0.8, ratios[Math.floor(ratios.length / 2)]));
    }
    if (Math.abs(echelle - 1) > 0.02) {
      const centre = [0, 0, 0];
      for (const i of infos) for (let k = 0; k < 3; k++) centre[k] += i.boite.c[k];
      for (let k = 0; k < 3; k++) centre[k] /= infos.length;
      for (const i of infos) {
        const { arr } = i.boite;
        for (let n = 0; n < i.pos.getCount(); n++) {
          for (let k = 0; k < 3; k++) arr[n * 3 + k] = centre[k] + (arr[n * 3 + k] - centre[k]) * echelle;
        }
        i.pos.setArray(arr);
        i.boite = boiteDe(i.pos);
      }
    }
    let poids = 0;
    const somme = [0, 0, 0];
    for (const i of infos) {
      if (!comparable(i)) continue;
      const d = [0, 1, 2].map((k) => i.coque.c[k] - i.boite.c[k]);
      if (Math.hypot(...d) * 1000 > 80) continue;
      const w = Math.max(1e-6, i.coque.aire);
      for (let k = 0; k < 3; k++) somme[k] += d[k] * w;
      poids += w;
    }
    if (poids > 0) translation = somme.map((v) => v / poids);
  }
  const faites = [];
  if (Math.abs(echelle - 1) > 0.02) faites.push({ portee: 'organe', echelle: +echelle.toFixed(3) });
  const decaler = (i, d) => {
    const { arr } = i.boite;
    for (let n = 0; n < i.pos.getCount(); n++) for (let k = 0; k < 3; k++) arr[n * 3 + k] += d[k];
    i.pos.setArray(arr);
    for (let k = 0; k < 3; k++) i.boite.c[k] += d[k];
  };
  if (Math.hypot(...translation) * 1000 >= 1) {
    for (const i of infos) decaler(i, translation);
    faites.push({ portee: 'organe', applique_mm: translation.map((v) => +(v * 1000).toFixed(1)) });
  }
  const centreOrgane = [0, 0, 0];
  for (const i of infos) for (let k = 0; k < 3; k++) centreOrgane[k] += i.boite.c[k];
  for (let k = 0; k < 3; k++) centreOrgane[k] /= infos.length;
  for (const i of infos) {
    const specifique = (regle.pieces || []).find((r) => r.motif.test(i.nom));
    const seuil = specifique ? specifique.seuil_mm : regle.seuil_mm;
    if (!i.coque || !seuil) continue;
    const d = [0, 1, 2].map((k) => i.coque.c[k] - i.boite.c[k]);
    const mm = Math.hypot(...d) * 1000;
    if (mm < seuil || mm > 60) continue;
    if (!specifique && !comparable(i)) continue;
    if (specifique?.repli_mm) {
      const vers = [0, 1, 2].map((k) => centreOrgane[k] - i.coque.c[k]);
      const norme = Math.hypot(...vers) || 1;
      for (let k = 0; k < 3; k++) d[k] += (vers[k] / norme) * (specifique.repli_mm / 1000);
    }
    decaler(i, d);
    faites.push({ piece: i.nom, deplacement_mm: +mm.toFixed(1), applique_mm: d.map((v) => +(v * 1000).toFixed(1)) });
  }
  /* Côté anatomique : si le centroïde d'une pièce est du mauvais côté du plan
   * sagittal de l'organe, on la miroite autour de ce plan. C'est une erreur
   * d'attribution de la source (surrénale gauche à droite, bronche BVIII),
   * pas un décalage : la translater ne corrigerait rien. */
  for (const i of infos) {
    if (!i.coque) continue;
    const cx = centreOrgane[0];
    const attendu = Math.sign(i.coque.c[0] - cx);
    const actuel = Math.sign(i.boite.c[0] - cx);
    if (!attendu || !actuel || attendu === actuel) continue;
    const dist = Math.abs(i.boite.c[0] - cx) * 1000;
    const distCoque = Math.abs(i.coque.c[0] - cx) * 1000;
    /* Structures médianes (tronc cérébral, duodénum) : le signe ne veut rien
     * dire à moins de 15 mm du plan sagittal, des deux côtés. */
    if (dist < 15 || distCoque < 15) continue;
    const { arr } = i.boite;
    for (let n = 0; n < i.pos.getCount(); n++) arr[n * 3] = 2 * cx - arr[n * 3];
    i.pos.setArray(arr);
    i.boite = boiteDe(i.pos);
    faites.push({ piece: i.nom, miroir: true, distancePlan_mm: +dist.toFixed(1) });
  }
  return faites;
}

/* Pédicule cardiaque : la source s'arrête en manchons coupés (quatre bouches
 * aortiques, caves ouvertes). On publie un petit GLB des gros vaisseaux
 * d'origine, affiché seulement en isolement du cœur. */
async function construirePedicule() {
  const motifs = /^(Ascending aorta|Thoracic aorta|Abdominal aorta|Pulmonary trunk|Bifurcation of pulmonary trunk|Brachiocephalic trunk|Superior vena cava|Inferior vena cava.*|Right brachiocephalic vein|Left brachiocephalic vein)$/i;
  const docs = [];
  for (const f of ['arteries.glb', 'veins.glb']) {
    const chemin = path.join(ROOT, 'dist/docs/models/male', f);
    if (!existsSync(chemin)) continue;
    const d = await io.read(chemin);
    for (const mesh of [...d.getRoot().listMeshes()]) {
      if (!motifs.test((mesh.getName() || '').trim().replace(/.d+$/, ''))) mesh.dispose();
    }
    if (!d.getRoot().listMeshes().length) continue;
    await d.transform(dedup(), prune(), weld());
    docs.push(d);
  }
  if (!docs.length) return null;
  const base = docs[0];
  for (const d of docs.slice(1)) mergeDocuments(base, d);
  /* Plusieurs tampons après fusion : GLB n'en accepte qu'un. */
  await base.transform(prune(), dedup(), unpartition());
  const noms = [];
  for (const mesh of base.getRoot().listMeshes()) {
    const nom = (mesh.getName() || '').replace(/.d+$/, '');
    mesh.setName(nom);
    if (!noms.includes(nom)) noms.push(nom);
  }
  const draco = base.createExtension(DracoMeshCompression).setRequired(true);
  draco.setEncoderOptions({ method: DracoMeshCompression.EncoderMethod.EDGEBREAKER, encodeSpeed: 5, decodeSpeed: 5, quantizePosition: 14, quantizeNormal: 10 });
  const fichier = path.join(DEST, 'pedicule-coeur.glb');
  await io.write(fichier, base);
  const octets = readFileSync(fichier).length;
  console.log('pédicule'.padEnd(10), String(Math.round(octets / 1024)).padStart(5), 'Ko |', noms.length, 'vaisseaux');
  return {
    fichier: 'organes-detailles/pedicule-coeur.glb', octets, ko: +(octets / 1024).toFixed(1),
    pieces: noms, sha256: createHash('sha256').update(readFileSync(fichier)).digest('hex'),
  };
}

/* Manifeste fusionné : publier un seul organe ne doit pas effacer les autres
 * entrées (piège rencontré : manifeste réduit à 1 organe). */
const FICHIER_MANIFESTE = path.join(DEST, 'manifest.json');
const ancienManifeste = existsSync(FICHIER_MANIFESTE)
  ? JSON.parse(readFileSync(FICHIER_MANIFESTE, 'utf8')) : null;
const manifeste = { genere: new Date().toISOString(), source: 'thebuggeddev/anatomy (Tripo AI) — licence à établir', organes: [] };
/* Pédicule non publié : les gros vaisseaux d'origine ne se raccordent pas aux
 * manchons de la source (aorte flottante de 34 cm, caves décalées). On préfère
 * la géométrie honnête de la source à un montage visiblement faux. Le code
 * d'extraction reste en place pour quand un recalage des vaisseaux existera. */
manifeste.pedicule = null;
for (const organe of ORGANES) {
  const entree = path.join(SRC, organe, organe + '-lod0.glb');
  if (!existsSync(entree)) { console.log(organe.padEnd(10), 'absent — ignoré'); continue; }
  const doc = await io.read(entree);
  const infosPieces = doc.getRoot().listMeshes().map((m) => {
    const pos = m.listPrimitives()[0]?.getAttribute('POSITION');
    if (!pos) return null;
    const b = boiteDe(pos);
    return { nom: m.getName() || '', diag: Math.hypot(...b.taille) };
  }).filter((x) => x && x.nom);
  const reps = representations(organe, infosPieces);
  const corrections = corrigerPieces(doc, organe, reps);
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
  const originaux = [];
  let tris = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    const nom = mesh.getName();
    if (reps.get(nom)?.representation === 'original') originaux.push(nom);
    else pieces.push(nom);
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION'); const idx = prim.getIndices();
      tris += (idx ? idx.getCount() : pos.getCount()) / 3;
    }
  }
  const textures = doc.getRoot().listTextures().map((t) => ({ mime: t.getMimeType(), octets: t.getImage()?.byteLength || 0 }));
  manifeste.organes.push({
    organe, fichier: 'organes-detailles/' + organe + '.glb', octets, ko: +(octets / 1024).toFixed(1),
    triangles: Math.round(tris), pieces: pieces.length, noms: pieces, originaux,
    piecesDetail: [...reps].map(([nom, v]) => ({ nom, ...v })),
    textures,
    famille: (FAMILLES[organe] || []).filter((k) => !new Set(originaux.map(canon)).has(k)),
    familleComplete: FAMILLES[organe] || [],
    horsOrganes: HORS_ORGANES,
    corrections,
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
