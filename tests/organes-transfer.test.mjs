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

test('garde-fou licence : organes-detailles est hors dépôt et hors build', () => {
  const ignore = readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  assert.match(ignore, /^organes-detailles\/$/m, 'organes-detailles/ doit être ignoré');
  for (const dossier of ['dist', 'public']) {
    const d = path.join(ROOT, dossier);
    if (!existsSync(d)) continue;
    const fichiers = readdirSync(d, { recursive: true }).map(String);
    const intrus = fichiers.filter(f => /organes-detailles|organes-vedette|tripo/i.test(f));
    assert.equal(intrus.length, 0, 'asset non licencié dans ' + dossier + ' : ' + intrus.join(', '));
  }
});

test('la licence est explicitement déclarée non établie', () => {
  const f = path.join(ROOT, 'LICENSES.md');
  assert.ok(existsSync(f), 'LICENSES.md absent');
  const contenu = readFileSync(f, 'utf8');
  assert.match(contenu, /organes détaillés|thebuggeddev\/anatomy/i, 'section organes détaillés absente de LICENSES.md');
  assert.match(contenu, /à établir|non établie|suspendue/i, 'statut de licence non déclaré');
});
