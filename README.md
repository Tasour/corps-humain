# CORPS — Atlas vivant du corps humain

Atlas 3D interactif en français pour explorer l'anatomie. Construit avec **Three.js** et **Vite**,
il assemble **BodyParts3D 4.0** (CC BY 4.0) et **Z-Anatomy** (CC BY-SA 4.0) en **2 009 structures**
(os, muscles, organes) avec 3 niveaux de détail. Le jeu de données est reconstruit de façon
reproductible depuis les sources épinglées (`npm run rebuild:verify` : 14 fichiers byte-identiques).
L'atlas est pédagogique et n'a aucune prétention diagnostique.

La feuille de route des **24 chantiers prioritaires** est dans
[`docs/chantiers-prioritaires.md`](docs/chantiers-prioritaires.md).
Le contrôle des collisions est assuré par `npm run check:collisions` et
`npm run test:collisions` (rapport `docs/analyses/collisions.md`).

**Application en ligne :** https://tasour.github.io/corps-humain/

### Modèle publié

Le site affiche un **unique modèle masculin** : **3D Human Body Anatomy** (`seema`,
CC BY-SA 4.0, via Z-Anatomy/BodyParts3D), servi depuis `docs/models/male/`. Les 12 pièces
génitales masculines (pénis, testicules, prostate, conduits et vésicules, CC BY 4.0) sont
extraites par `scripts/extract-male-genitalia.py`. La région génitale est fermée par le
« Modesty cover » d'origine, conservé dans la peau et plaqué à 1,5 mm de la surface du
corps (`conformCover` dans `src/corps-viewer.js`, écart mesuré sommet par sommet et lissé
sur le maillage) : le patch découpé à ouverture elliptique laissait un trou en étoile et
des lambeaux. La génitalité est masquée tant que la peau est visible. Les mesures sont
archivées dans `docs/analyses/anatomie-2026-11-25.json` et vérifiées par `npm run test:anatomie`.

Le grain de peau vient d'une texture de matière générée **en local** par Z-Image Turbo
(`z-image-turbo-sdcpp`, Apache-2.0, via `omarchy-local-ai`), passe-bas retiré puis
échantillonnée en triplanaire avec répétition miroir (le maillage n'a aucun UV) :
`docs/models/male/skin-detail-512.webp` (114 Ko), tracée dans `textures.json`
(prompt, graine, sha256, modèle).

### Commandes de navigation

| Action | Souris / clavier | Tactile |
|---|---|---|
| Tourner autour du corps | Glisser | 1 doigt |
| Déplacer en 2D (pan) | Shift, Ctrl ou Cmd + glisser ; bouton droit ; molette enfoncée | 2 doigts (translation) ou 3 doigts |
| Zoomer | Molette (vers le curseur) ; `+` / `-` ; boutons + et − | Pincement à 2 doigts ; boutons + et − |
| Pan horizontal | Shift + molette | — |
| Zoomer ×2 | Double-clic dans le vide | Double-tap dans le vide |
| Cadrer le corps / réinitialiser | `F` / `R` | — |
| Tourner au clavier | `W` `A` `S` `D` | — |
| Déplacer au clavier | Flèches (5 % de la vue par frappe) | — |
| Régions anatomiques | `[` et `]` | Double-tap sur une région |
| Vues prédéfinies | `1` à `6` | — |
| Effacer la sélection | `Échap` | Toucher le vide |
| Aide des raccourcis | `?` | Panneau Réglages |

Le glissement ne démarre qu'après 6 px : un tap qui tremble ne fait pas tourner la caméra.
La cible reste dans une boîte trois fois plus grande que le corps, et l'inclinaison est bornée,
donc on ne peut ni perdre le modèle ni passer sous le sol. La boucle de rendu se suspend au
repos et reprend à la première interaction.

Un clic ou un tap sélectionne le premier maillage touché par le rayon issu de la caméra.
Une popup affiche le nom de la structure, une courte description sourcée et sa licence, et un
fin contour turquoise clignote autour de la pièce. Un clic dans le vide, `Échap` ou le bouton ×
effacent la sélection.

### Version déployée

Le site public est la branche `gh-pages`, copie statique de `dist/`. Service worker `corps-v44`.
La version active est celle de `main` au moment du déploiement consigné dans
`docs/analyses/deploiement-2026-11-21.json`. Pour vérifier localement :
`npm test && npm run test:review && npm run test:textures && npm run lint:claims && npm run build`.
Les textures CC0 ne sont actives qu'avec `?tex=cc0` et restent éteintes par défaut tant que la
relecture anatomique humaine n'est pas signée.

![Aperçu de l'atlas 3D](docs/apercu.jpg)

![Simulation d'une pathologie](docs/pathologie.jpg)

## Fonctionnalités

- **2 009 structures réelles** (286 os, 695 muscles, 1 028 organes) et peau, en 3 LOD.
- **Explorateur hiérarchique**, recherche FR/latin, 22 waypoints curés, deep links `?vue=<id>&wp=<n>`.
- **Catalogue de vues remarquables**, tours guidés, coupes frontale/sagittale/transversale,
  éclaté global, étiquettes ancrées avec ligne de rappel.
- **Fiches de vérité** par structure (source, licence, limite), registre des licences dans l'app,
  2 009 pages statiques indexables + sitemap.
- **Quiz multi-modes** (trouver, nommer, système, côté, code TA2) et chasse aux organes.
- **Pathologies simulées** : 30 pathologies, 27 cibles anatomiques, sévérité, constantes et
  comparaison sain/malade — portées de la v1 vers le moteur v2, sans prétention diagnostique.
- **Textures CC0 par tissu** derrière `?tex=cc0` (désactivé par défaut) ; station de revue humaine
  dans `docs/revues/` et gate `npm run test:review`.
- Couches anatomiques : peau, muscles, squelette, organes, étiquettes.
- **Vue éclatée** : chaque organe se détache pour être observé séparément (slider %).
- **Coupe anatomique** : retire la partie avant du corps pour visualiser l'intérieur (squelette, organes).
- **Réinitialisation de la scène** : retour complet à l'anatomie, aux couches et à l'état.
- **Isolement** : un seul organe à l'écran, avec cadrage automatique.
- **Comparaison sain / malade** : bascule instantanée entre l'état physiologique et la pathologie.
- Simulation de gravité en temps réel : morphologie, couleurs, halos, secousses, monitorage
  (FC, SpO₂, FR, TA, température) et ECG.
- Recherche, filtres par système, fiches détaillées (fonction, causes, symptômes, prévention).
- Jeux pédagogiques : **pathologies simulées** et **chasse aux organes** (5 modes).
- **Installable sur mobile (PWA)** : icône dédiée, plein écran et accès hors ligne.
- Interface responsive desktop / mobile, sans dépendance à un backend.
- **Préférences** : thème clair / sombre / « suivre le système » (défaut) et langue
  française (défaut) / anglaise, persistées dans `localStorage`. Toutes les chaines
  de l'interface, les noms et descriptions anatomiques sont localisés. La popup
  d'une structure n'affiche que son titre ;
  `npm run test:labels-fr` interdit tout mot fonction anglais résiduel.
- **Cohérence du modèle femelle** : aucune couche n'est déformée. Une
  rétractation par couche avait désynchronisé os, muscles, vaisseaux, organes et
  peau (côtes dans les poumons, bras décalés). La correction a été retirée ;
  `node scripts/verify-containment.mjs` vérifie l'absence de déformation,
  l'ordre côtes > poumons et la couverture de l'occiput par les cheveux.
  L'affichage par défaut des deux sexes se limite à la peau et aux cheveux ; les
  autres couches restent activables. `node scripts/model-qa.mjs` mesure pour
  chaque sexe la contention, l'ordre côtes/poumons, la couverture du scalp, les
  noms français et les draw calls, et écrit `docs/analyses/modele-qa.json`.
  Un recalage par pièce, limité aux membres et à la tête, ramène les couches
  femelles dans l'enveloppe cutanée sans toucher au torse ni aux organes.
- **Observation par région** : un double-tap ouvre la région touchée (tête, cou,
  bras, mains, torse, ventre, bassin, cuisses, jambes, pieds), en fait son propre
  centre de rotation et anime la caméra jusqu'à l'encadrement complet de la région ;
  `[` et `]` parcourent les régions, le clic sur l'indicateur « Observation »
  revient au corps entier.
- **Résilience du cache** : les URL de modèles portent `?v=<build>`, le service worker
  les sert en réseau d'abord, et un manifeste périmé déclenche une erreur explicite
  avec bouton « Vider le cache et recharger » au lieu d'un rendu corrompu.
- **Caméra verrouillée au changement de sexe** : cible, position et zoom restent strictement
  identiques ; seul le modèle affiché change.

## Lancer le projet

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # génère dist/
npm run preview  # prévisualise le build
```

Le build utilise `base: "./"`, il fonctionne donc à la racine comme dans un sous-dossier
(GitHub Pages, serveur statique, etc.).

## Modèles 3D

Les maillages sont pré-générés dans `public/models/` :

- `anatomy.json` — manifeste (entités, offsets, bornes, nombre de triangles) ;
- `anatomy.bin` — positions Float32, normales Int16 normalisées, indices Uint16/Uint32 ;
- `anatomy.bin.gz` — même binaire compressé, servi en priorité (~5,3 Mo).

L'application affiche d'abord l'anatomie procédurale, puis remplace progressivement les
maillages dès que le binaire est disponible. En cas d'échec, le rendu procédural reste actif.

Le jeu de données combine deux sources :

1. **BodyParts3D 4.0**, via les maillages déjà convertis du dépôt
   [human-atlas](https://github.com/ashemag/human-atlas), pour la peau, les organes, les os
   et la majorité des muscles ;
2. **Z-Anatomy**, pour la thyroïde, le grand dorsal, les abdominaux et les obliques, absents
   de l'extraction BodyParts3D utilisée.

Pour régénérer les modèles, exporter d'abord les structures Z-Anatomy depuis le fichier
Blender officiel (`Z-Anatomy/Startup.blend`) :

```bash
blender -b /chemin/vers/Z-Anatomy/Startup.blend --python scripts/export-zanatomy.py
```

Puis fusionner les deux sources. L'export Z-Anatomy est lu par défaut dans
`zanatomy-export/` (variable `ZANATOMY_SOURCE` pour changer ce dossier) :

```bash
ANATOMY_SOURCE=/chemin/vers/human-atlas/public/models npm run models
```

Le script `scripts/build-anatomy-models.mjs` fusionne les pièces, simplifie avec
`meshoptimizer`, recentre les géométries et produit le binaire compressé. L'export Z-Anatomy
convertit les coordonnées Blender (Z-up) vers le repère de l'application (mètres, Y-up) et
calcule des normales lissées.

### Inventaire anatomique complet

Un inventaire exhaustif des **organes, os et muscles** disponibles dans Z-Anatomy, avec pour
chaque structure le meilleur modèle 3D (Z-Anatomy ou BodyParts3D), est fourni dans
[`docs/inventaire-anatomique/`](docs/inventaire-anatomique/) :

- [`rapport.md`](docs/inventaire-anatomique/rapport.md) — tableau lisible par catégorie ;
- [`structures.json`](docs/inventaire-anatomique/structures.json) — 2 202 maillages individuels
  (1 251 structures canoniques), noms TA2 français/latin, triangles, meilleur modèle
  et alternatives.

### Performance et passage à l'échelle

L'architecture pour afficher l'intégralité des structures sans surchauffe est décrite dans
[`docs/architecture-performance.md`](docs/architecture-performance.md) : rendu groupé
`BatchedMesh`, moteur Rust→WASM pour le picking et le culling, niveaux de détail et
budget thermique. Un prototype WASM (`wasm/corps-core`, 37 Ko) et un benchmark de
batching (`bench/batching.html`) l'accompagnent.

### Chargement et niveaux de détail (2026-11-27)

Le codec a été tranché par la mesure, pas par la théorie. Sur contenu identique :

| Fichier | Draco | Meshopt | Poids Draco | Poids meshopt |
|---|---:|---:|---:|---:|
| Peau | 39,7 ms | 2,5 ms | 770 Ko | 1 190 Ko |
| Muscles | 58,2 ms | 6,8 ms | 1 911 Ko | — |
| Squelette | 32,1 ms | 4,2 ms | 1 196 Ko | 1 190 Ko |

Meshopt décode **9,6× plus vite** mais **grossit** les fichiers quand on préserve les
pièces (`optimize` gagne du poids en fusionnant les maillages, ce qui détruit 254 noms
et la sélection). Sur un réseau mobile, le poids gagne : **Draco est conservé**.

Le levier retenu est le **niveau de détail** et le **chargement progressif** :

| Variante | Poids au premier rendu | Mobile 4× / 1,6 Mbit |
|---|---:|---:|
| Avant (LOD0, tout différé immédiatement) | 7,6 Mo | 6 571 ms |
| LOD0 + différés après le premier rendu | 4,6 Mo | 4 565 ms |
| **LOD1 + descriptions gzip** | **3,85 Mo** | **3 652 ms** |

- LOD1 = 50 % des triangles avec **erreur bornée à 0,2 %**. Non contrainte, la
  simplification perçait la peau (points noirs, yeux creux) pour 2,97 Mo : la qualité
  passe avant 0,9 Mo.
- Les descriptions (2,35 Mo) sont servies en `.json.gz` (92 Ko) avec repli JSON.
- Les couches non prioritaires démarrent **après** le premier rendu : lancées avant,
  elles volaient la bande passante au chemin critique.
- Appareil faible (mobile, ≤ 4 cœurs ou ≤ 4 Go) : LOD1. Desktop : LOD0. La montée en
  LOD0 est **explicite** (Réglages → Qualité maximale), construite hors scène puis
  échangée d'un seul geste. Un échec laisse le LOD1 intact et affiche « amélioration
  indisponible » avec un bouton Réessayer.

Ces budgets sont verrouillés par `npm run test:runtime` : transfert mesuré jusqu'au
premier rendu (marqueur `corps-first-render`), canvas non vide, repli LOD0 et montée
réussie.

### Performance mesurée (modèle masculin seul, 2026-11-26)

Le retrait des autres modèles a divisé le poids livré par quatre :

| Mesure | Avant (2 modèles) | Après (homme seul) |
|---|---:|---:|
| Transfert au premier rendu (desktop) | 49,8 Mo | **12,6 Mo** |
| Requêtes au premier rendu | 41 | **17** |
| Premier rendu, desktop | 777 ms | **729 ms** |
| Premier rendu, mobile 4× throttlé | 9 778 ms | **6 326 ms** |
| `dist/` | 61 Mo | **15 Mo** |

Le chargement est **progressif** : peau, muscles et squelette sont servis d'abord, les organes,
vaisseaux et nerfs arrivent en tâche de fond sans bloquer l'interaction. Les appareils faibles
(mémoire ≤ 4 Go, ≤ 4 cœurs ou mobile) désactivent l'anticrénelage et plafonnent le DPR à 1.

Le **jeu de données v2** (2 009 structures × 3 niveaux de détail) est décrit dans
[`docs/jeu-de-donnees-v2.md`](docs/jeu-de-donnees-v2.md) et généré via `npm run models:v2`.
Une démonstration de l'atlas complet avec rendu groupé et picking WASM est disponible
sur `/v2.html` (3 appels de rendu, ~1,2 ms CPU/frame pour 1,2 M triangles). Le détail
d'une structure se charge à la demande (medium sur mobile, high sur desktop) et un
gouverneur ajuste résolution et **LOD global automatique** (medium sur desktop rapide,
low sur mobile) selon le coût de rendu. Isoler un item ou un groupe charge son
détail maximal (high) et masque la peau. Les matériaux utilisent des **textures PBR
procédurales** (albedo tissu-spécifique, normal et roughness dérivées localement).
Son explorateur latéral
permet de rechercher et de cadrer chacune des 2 009 structures, d'isoler/focaliser
un item, et d'animer les groupes (éclaté, mouvements articulaires). Un accès rapide
« bras gauche », « poumons », « œil droit » etc. est disponible, ainsi que
**43 groupes anatomiques** (articulations, ceintures, muscles, organes) répartis
dans une section repliable : chaque groupe a son pivot, son axe et son mouvement
physiologique (flexion du coude, abduction de l'épaule, ouverture de la mâchoire…).

Un **contrôle qualité automatisé** (`scripts/analyze-v2.mjs`, `npm run analyze:v2`)
vérifie chaque structure (triangles dégénérés, normales, indices, bornes, doublons
AABB) et produit `docs/analyses/rapport-v2.md`. L'**audit topologique**
(`scripts/audit-qualite-3d.mjs`, `npm run audit:3d`) mesure en plus les arêtes
libres, les arêtes non-manifold, les composantes connexes, les faces dupliquées,
le winding inversé, l'aire, le volume, les longueurs d'arête et la densité
(tri/cm²) ; il produit `docs/analyses/qualite-3d.md`. Une **porte CI**
(`npm run audit:3d:check`) le compare structure par structure à une baseline
versionnée. Le **harnais de captures 8 angles** (`npm run captures:3d`) rend
chaque sujet pilote sur fond neutre en 1024 × 1024 avec un cadrage calculé sur
les huit coins de sa boîte ; le **scorecard** (`npm run scorecard:3d`) attribue
un statut S0–S4 à chaque structure ; l'**écart de silhouette** (`npm run
hausdorff:3d`) mesure la fidélité des LOD par BVH de triangles. Les critères
d'acceptation sont définis dans
[`docs/METHODOLOGIE-QUALITE-3D.md`](docs/METHODOLOGIE-QUALITE-3D.md) et la
feuille de route dans [`docs/plan-qualite-3d.md`](docs/plan-qualite-3d.md).
Une **batterie de 35 tests 3D**
(`npm run test:v2`) couvre le focus sous toutes les orientations, l'isolement, la
peau, les groupes, les animations, les waypoints, la chasse aux organes, le tour
du monde, le LOD et le mobile.
**19 contrôles d'accessibilité** (`npm run test:a11y`) mesurent les contrastes réels,
les noms accessibles, le focus visible, la navigation clavier du canvas et la
feuille de détails mobile. Les **43 groupes** sont couverts par
`npm run test:groupes` (8 contrôles de données) et `npm run test:groupes3d`
(52 mesures 3D : isolement exact, éclaté, mouvement, réinitialisation).
Les **waypoints** sont vérifiés par `npm run test:waypoints` (7 contrôles) et la
**chasse aux organes** par `npm run test:chasse` (7 contrôles : cibles existantes,
catégories, géométrie non vide). `npm test` enchaîne les contrôles hors navigateur
(groupes, waypoints, chasse, collisions).

**Au clavier** : `Tab` atteint le canvas, les flèches tournent autour du corps,
`+`/`-` zooment, `Entrée` sélectionne la structure au centre, `Échap` désélectionne
(ou ferme le tiroir mobile), `/` place le focus dans la recherche, `Début` recadre.

Chaque structure possède des **waypoints** (3 par défaut ; **22 structures majeures**
ont 2 à 6 anecdotes curées — cœur, poumons, estomac, pancréas, rate, vésicule,
intestins, trachée, vessie, cervelet, diaphragme, mandibule, humérus, tibia, reins,
cerveau, œil…), masqués tant que le bouton « Waypoints » n'est pas activé, plus une
visite guidée et plusieurs animations de scène : tour du monde, battement cardiaque,
respiration, clignement et flux sanguin. Les marqueurs sont des sprites de taille
constante à l'écran : ils restent visibles et cliquables à toute distance.

Une **chasse aux organes** est intégrée : 27 cibles (organes, os, muscle) tirées au
hasard, une seule couche visible à la fois, 90 secondes, +10 points par bonne réponse
et −2 secondes par erreur. Le clic passe par le picking exact du moteur v2, pas par
le modèle d'entités de la v1. La version classique (`/index.html`), qui conserve les
pathologies simulées, le jeu de diagnostic et la coupe anatomique, reste accessible
par un lien dans la fiche de structure.

L'interface v2 a été entièrement repensée : thème clair inspiré des atlas
médicaux, mise en page trois colonnes (explorateur / vue 3D / fiche), logo
inspiré de l'homme vitruvien de Léonard de Vinci, éclairage PBR avec
environnement, picking exact sur triangles, pivot de rotation commutable
(item / corps) et étiquettes placées sans chevaucher les waypoints.

## Installer sur téléphone (PWA)

L'application est une **Progressive Web App** : elle peut être installée depuis le navigateur,
sans passer par l'App Store ni le Play Store.

### Android / Chrome

1. Ouvrir https://tasour.github.io/corps-humain/
2. Appuyer sur le bouton **Installer** ou sur le menu **⋮** de Chrome.
3. Choisir **Installer l'application** (ou **Ajouter à l'écran d'accueil**).

### iOS / Safari

1. Ouvrir https://tasour.github.io/corps-humain/ dans **Safari**.
2. Appuyer sur le bouton **Partager**.
3. Choisir **Sur l'écran d'accueil**, puis **Ajouter**.

L'application s'ouvre ensuite en plein écran, avec son icône, et reste disponible
hors ligne après la première visite.

## Raccourci Omarchy

Pour ajouter l'application au lanceur Omarchy (Hyprland) :

```bash
bash packaging/install-launcher.sh
```

Le raccourci ouvre l'application hébergée en mode web-app, avec son icône et son nom dédiés.

## Structure

```
src/
  anatomy.js        anatomie procédurale de secours + matériau de peau
  scene.js          moteur Three.js, chargement des modèles, couches, pathologies
  main.js           état de l'application et interactions
  ui.js             rendu des panneaux et fiches
  games.js          mode diagnostic et chasse aux organes
  monitor.js        ECG et constantes vitales
  data/             pathologies et systèmes
  style.css         interface
public/
  models/           maillages BodyParts3D + Z-Anatomy (manifeste + binaire + .gz)
  sw.js             service worker (app shell + modèles hors ligne)
scripts/
  build-anatomy-models.mjs   extraction, simplification et packaging des modèles
  export-zanatomy.py         export Blender des structures Z-Anatomy
```

## Sélecteur de couches

Une barre d'outils horizontale fixe en bas de l'écran ouvre trois panneaux —
**COUCH**, **INFO** et **REGL** — auxquels s'ajoute le bouton de bascule de sexe.
Le sexe réel de chaque source est audité dans `docs/analyses/audit-sexes-sources.md`.
La navigation suit les règles universelles souris, tactile et clavier décrites dans
`docs/design/navigation-3d.md`. Sept couches sont activables individuellement par
checkbox : peau, muscles, squelette, organes, vaisseaux, nerfs, cheveux et sourcils.
Toutes sont cochées par défaut ; la couche « Grossesse » reste hors de la case maîtresse
« Toutes les couches » et du préréglage Rayon X. L'état est reflété dans l'URL
(`?layers=skin,muscles`), ce qui rend chaque capture reproductible. L'intégrité du chunk
binaire des compléments féminins est vérifiée par `npm run test:supplements` : les offsets
du manifeste doivent correspondre au layout `[positions][normales][indices]` et tous les
indices doivent rester sous le nombre de sommets.

## Validation anatomique externe

Les proportions du modèle live sont comparées à deux références publiques indépendantes :

- **ANSUR II** (Gordon et al., 2015, NATICK/TR-15/007) : 1 986 femmes et 4 082 hommes,
  moyennes et écarts-types recalculés depuis les CSV publics ;
- **De Leva 1996** : utilisé seulement pour les segments dont la définition concorde
  (la mesure du bras à 90° d'abduction est classée `notComparable`).

La méthode et ses garde-fous sont décrits dans `docs/models/truth-ledger.md`. Les
références sont hachées dans `docs/models/reference-checksums.json` ; aucun script
de mesure ne peut les modifier. Les rapports séparés sont publiés dans
`docs/analyses/validation-{metrique,topologique,provenance}-{female,male}.json`.

Le build publie l'empreinte `data-geometry` du modèle servi dans `dist/index.html`.
Le gate `python3 scripts/publication_gate.py` doit être vert avant publication.
Un invariant `npm test` vérifie que peau et rig restent cohérents à 1 mm près.

## Sources & crédits

Les maillages 3D proviennent de deux sources libres :

- **[BodyParts3D 4.0](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html)**,
  © The Database Center for Life Science, diffusé sous licence
  [CC Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/).
  Les maillages ont été extraits, fusionnés, simplifiés et convertis en mètres / Y-up
  pour le web (voir `public/models/anatomy.json`).
- **[Z-Anatomy](https://github.com/Z-Anatomy/Models-of-human-anatomy)**,
  « Z-Anatomy — The libre 3D atlas of anatomy », diffusé sous licence
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
  Les maillages Z-Anatomy (thyroïde, grand dorsal, abdominaux, obliques) sont dérivés
  de BodyParts3D et ont été exportés depuis le fichier Blender officiel, puis simplifiés
  et convertis dans le même repère.

Le jeu de données combiné `public/models/anatomy.bin` est donc distribué sous
**CC BY-SA 4.0**, avec attribution de BodyParts3D et de Z-Anatomy. Toute redistribution
d'un modèle dérivé doit conserver ces attributions et la même licence de partage.

Les contenus pédagogiques sont originaux. Les idées de visualisation s'inspirent de projets libres :

- [ashemag/human-atlas](https://github.com/ashemag/human-atlas) — vue éclatée (slider),
  isolement, comparaison sain / malade, pipeline de conversion des maillages.
- [Z-Anatomy](https://github.com/Z-Anatomy/Models-of-human-anatomy) — maillages Z-Anatomy
  et référence de modélisation anatomique libre.
- [anatomyatelier.org](https://anatomyatelier.org/) — inspiration pédagogique.

La navigation 3D utilise deux bibliothèques libres :

- [camera-controls](https://github.com/yomotsu/camera-controls) (yomotsu, **MIT**) —
  orbite, truck, zoom vers le curseur, transitions amorties, gestes tactiles et clavier ;
- [three.js](https://github.com/mrdoob/three.js) (**MIT**) — rendu, `BatchedMesh` et
  `DRACOLoader`.

## Avertissement

Outil pédagogique de visualisation. Il ne remplace ni un diagnostic ni un avis médical.
En cas de symptômes réels, consultez un professionnel de santé.

## Licence

Le **code** est sous licence MIT — voir [LICENSE](LICENSE).

Les **maillages anatomiques** de `public/models/` sont sous licence **CC BY-SA 4.0** :
BodyParts3D 4.0 (© The Database Center for Life Science, CC BY 4.0) et Z-Anatomy
(CC BY-SA 4.0). Voir `public/models/README.md` pour le détail des attributions.

Le contour de sélection est un liseré Fresnel sur les structures fines comme les
cheveux. La rotation s'ancre sur le corps glissé, avec deux boutons H/F et un
indicateur de pivot. Activer la peau manuellement la rend opaque et sélectionnable ;
le mode Rayon X reste un bouton explicite. Les muscles du visage de la femme
possèdent leur propre couche et leur préréglage « Visage ».

L'interface affiche un seul bouton sexe (homme par défaut), une barre horizontale
en bas d'écran et un zoom au double-tap sur mobile. Aucun glisser ne recentre plus
la caméra au relâchement. Les muscles du visage font partie de la couche Muscles
et sont alignés sur le crâne avec un résidu maximal de 0,000008 mm
(`docs/models/facial-alignment.json`).

Le chargement est progressif : le corps actif s'affiche en premier, l'autre est
préchargé en arrière-plan. Les assets femelle sont compressés avec meshopt
(48,1 → 26,0 Mo), les compléments sont précalculés et le rendu est groupé par
matériau, ce qui réduit les appels de dessin de ~2 800 à moins de 12.

## Organes détaillés — transfert de segmentation

Sept organes (reins, cœur, foie, poumons, cerveau, intestin, pancréas) disposent d'un
maillage détaillé et texturé (2048²) issu d'une source externe, **sans perdre la
nomenclature anatomique** : nos coques nommées étiquettent la surface détaillée, la
surface est découpée le long de ces frontières, et chaque pièce reprend le nom et l'ID
de la structure d'origine. `check-modele` reste à 1 989 structures.

```bash
npm run organes:transfer -- --organe=coeur    # recalage + étiquetage + découpe + GLB
npm run organes:verifie -- --organe=coeur     # gates : aires, Hausdorff, chiralité
npm run organes:rapport                       # synthèse docs/analyses/organes-detailles.md
npm run organes:captures                      # 4 vues par organe (dossier privé)
npm run test:organes                          # garde-fous (rapports + étanchéité licence)
```

Résultats mesurés, sans arrondi flatteur : [`docs/analyses/organes-detailles.md`](docs/analyses/organes-detailles.md).

> **Licence** : les assets sources ne déclarent aucune licence (générés par Tripo AI).
> Ils vivent dans `organes-detailles/`, exclu du dépôt et du build public ; un test
> échoue si l'un d'eux y apparaît. Voir `LICENSES.md`.

### Organes détaillés (publiés)

Le bouton **« Organes détaillés »** (panneau Réglages) charge à la demande sept organes
maillés finement — cœur, poumons, cerveau, foie, reins, intestin, pancréas — découpés
selon nos noms de structures : 81 pièces nommées, textures 1024, Draco, **5,3 Mo au
total**, jamais comptés dans le premier rendu (3,56 Mo mobile inchangé).

```bash
npm run organes:transfer -- --organe=coeur   # pipeline (recalage + découpe)
npm run organes:verifie -- --organe=coeur    # gates mesures
npm run organes:publier                      # Draco + WebP 1024 -> docs/models/organes-detailles
npm run test:organes                         # rapports, budget, etancheite des sources
npm run test:organes-web                     # preuve navigateur (apres un build)
```

Attribution : modèles 3D de [thebuggeddev/anatomy](https://github.com/thebuggeddev/anatomy)
(générés par Tripo AI), licence non déclarée par l'auteur — voir `LICENSES.md`.
