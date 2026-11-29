/* Preuve navigateur des organes détaillés publiés : chargement à la demande,
 * bascule, sélection, retour. Usage : node tests/organes-web.test.mjs
 * Sert le dépôt sur un port éphémère, pilote Chromium via Playwright. */
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

/* On sert le build (dist) : c'est exactement ce que GitHub Pages publie. */
const ROOT = new URL('../dist/', import.meta.url).pathname;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.glb': 'model/gltf-binary', '.json': 'application/json', '.bin': 'application/octet-stream', '.webp': 'image/webp', '.wasm': 'application/wasm', '.png': 'image/png', '.woff2': 'font/woff2' };
const serveur = createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  const f = path.join(ROOT, url === '/' ? 'index.html' : url);
  if (!existsSync(f) || !path.resolve(f).startsWith(ROOT)) { res.writeHead(404); res.end(); return; }
  try {
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
    res.end(readFileSync(f));
  } catch { res.writeHead(500); res.end(); }
});
await new Promise((r) => serveur.listen(0, '127.0.0.1', r));
const port = serveur.address().port;

const { chromium } = createRequire(path.join(ROOT, '..', 'package.json'))('playwright');
const navigateur = await chromium.launch({ headless: true });
const contexte = await navigateur.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
const page = await contexte.newPage();
const erreurs = [];
page.on('pageerror', (e) => erreurs.push(String(e)));
const echecs = [];
const verifie = (condition, message) => { if (!condition) echecs.push(message); };

try {
  await page.goto('http://127.0.0.1:' + port + '/index.html?model=male', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__corps?.maleModel, null, { timeout: 90000 });
  await page.waitForTimeout(1500);

  /* 1. Budget du premier rendu : les organes détaillés ne doivent pas y être. */
  const avant = await page.evaluate(() => {
    let octets = 0;
    for (const e of performance.getEntriesByType('resource')) if (/organes-detailles/.test(e.name)) octets += e.transferSize || 0;
    return { octets, actif: !!window.__corps.details?.actif };
  });
  verifie(avant.octets === 0, 'un organe détaillé a été chargé avant activation (' + avant.octets + ' o)');
  verifie(!avant.actif, 'les détails sont actifs alors qu’aucune activation n’a eu lieu');

  /* 1 bis. Chemin réel de l'utilisateur : isoler les organes par les cases de
   * couches, sans passer par le preset. Avant correctif, rien ne se chargeait
   * et l'on ne voyait que les coques d'origine, beiges et sans texture. */
  await page.evaluate(() => {
    const set = (layer, on) => {
      const el = document.querySelector('#cp-couches input[data-layer="' + layer + '"]');
      if (el) { el.checked = on; el.dispatchEvent(new Event('change', { bubbles: true })); }
    };
    for (const l of ['skin', 'muscles', 'skeleton', 'vessels', 'nerves', 'cosmetic']) set(l, false);
    set('organs', true);
  });
  await page.waitForFunction(() => window.__corps?.details?.actif === true, null, { timeout: 120000 });
  const textures = await page.evaluate(() => {
    const g = window.__corps.maleModel.getObjectByName('organes-detailles');
    let pieces = 0, carts = 0, decodees = 0;
    g?.traverse((o) => {
      if (!o.isMesh) return;
      pieces++;
      if (o.material?.map?.image) { carts++; if (o.material.map.image.width > 0) decodees++; }
    });
    return { pieces, carts, decodees };
  });
  verifie(textures.pieces >= 60, 'pièces détaillées insuffisantes via curseurs : ' + textures.pieces);
  verifie(textures.carts >= 1, 'aucune carte de couleur appliquée aux pièces détaillées');
  verifie(textures.decodees >= 1, 'carte présente mais image non décodée');

  /* 1 ter. Aucun doublon : les familles anatomiques déclarées par le
   * manifeste (cerveau, cervelet, trachée…) ne doivent plus rester visibles
   * à côté du maillage détaillé. */
  const doublons = await page.evaluate(async () => {
    const manifeste = await (await fetch('./docs/models/organes-detailles/manifest.json')).json();
    const canon = (n) => String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/d+$/, '');
    const famille = new Set();
    for (const o of manifeste.organes) for (const n of o.famille || []) famille.add(canon(n));
    let visibles = 0; const restants = [];
    window.__corps.maleModel.traverse((o) => {
      if (!o.isBatchedMesh || o.userData.batchLayer !== 'organs') return;
      for (const id of Object.keys(o.userData.parts || {})) {
        const part = o.userData.parts[id];
        if (!part?.name || !famille.has(canon(part.name))) continue;
        if (o.getVisibleAt && o.getVisibleAt(Number(id))) { visibles++; if (restants.length < 6) restants.push(part.name); }
      }
    });
    return { visibles, restants, familles: famille.size };
  });
  verifie(doublons.familles > 50, 'familles anatomiques absentes du manifeste');
  verifie(doublons.visibles === 0, 'structures en double encore visibles : ' + doublons.restants.join(', '));

  /* 2. Activation implicite : le preset « Organes » charge les organes
   * détaillés sans passer par les Réglages (c'est le chemin naturel). */
  await page.evaluate(() => document.getElementById('cp-preset-organs')?.click());
  await page.waitForFunction(() => window.__corps?.details?.actif === true, null, { timeout: 120000 });
  const etat = await page.evaluate(() => {
    const g = window.__corps.maleModel.getObjectByName('organes-detailles');
    let meshes = 0, noms = new Set();
    g?.traverse((o) => { if (o.isMesh) { meshes++; noms.add(o.name); } });
    let masquees = 0;
    window.__corps.maleModel.traverse((o) => {
      if (!o.isBatchedMesh) return;
      const parts = o.userData.parts || {};
      for (const id of Object.keys(parts)) if (o.getVisibleAt && !o.getVisibleAt(Number(id))) masquees++;
    });
    let octets = 0;
    for (const e of performance.getEntriesByType('resource')) if (/organes-detailles/.test(e.name)) octets += e.transferSize || 0;
    return { meshes, noms: noms.size, masquees, octets, statut: document.getElementById('detail-status')?.textContent || '' };
  });
  verifie(etat.meshes >= 60, 'pièces détaillées insuffisantes : ' + etat.meshes);
  verifie(etat.masquees >= 60, 'coques non masquées : ' + etat.masquees);
  verifie(etat.octets > 1e6 && etat.octets < 9e6, 'poids réseau hors budget : ' + Math.round(etat.octets / 1024) + ' Ko');

  /* 3. Sélection d'une pièce détaillée hérite du nom de la structure. */
  const selection = await page.evaluate(() => {
    const cible = window.__corps.maleModel.getObjectByName('organes-detailles');
    /* les noms sont assainis par three : « Left ventricle » → « Leftventricle » */
    const canon = (n) => String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/\d+$/, '');
    let choisi = null;
    cible?.traverse((o) => { if (!choisi && o.isMesh && /leftventricle/.test(canon(o.name))) choisi = o; });
    if (!choisi) return null;
    const nom = choisi.userData.selectionLabel || choisi.name;
    const entree = choisi.userData.selectionEntry;
    return { nom, aEntree: !!entree };
  });
  verifie(!!selection && selection.nom.length > 3, 'pièce « Left ventricle » absente ou sans nom');
  verifie(!!selection?.aEntree, 'la pièce détaillée n’a pas hérité de sa fiche de sélection');

  /* 3 bis. Preuve visuelle : capture avec les organes détaillés actifs. */
  mkdirSync('/tmp/opencode', { recursive: true });
  /* Preset « Organes » : peau et muscles masqués, organes au premier plan. */
  await page.click('button[data-panel="reglages"]');
  await page.waitForTimeout(150);
  await page.evaluate(() => document.getElementById('cp-preset-organs')?.click());
  await page.waitForTimeout(900);
  await page.waitForTimeout(600);
  await page.evaluate(() => window.__corps.renderNow?.());
  await page.screenshot({ path: '/tmp/opencode/corps-organes-detailles-actifs.png' });

  /* 3 ter. Mode isolement : depuis la popup, un organe seul, puis retour. */
  const isolement = await page.evaluate(async () => {
    const c = window.__corps;
    const g = c.maleModel.getObjectByName('organes-detailles');
    let coeur = null;
    g?.traverse((o) => { if (!coeur && o.isMesh && o.userData.organeDetaille === 'coeur') coeur = o; });
    if (!coeur) return null;
    c.select(coeur, 400, 300);
    const bouton = document.getElementById('selection-isolate');
    const visibleAvant = !bouton.hidden;
    bouton.click();
    await new Promise((r) => setTimeout(r, 800));
    const organesVisibles = new Set();
    let autres = 0;
    g.traverse((o) => { if (o.isMesh && o.visible) { if (o.userData.organeDetaille === 'coeur') organesVisibles.add('coeur'); else autres++; } });
    let coquesOrganes = 0;
    c.maleModel.traverse((o) => { if (o.isBatchedMesh && o.userData.batchLayer === 'organs' && o.visible) coquesOrganes++; });
    const retourVisible = !document.getElementById('isolation-back').hidden;
    document.getElementById('isolation-back').click();
    await new Promise((r) => setTimeout(r, 500));
    const apres = { organe: c.isolation, retourVisible, boutonApres: document.getElementById('isolation-back').hidden };
    let visiblesApres = 0;
    g.traverse((o) => { if (o.isMesh && o.visible) visiblesApres++; });
    return { visibleAvant, organesVisibles: [...organesVisibles], autres, coquesOrganes, retourVisible, apres, visiblesApres };
  });
  verifie(!!isolement, 'pièce détaillée du cœur introuvable');
  verifie(isolement?.visibleAvant, 'le bouton d’isolement n’est pas proposé dans la popup');
  verifie(isolement?.organesVisibles.length === 1 && isolement.organesVisibles[0] === 'coeur', 'isolement : plusieurs organes restent visibles');
  verifie(isolement?.autres === 0, 'isolement : ' + isolement?.autres + ' pièces d’autres organes visibles');
  verifie(isolement?.coquesOrganes === 0, 'isolement : coques d’origine encore visibles');
  verifie(isolement?.retourVisible, 'isolement : bouton Retour absent');
  verifie(isolement?.apres.organe === null, 'retour : l’isolement reste actif');
  verifie(isolement?.apres.boutonApres === true, 'retour : le bouton Retour reste affiché');
  verifie((isolement?.visiblesApres || 0) >= 60, 'retour : organes non restaurés (' + isolement?.visiblesApres + ')');

  /* 4. Désactivation : coques restaurées, groupe retiré. */
  if (!(await page.isVisible('#detail-toggle'))) {
    await page.click('button[data-panel="reglages"]');
    await page.waitForSelector('#detail-toggle', { state: 'visible', timeout: 10000 });
  }
  await page.click('#detail-toggle');
  await page.waitForFunction(() => window.__corps?.details?.actif === false, null, { timeout: 30000 });
  const apres = await page.evaluate(() => {
    const g = window.__corps.maleModel.getObjectByName('organes-detailles');
    let masquees = 0;
    window.__corps.maleModel.traverse((o) => {
      if (!o.isBatchedMesh) return;
      const parts = o.userData.parts || {};
      for (const id of Object.keys(parts)) if (o.getVisibleAt && !o.getVisibleAt(Number(id))) masquees++;
    });
    return { present: !!g, masquees };
  });
  verifie(!apres.present, 'le groupe détaillé reste après désactivation');
  verifie(apres.masquees === 0, 'des coques restent masquées : ' + apres.masquees);

  /* 5. Mise à jour automatique : un stamp local périmé déclenche la purge
   * des caches et un rechargement unique, sans clic de l'utilisateur. */
  let navigations = 0;
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) navigations++; });
  await page.evaluate(() => localStorage.setItem('corps-build', 'modele-ancien-2026-11-01'));
  const avantReload = navigations;
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__corps?.maleModel, null, { timeout: 90000 });
  await page.waitForTimeout(2500);
  const apresPurge = await page.evaluate(() => ({
    stamp: localStorage.getItem('corps-build') || '',
    caches: typeof caches !== 'undefined' ? null : null,
  }));
  const cachesRestantes = await page.evaluate(async () => (await caches.keys()).length);
  verifie(navigations > avantReload + 1, 'aucun rechargement automatique après un stamp périmé (navigations : ' + navigations + ')');
  verifie(apresPurge.stamp && apresPurge.stamp !== 'modele-ancien-2026-11-01', 'le stamp de build n’a pas été mis à jour');
  verifie(cachesRestantes <= 1, 'caches non purgés : ' + cachesRestantes);

  mkdirSync(path.join('/tmp/opencode'), { recursive: true });
  await page.screenshot({ path: '/tmp/opencode/corps-organes-detailles.png' });
  console.log(JSON.stringify({ avant, textures, doublons, isolement, etat, selection, apres, erreurs: erreurs.slice(0, 3) }, null, 1));
} finally {
  await navigateur.close();
  serveur.close();
}

if (erreurs.length) { console.log('ERREURS PAGE :', erreurs.slice(0, 3).join(' | ')); process.exit(1); }
if (echecs.length) { console.log('ÉCHECS :', echecs.join(' | ')); process.exit(1); }
console.log('PASS organes détaillés (web)');
