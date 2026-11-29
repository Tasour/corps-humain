/* Exporte peau (maillage) et pièces en coordonnées monde pour la QA 1 mm. */
import fs from 'node:fs';
import { chromium } from 'playwright';

const sex = process.argv[2] === 'm' ? 'm' : 'f';
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 900, height: 800 }, serviceWorkers: 'block' });
const page = await context.newPage();
await page.goto(`http://127.0.0.1:8901/?sex=${sex}&capture=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__corps && /visible|maillage/.test(
  document.getElementById('corps-info').textContent), { timeout: 120000 });

const data = await page.evaluate(() => {
  const c = window.__corps;
  const models = c.activeSex === 'male' ? [c.maleModel] : [c.femaleModel, c.supplements].filter(Boolean);
  const m = new c.THREE.Matrix4();
  let skinVCount = 0, skinFCount = 0, partVCount = 0;
  const collect = (fn) => models.forEach((model) => model.traverse((o) => {
    if (!o.isBatchedMesh) return;
    (o.userData.parts || []).forEach((part, i) => {
      o.getMatrixAt(i, m);
      fn(o, part, i, m.elements);
    });
  }));
  collect((o, part) => {
    if (o.userData.batchLayer === 'skin') {
      skinVCount += part.geometry.getAttribute('position').count;
      skinFCount += part.geometry.index.count;
    } else partVCount += part.geometry.getAttribute('position').count;
  });
  const skinV = new Float32Array(skinVCount * 3);
  const skinF = new Uint32Array(skinFCount);
  const partV = new Float32Array(partVCount * 3);
  let sv = 0, sf = 0, pv = 0, base = 0;
  const meta = [];
  collect((o, part, i, e) => {
    const a = part.geometry.getAttribute('position').array;
    const idx = part.geometry.index.array;
    if (o.userData.batchLayer === 'skin') {
      for (let j = 0; j < a.length; j += 3) {
        skinV[sv++] = e[0] * a[j] + e[4] * a[j + 1] + e[8] * a[j + 2] + e[12];
        skinV[sv++] = e[1] * a[j] + e[5] * a[j + 1] + e[9] * a[j + 2] + e[13];
        skinV[sv++] = e[2] * a[j] + e[6] * a[j + 1] + e[10] * a[j + 2] + e[14];
      }
      for (let j = 0; j < idx.length; j++) skinF[sf++] = idx[j] + base;
      base += a.length / 3;
    } else {
      const start = pv / 3;
      for (let j = 0; j < a.length; j += 3) {
        partV[pv++] = e[0] * a[j] + e[4] * a[j + 1] + e[8] * a[j + 2] + e[12];
        partV[pv++] = e[1] * a[j] + e[5] * a[j + 1] + e[9] * a[j + 2] + e[13];
        partV[pv++] = e[2] * a[j] + e[6] * a[j + 1] + e[10] * a[j + 2] + e[14];
      }
      meta.push({ layer: o.userData.batchLayer, name: part.name, start, count: a.length / 3 });
    }
  });
  return { skinV, skinF, partV, meta };
});
await browser.close();

const dir = 'docs/analyses';
fs.writeFileSync(`${dir}/qa-${sex}-skin-v.bin`, Buffer.from(data.skinV.buffer));
fs.writeFileSync(`${dir}/qa-${sex}-skin-f.bin`, Buffer.from(data.skinF.buffer));
fs.writeFileSync(`${dir}/qa-${sex}-parts.bin`, Buffer.from(data.partV.buffer));
fs.writeFileSync(`${dir}/qa-${sex}-parts.json`, JSON.stringify(data.meta));
console.log(`${sex}: skin ${data.skinV.length / 3}v ${data.skinF.length / 3}t, parts ${data.meta.length}, ${data.partV.length / 3}v`);
