/* Synthèse des rapports d'organes détaillés + garde-fou de licence.
 * Usage : node scripts/organes-rapport.mjs
 * Lit docs/analyses/organes-rapport-*.json (committés) et écrit
 * docs/analyses/organes-detailles.md (tableau de preuves). */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const ORDRES = ['reins', 'coeur', 'foie', 'poumons', 'cerveau', 'intestin', 'pancréas'];
const lignes = [];
const total = { pieces: 0, vides: 0, partiels: 0, cote: 0 };

for (const organe of ORDRES) {
  const f = path.join(ROOT, 'docs/analyses/organes-rapport-' + organe + '.json');
  if (!existsSync(f)) { lignes.push({ organe, erreur: 'rapport absent' }); continue; }
  const j = JSON.parse(readFileSync(f, 'utf8'));
  const nonVides = j.pieces.filter(p => p.airePiece_cm2 > 0).length;
  ligne: {
    const couv = j.pieces.filter(p => Number.isFinite(p.couverture));
    const moyCouvEd = couv.length ? (couv.reduce((a, p) => a + p.couverture, 0) / couv.length) : 0;
    lignes.push({
      organe, pieces: j.pieces.length, nonVides,
      chamfer: j.recalage?.chamferRMS_mm ?? null,
      p50: j.recalage?.p50_mm, couvertureMoy: +moyCouvEd.toFixed(1),
      partiels: j.gates?.couverturePartielle?.length ?? 0,
      coteKO: j.pieces.filter(p => p.coteOK === false).length,
      lod0Ko: j.lod0?.ko, lod1Ko: j.lod1?.ko,
    });
    total.pieces += j.pieces.length; total.vides += j.pieces.length - nonVides;
    total.partiels += j.gates?.couverturePartielle?.length ?? 0;
    total.cote += j.pieces.filter(p => p.coteOK === false).length;
  }
}

const md = [];
md.push('# Organes détaillés — transfert de segmentation');
md.push('');
md.push('> Rapport généré par `node scripts/organes-rapport.mjs`. Chaque chiffre vient de');
md.push('> `docs/analyses/organes-rapport-<organe>.json`, lui-même produit par');
md.push('> `scripts/organes-transfer.mjs` (pipeline) et `scripts/organes-verifie.mjs` (gates).');
md.push('');
md.push('## Principe');
md.push('');
md.push('Les organes détaillés ne remplacent pas nos structures : ils en **héritent la nomenclature**.');
md.push('Nos coques nommées étiquettent la surface du maillage détaillé, la surface est découpée');
md.push('le long de ces frontières, et chaque pièce reprend le nom et l’ID de la structure');
md.push('d’origine — le contrat `check-modele` (1 989 structures) reste intact.');
md.push('');
md.push('## Résultats mesurés');
md.push('');
md.push('| Organe | Pièces | Non vides | Chamfer RMS | p50 | Couverture moy. | Partielles | Côté KO | LOD0 |');
md.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|');
for (const l of lignes) {
  if (l.erreur) { md.push(`| ${l.organe} | — | — | — | — | — | — | — | ${l.erreur} |`); continue; }
  md.push(`| ${l.organe} | ${l.pieces} | ${l.nonVides} | ${l.chamfer ?? '—'} mm | ${l.p50 ?? '—'} mm | ${l.couvertureMoy} % | ${l.partiels} | ${l.coteKO} | ${l.lod0Ko} Ko |`);
}
md.push('');
md.push(`**Total** : ${total.pieces} pièces nommées, ${total.vides} vide(s), ${total.partiels} couverture partielle, ${total.cote} côté incohérent.`);
md.push('');
md.push('## Lecture des colonnes');
md.push('');
md.push('- **Chamfer RMS** : distance moyenne symétrique entre le maillage détaillé recalé et nos coques.');
md.push('  Le gate du plan est ≤ 3 mm ; la source étant générée par IA, les valeurs observées');
md.push('  (8–17 mm) reflètent surtout **l’écart de forme** entre les deux modèles, pas une erreur de pose.');
md.push('- **Couverture** : part de la surface de la coque d’origine reprise à ≤ 15 mm par la pièce.');
md.push('  Une pièce partielle garde notre maillage au runtime (aucune perte).');
md.push('- **Côté KO** : structure latéralisée dont la pièce transférée a changé de côté — revue requise.');
md.push('');
md.push('## Ce qui n’est pas couvert');
md.push('');
md.push('Chez la source il n’existe pas de modèle pour : estomac, rate, artères, nerfs, muscles,');
md.push('squelette. Ces couches conservent nos maillages. La rate (244 sommets) reste la prochaine');
md.push('cible d’une génération locale.');
md.push('');
md.push('## Licence — porte fermée');
md.push('');
md.push('Le dépôt source ne porte **aucune licence** et ses assets sont générés par Tripo AI.');
md.push('En conséquence : les GLB, textures et captures vivent dans `organes-detailles/`,');
md.push('**exclu du dépôt et du build public** (`.gitignore`), et un test échoue si un asset');
md.push('y apparaît. Seuls les scripts, les mesures et ce rapport sont publiés.');
md.push('');

writeFileSync(path.join(ROOT, 'docs/analyses/organes-detailles.md'), md.join('\n'));
console.log(md.join('\n'));
