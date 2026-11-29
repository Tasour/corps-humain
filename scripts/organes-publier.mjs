/* Publication des organes détaillés pour le web : Draco + textures 1024 WebP.
 * Usage : node scripts/organes-publier.mjs [organe ...]
 * Lit organes-detailles/transferts/<o>/<o>-lod0.glb (privé) et écrit
 * docs/models/organes-detailles/<o>.glb + manifest.json (publiés).
 * Poids mesurés sur le fichier écrit, jamais estimés. */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRDracoMeshCompression as DracoMeshCompression } from '@gltf-transform/extensions';
import { dedup, prune, weld, textureCompress } from '@gltf-transform/functions';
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

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

const manifeste = { genere: new Date().toISOString(), source: 'thebuggeddev/anatomy (Tripo AI) — licence à établir', organes: [] };
for (const organe of ORGANES) {
  const entree = path.join(SRC, organe, organe + '-lod0.glb');
  if (!existsSync(entree)) { console.log(organe.padEnd(10), 'absent — ignoré'); continue; }
  const doc = await io.read(entree);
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
  let tris = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    pieces.push(mesh.getName());
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION'); const idx = prim.getIndices();
      tris += (idx ? idx.getCount() : pos.getCount()) / 3;
    }
  }
  const textures = doc.getRoot().listTextures().map((t) => ({ mime: t.getMimeType(), octets: t.getImage()?.byteLength || 0 }));
  manifeste.organes.push({
    organe, fichier: 'organes-detailles/' + organe + '.glb', octets, ko: +(octets / 1024).toFixed(1),
    triangles: Math.round(tris), pieces: pieces.length, noms: pieces, textures,
    sha256: createHash('sha256').update(readFileSync(fichier)).digest('hex'),
  });
  console.log(organe.padEnd(10), String(Math.round(octets / 1024)).padStart(5), 'Ko |', String(Math.round(tris)).padStart(7), 'tris |', String(pieces.length).padStart(2), 'pièces |', textures.map((t) => Math.round(t.octets / 1024) + ' Ko').join(' + '));
}
manifeste.totalKo = +manifeste.organes.reduce((a, o) => a + o.ko, 0).toFixed(1);
writeFileSync(path.join(DEST, 'manifest.json'), JSON.stringify(manifeste, null, 2));
console.log('total publié :', manifeste.totalKo, 'Ko');
