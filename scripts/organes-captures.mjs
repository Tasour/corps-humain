/* Captures des organes détaillés (preuve visuelle, dossier privé).
 * Usage : node scripts/organes-captures.mjs [organe ...]
 * Sert le dépôt sur un port éphémère, capture 4 vues par organe dans
 * organes-detailles/captures/ (gitignoré : ce sont des rendus d'assets non licenciés). */
import { createServer } from 'node:http';
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const ROOT = new URL('..', import.meta.url).pathname;
const ORGANES = process.argv.slice(2).length ? process.argv.slice(2) : ['reins', 'coeur', 'foie', 'poumons', 'cerveau', 'intestin', 'pancréas'];
const SORTIE = path.join(ROOT, 'organes-detailles/captures');
mkdirSync(SORTIE, { recursive: true });

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.glb': 'model/gltf-binary', '.json': 'application/json', '.bin': 'application/octet-stream', '.webp': 'image/webp', '.wasm': 'application/wasm', '.png': 'image/png' };
const serveur = createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  const f = path.join(ROOT, url);
  if (!existsSync(f) || !f.startsWith(ROOT)) { res.writeHead(404); res.end('absent'); return; }
  try {
    const corps = readFileSync(f);
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'access-control-allow-origin': '*' });
    res.end(corps);
  } catch { res.writeHead(500); res.end(); }
});
await new Promise((r) => serveur.listen(0, '127.0.0.1', r));
const port = serveur.address().port;

const { chromium } = createRequire(path.join(ROOT, 'package.json'))('playwright');
const navigateur = await chromium.launch({ headless: true });
const contexte = await navigateur.newContext({ viewport: { width: 800, height: 800 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
let refuse = 0;
for (const organe of ORGANES) {
  const page = await contexte.newPage();
  try {
    await page.goto('http://127.0.0.1:' + port + '/scripts/organes-apercu.html?organe=' + encodeURIComponent(organe), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__pret === true, null, { timeout: 60000 });
    await page.waitForTimeout(500);
    for (const [vue, angle] of Object.entries({ face: 0, 'profil-gauche': 90, dos: 180, 'profil-droit': 270 })) {
      await page.evaluate((a) => window.__vue(a), angle);
      await page.waitForTimeout(120);
      await page.screenshot({ path: path.join(SORTIE, organe + '-' + vue + '.png') });
    }
    console.log(organe.padEnd(10), 'OK →', path.relative(ROOT, SORTIE));
  } catch (e) {
    refuse++;
    console.log(organe.padEnd(10), 'ÉCHEC :', String(e).slice(0, 120));
  } finally { await page.close(); }
}
await navigateur.close();
serveur.close();
process.exit(refuse ? 1 : 0);
