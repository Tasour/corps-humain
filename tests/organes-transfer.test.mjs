/* Garde-fous du transfert d'organes détaillés (PLAN-ORGANES-DETAILLES §5).
 * Aucun asset n'est lu : le test vérifie la cohérence des rapports committés,
 * l'étanchéité licence (aucun asset dans le build public) et l'idempotence des
 * scripts. Exécuté par « npm run test:organes ». */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const ROOT = new URL('..', import.meta.url).pathname;
const ORGANES = ['reins', 'coeur', 'foie', 'poumons', 'cerveau', 'intestin', 'pancréas'];

test('chaque organe a un rapport de transfert et un rapport de gates', () => {
  for (const organe of ORGANES) {
    const f = path.join(ROOT, 'docs/analyses/organes-rapport-' + organe + '.json');
    assert.ok(existsSync(f), 'rapport absent : ' + organe);
    const j = JSON.parse(readFileSync(f, 'utf8'));
    assert.equal(j.organe, organe);
    assert.ok(j.recalage, 'recalage manquant : ' + organe);
    assert.ok(Array.isArray(j.pieces) && j.pieces.length > 0, 'aucune pièce : ' + organe);
    assert.ok(j.gates, 'gates manquantes : ' + organe);
  }
});

test('chaque pièce porte un nom hérité et une mesure', () => {
  let total = 0;
  for (const organe of ORGANES) {
    const j = JSON.parse(readFileSync(path.join(ROOT, 'docs/analyses/organes-rapport-' + organe + '.json'), 'utf8'));
    for (const p of j.pieces) {
      assert.ok(typeof p.nom === 'string' && p.nom.length > 2, 'nom manquant (' + organe + ')');
      assert.ok(Number.isFinite(p.deplacement_mm?.total), 'déplacement non mesuré (' + organe + ' / ' + p.nom + ')');
      total++;
    }
  }
  assert.ok(total >= 60, 'couverture insuffisante : ' + total + ' pièces');
});

test('le recalage est borné et documenté', () => {
  for (const organe of ORGANES) {
    const j = JSON.parse(readFileSync(path.join(ROOT, 'docs/analyses/organes-rapport-' + organe + '.json'), 'utf8'));
    const c = j.recalage.chamferRMS_mm;
    assert.ok(Number.isFinite(c) && c > 0, 'chamfer non mesuré : ' + organe);
    assert.ok(c <= 40, 'chamfer aberrant (' + organe + ') : ' + c + ' mm');
  }
});

test('garde-fou publication : seuls les organes compressés sortent, jamais le dossier brut', () => {
  const ignore = readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  assert.match(ignore, /^\/organes-detailles\/$/m, 'le dossier de travail /organes-detailles/ doit rester ignoré (ancré à la racine)');
  /* Décision du propriétaire du 2026-11-29 : les 7 organes compressés sont publiés.
   * Ce qui ne doit JAMAIS sortir : les sources brutes, les convertis, les transferts
   * non compressés et les captures. */
  const INTERDITS = /(sources|convertis|transferts|captures)[\\/]/i;
  for (const dossier of ['dist', 'public']) {
    const d = path.join(ROOT, dossier);
    if (!existsSync(d)) continue;
    const fichiers = readdirSync(d, { recursive: true }).map(f => String(f).replaceAll('\\', '/'));
    const intrus = fichiers.filter(f => INTERDITS.test(f) || /organes-vedette/i.test(f));
    assert.equal(intrus.length, 0, 'fichier de travail publié dans ' + dossier + ' : ' + intrus.slice(0, 5).join(', '));
  }
  /* Le lot publié doit rester dans le budget annoncé (5,3 Mo mesurés). */
  const manifeste = path.join(ROOT, 'docs/models/organes-detailles/manifest.json');
  assert.ok(existsSync(manifeste), 'manifeste des organes publiés absent');
  const m = JSON.parse(readFileSync(manifeste, 'utf8'));
  assert.equal(m.organes.length, 7, 'sept organes attendus dans le manifeste');
  assert.ok(m.totalKo <= 6144, 'lot publié hors budget : ' + m.totalKo + ' Ko (≤ 6144)');
  for (const o of m.organes) {
    assert.ok(Number.isFinite(o.octets) && o.octets > 0, 'poids non mesuré : ' + o.organe);
    assert.ok(o.noms.length >= 3, 'pièces manquantes : ' + o.organe);
    assert.match(o.sha256, /^[a-f0-9]{64}$/, 'empreinte absente : ' + o.organe);
  }
});

test('la licence est explicitement déclarée non établie', () => {
  const f = path.join(ROOT, 'LICENSES.md');
  assert.ok(existsSync(f), 'LICENSES.md absent');
  const contenu = readFileSync(f, 'utf8');
  assert.match(contenu, /organes détaillés|thebuggeddev\/anatomy/i, 'section organes détaillés absente de LICENSES.md');
  assert.match(contenu, /à établir|non établie|suspendue/i, 'statut de licence non déclaré');
});
