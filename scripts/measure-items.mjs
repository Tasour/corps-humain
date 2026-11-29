/* Mesure par pièce : distance signée à la peau, calculée dans la page. */
import fs from 'node:fs';
import { chromium } from 'playwright';

const sex = process.argv[2] === 'm' ? 'm' : 'f';
const TOL = 0.001;

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 900, height: 800 }, serviceWorkers: 'block' });
const page = await context.newPage();
await page.goto(`http://127.0.0.1:8901/?sex=${sex}&capture=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__corps && /visible|maillage/.test(
  document.getElementById('corps-info').textContent), { timeout: 120000 });

const result = await page.evaluate((TOL) => {
  const c = window.__corps;
  const models = c.activeSex === 'male' ? [c.maleModel] : [c.femaleModel, c.supplements].filter(Boolean);
  const m = new c.THREE.Matrix4();

  // Peau en coordonnées monde.
  const sp = [];
  for (const model of models) model.traverse((o) => {
    if (!o.isBatchedMesh || o.userData.batchLayer !== 'skin') return;
    (o.userData.parts || []).forEach((part, i) => {
      o.getMatrixAt(i, m);
      const e = m.elements;
      const a = part.geometry.getAttribute('position').array;
      const n = part.geometry.getAttribute('normal').array;
      for (let j = 0; j < a.length; j += 3) {
        const x = a[j], y = a[j + 1], z = a[j + 2];
        const wx = e[0] * x + e[4] * y + e[8] * z + e[12];
        const wy = e[1] * x + e[5] * y + e[9] * z + e[13];
        const wz = e[2] * x + e[6] * y + e[10] * z + e[14];
        let nx = e[0] * n[j] + e[4] * n[j + 1] + e[8] * n[j + 2];
        let ny = e[1] * n[j] + e[5] * n[j + 1] + e[9] * n[j + 2];
        let nz = e[2] * n[j] + e[6] * n[j + 1] + e[10] * n[j + 2];
        // Orientation vers l'extérieur : la normale doit s'éloigner du centre.
        if (nx * wx + ny * (wy - 0.85) + nz * wz < 0) { nx = -nx; ny = -ny; nz = -nz; }
        sp.push(wx, wy, wz, nx, ny, nz);
      }
    });
  });
  const skin = new Float32Array(sp);
  const skinCount = skin.length / 6;

  // Grille spatiale.
  let mnx = Infinity, mny = Infinity, mnz = Infinity, mxx = -Infinity, mxy = -Infinity, mxz = -Infinity;
  for (let i = 0; i < skinCount; i++) {
    const x = skin[i * 6], y = skin[i * 6 + 1], z = skin[i * 6 + 2];
    if (x < mnx) mnx = x; if (y < mny) mny = y; if (z < mnz) mnz = z;
    if (x > mxx) mxx = x; if (y > mxy) mxy = y; if (z > mxz) mxz = z;
  }
  const cell = 0.02;
  const dimx = Math.floor((mxx - mnx) / cell) + 1;
  const dimy = Math.floor((mxy - mny) / cell) + 1;
  const dimz = Math.floor((mxz - mnz) / cell) + 1;
  const key = (i, j, k) => (i * dimy + j) * dimz + k;
  const buckets = new Map();
  for (let i = 0; i < skinCount; i++) {
    const x = skin[i * 6], y = skin[i * 6 + 1], z = skin[i * 6 + 2];
    const k = key(Math.floor((x - mnx) / cell), Math.floor((y - mny) / cell), Math.floor((z - mnz) / cell));
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(i);
  }
  const nearest = (x, y, z) => {
    const ci = Math.floor((x - mnx) / cell), cj = Math.floor((y - mny) / cell), ck = Math.floor((z - mnz) / cell);
    for (let r = 0; r <= 6; r++) {
      let best = -1, bestD = Infinity;
      for (let di = -r; di <= r; di++) for (let dj = -r; dj <= r; dj++) for (let dk = -r; dk <= r; dk++) {
        if (Math.max(Math.abs(di), Math.abs(dj), Math.abs(dk)) !== r) continue;
        const list = buckets.get(key(ci + di, cj + dj, ck + dk));
        if (!list) continue;
        for (const idx of list) {
          const dx = skin[idx * 6] - x, dy = skin[idx * 6 + 1] - y, dz = skin[idx * 6 + 2] - z;
          const d = dx * dx + dy * dy + dz * dz;
          if (d < bestD) { bestD = d; best = idx; }
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  };

  const excluded = (layer, name) => layer === 'cosmetic' || /^FJ31\d\d$/.test(name || '');
  const parts = [];
  for (const model of models) model.traverse((o) => {
    if (!o.isBatchedMesh) return;
    const layer = o.userData.batchLayer;
    if (layer === 'skin') return;
    (o.userData.parts || []).forEach((part, i) => {
      if (excluded(layer, part.name)) return;
      o.getMatrixAt(i, m);
      const e = m.elements;
      const a = part.geometry.getAttribute('position').array;
      let max = -Infinity, outside = 0;
      for (let j = 0; j < a.length; j += 3) {
        const x = a[j], y = a[j + 1], z = a[j + 2];
        const wx = e[0] * x + e[4] * y + e[8] * z + e[12];
        const wy = e[1] * x + e[5] * y + e[9] * z + e[13];
        const wz = e[2] * x + e[6] * y + e[10] * z + e[14];
        const idx = nearest(wx, wy, wz);
        if (idx < 0) continue;
        const dx = wx - skin[idx * 6], dy = wy - skin[idx * 6 + 1], dz = wz - skin[idx * 6 + 2];
        const d = dx * skin[idx * 6 + 3] + dy * skin[idx * 6 + 4] + dz * skin[idx * 6 + 5];
        if (d > max) max = d;
        if (d > TOL) outside++;
      }
      parts.push({ layer, name: part.name, verts: a.length / 3, maxMm: +(max * 1000).toFixed(3), outside });
    });
  });
  return { sex: c.activeSex, skinCount, parts };
}, TOL);

await browser.close();
const failing = result.parts.filter((p) => p.maxMm > 1);
failing.sort((a, b) => b.maxMm - a.maxMm);
const report = {
  date: new Date().toISOString(), toleranceMm: 1,
  sex: result.sex, skinVertices: result.skinCount,
  parts: result.parts.length, failing: failing.length,
  worst: failing.slice(0, 30),
};
fs.writeFileSync(`docs/analyses/modele-qa-items-${sex}.json`, JSON.stringify(report, null, 1));
console.log(`${sex}: ${failing.length}/${result.parts.length} pièces > 1 mm`);
for (const p of failing.slice(0, 10)) console.log(`  ${p.maxMm} mm  ${p.layer}  ${p.name}  (${p.outside} sommets)`);
process.exitCode = failing.length ? 1 : 0;
