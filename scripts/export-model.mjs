/* Exporte la peau et toutes les pièces d'un sexe pour la mesure hors ligne. */
import fs from 'node:fs';
import { chromium } from 'playwright';

const sex = process.argv[2] === 'm' ? 'm' : 'f';
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 900, height: 800 }, serviceWorkers: 'block' });
const page = await context.newPage();
const html = await (await fetch('http://127.0.0.1:8901/index.html')).text();
const build = (html.match(/data-build="([^"]+)"/) || [])[1] || 'DEV';
await context.addInitScript((b) => {
  try { sessionStorage.setItem('corps-reloaded', b); } catch { /* ignore */ }
}, build);

await page.goto(`http://127.0.0.1:8901/?sex=${sex}&capture=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__corps && /visible|maillage/.test(
  document.getElementById('corps-info').textContent), { timeout: 120000 });

await page.waitForTimeout(6000);
let data = null;
for (let attempt = 0; attempt < 3 && !data; attempt++) {
  try {
    await page.waitForFunction(() => !!window.__corps, { timeout: 60000 });
    data = await page.evaluate(() => {
  const c = window.__corps;
  const models = c.activeSex === 'male' ? [c.maleModel] : [c.femaleModel, c.supplements].filter(Boolean);
  const skin = [];
  const parts = [];
  const m = new c.THREE.Matrix4();
  for (const model of models) model.traverse((o) => {
    if (!o.isBatchedMesh) return;
    const layer = o.userData.batchLayer;
    (o.userData.parts || []).forEach((part, i) => {
      o.getMatrixAt(i, m);
      const e = m.elements;
      const a = part.geometry.getAttribute('position').array;
      for (let j = 0; j < a.length; j += 3) {
        const x = a[j], y = a[j + 1], z = a[j + 2];
        const wx = e[0] * x + e[4] * y + e[8] * z + e[12];
        const wy = e[1] * x + e[5] * y + e[9] * z + e[13];
        const wz = e[2] * x + e[6] * y + e[10] * z + e[14];
        if (layer === 'skin') skin.push(wx, wy, wz);
        else parts.push({ layer, name: part.name, wx, wy, wz });
      }
    });
  });
  return { skin, parts };
    });
  } catch (error) {
    await page.waitForTimeout(2000);
  }
}
if (!data) throw new Error('export impossible après 3 tentatives');
await browser.close();

const skinPos = new Float32Array(data.skin);
const groups = new Map();
for (const p of data.parts) {
  const key = `${p.layer}::${p.name}`;
  if (!groups.has(key)) groups.set(key, { layer: p.layer, name: p.name, pts: [] });
  groups.get(key).pts.push(p.wx, p.wy, p.wz);
}
const meta = { sex, skinCount: skinPos.length / 3, parts: [] };
const chunks = [Buffer.from(skinPos.buffer)];
let offset = chunks[0].length;
for (const g of groups.values()) {
  const arr = new Float32Array(g.pts);
  meta.parts.push({ layer: g.layer, name: g.name, offset, count: arr.length / 3 });
  chunks.push(Buffer.from(arr.buffer));
  offset += arr.length * 4;
}
const dir = 'docs/analyses';
fs.writeFileSync(`${dir}/export-${sex}.json`, JSON.stringify(meta));
fs.writeFileSync(`${dir}/export-${sex}.bin`, Buffer.concat(chunks));
console.log(`export ${sex}: skin ${meta.skinCount}, parts ${meta.parts.length}, bytes ${offset}`);
