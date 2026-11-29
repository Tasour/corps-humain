/* Une seule application en ligne : les deux champions figés, homme et femme.
 * Les autres candidats restent dans le dépôt comme archive, hors dist. */

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

const root = path.resolve(import.meta.dirname, "..");
const dist = path.join(root, "dist");
const index = path.join(dist, "index.html");
if (!fs.existsSync(index)) throw new Error("dist/index.html absent");

/* Identifiant de build : court sha + date. */
let sha = "local";
try {
  sha = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
} catch { /* hors dépôt */ }
const build = `${sha}-${new Date().toISOString().slice(0, 10)}`;

/* Empreinte de la géométrie publiée : les 7 GLB du modèle masculin. */
const modelsDir = path.join(root, "docs", "models");
const atlasDir = path.join(modelsDir, "male");
const geometry = {};
for (const f of fs.readdirSync(atlasDir).sort()) {
  const fp = path.join(atlasDir, f);
  if (!fs.statSync(fp).isFile()) continue;
  geometry[f] = createHash("sha256")
    .update(fs.readFileSync(fp)).digest("hex");
}
const geometryHash = createHash("sha256")
  .update(JSON.stringify(geometry)).digest("hex").slice(0, 16);
fs.mkdirSync(path.join(root, "docs", "analyses"), { recursive: true });
fs.writeFileSync(path.join(root, "docs", "analyses", "build-geometry.json"),
  JSON.stringify({ build, geometry, combined: geometryHash }, null, 1) + "\n");

let html = fs.readFileSync(index, "utf8");
html = html.replace(/data-build="[^"]*"/, `data-build="${build}"`);
html = html.replace(/<html\b/, `<html data-geometry="${geometryHash}"`);
if (!html.includes("cp-view") || !html.includes("data-build")) {
  throw new Error("index.html incomplet");
}
if (html.includes("ancien-atlas")) {
  throw new Error("ancienne source encore présente dans index.html");
}
const mainBundle = fs.readdirSync(path.join(dist, "assets"))
  .find((f) => f.startsWith("main-") && f.endsWith(".js"));
if (mainBundle && !html.includes(`assets/${mainBundle}`)) {
  html = html.replace("</head>", `<link rel="modulepreload" href="./assets/${mainBundle}"></head>`);
}
fs.writeFileSync(index, html);

const swPath = path.join(dist, "sw.js");
if (fs.existsSync(swPath)) {
  let sw = fs.readFileSync(swPath, "utf8");
  sw = sw.replace(/const CACHE_VERSION = "[^"]+";/, `const CACHE_VERSION = "corps-${build}";`);
  sw = sw.replace(/"__BUILD__"/, `"${build}"`);
  fs.writeFileSync(swPath, sw);
}

/* Publier uniquement les deux champions. */
const dstModels = path.join(dist, "docs", "models");
fs.mkdirSync(dstModels, { recursive: true });
for (const f of fs.readdirSync(dstModels)) {
  const p = path.join(dstModels, f);
  if (fs.statSync(p).isDirectory()) fs.rmSync(p, { recursive: true, force: true });
  else fs.rmSync(p, { force: true });
}
/* Publier uniquement le modèle masculin. */
fs.cpSync(path.join(modelsDir, "male"), path.join(dstModels, "male"), { recursive: true });
fs.cpSync(path.join(modelsDir, "male-lod"), path.join(dstModels, "male-lod"), { recursive: true });
fs.cpSync(path.join(modelsDir, "male-genitalia"),
  path.join(dstModels, "male-genitalia"), { recursive: true });
/* Organes détaillés : publiés à la demande (bouton « Organes détaillés »),
 * jamais dans le premier rendu — 7 GLB Draco, 5,3 Mo au total. */
if (fs.existsSync(path.join(modelsDir, "organes-detailles"))) {
  fs.cpSync(path.join(modelsDir, "organes-detailles"),
    path.join(dstModels, "organes-detailles"), { recursive: true });
}
for (const name of ["selection-descriptions-seema.json", "selection-descriptions-seema.json.gz"]) {
  fs.copyFileSync(path.join(modelsDir, name), path.join(dstModels, name));
}
for (const old of [
  "v2.html", "classique.html", "ancien-atlas.html", "models", "structures",
  "textures", "data", "screenshots", "v2-style.css",
]) {
  const p = path.join(dist, old);
  if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
}

console.log(`[unify] index.html = modèle masculin unique (${build})`);
