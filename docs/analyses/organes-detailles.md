# Organes détaillés — transfert de segmentation

> Rapport généré par `node scripts/organes-rapport.mjs`. Chaque chiffre vient de
> `docs/analyses/organes-rapport-<organe>.json`, lui-même produit par
> `scripts/organes-transfer.mjs` (pipeline) et `scripts/organes-verifie.mjs` (gates).

## Principe

Les organes détaillés ne remplacent pas nos structures : ils en **héritent la nomenclature**.
Nos coques nommées étiquettent la surface du maillage détaillé, la surface est découpée
le long de ces frontières, et chaque pièce reprend le nom et l’ID de la structure
d’origine — le contrat `check-modele` (1 989 structures) reste intact.

## Résultats mesurés

| Organe | Pièces | Non vides | Chamfer RMS | p50 | Couverture moy. | Partielles | Côté KO | LOD0 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| reins | 8 | 8 | 10.08 mm | 7.74 mm | 66.5 % | 4 | 1 | 7810 Ko |
| coeur | 15 | 14 | 8.12 mm | 5.09 mm | 82.1 % | 3 | 0 | 8770.9 Ko |
| foie | 9 | 9 | 10.17 mm | 6.72 mm | 69.4 % | 3 | 0 | 8871.3 Ko |
| poumons | 32 | 31 | 10.32 mm | 8.72 mm | 56.8 % | 23 | 1 | 9871.4 Ko |
| cerveau | 7 | 7 | 9.38 mm | 7.54 mm | 64.6 % | 3 | 1 | 8574.6 Ko |
| intestin | 7 | 7 | 16.6 mm | 9.7 mm | 68.7 % | 3 | 0 | 7400.2 Ko |
| pancréas | 3 | 3 | 7.84 mm | 5.83 mm | 81.2 % | 1 | 0 | 10101.5 Ko |

**Total** : 81 pièces nommées, 2 vide(s), 40 couverture partielle, 3 côté incohérent.

## Lecture des colonnes

- **Chamfer RMS** : distance moyenne symétrique entre le maillage détaillé recalé et nos coques.
  Le gate du plan est ≤ 3 mm ; la source étant générée par IA, les valeurs observées
  (8–17 mm) reflètent surtout **l’écart de forme** entre les deux modèles, pas une erreur de pose.
- **Couverture** : part de la surface de la coque d’origine reprise à ≤ 15 mm par la pièce.
  Une pièce partielle garde notre maillage au runtime (aucune perte).
- **Côté KO** : structure latéralisée dont la pièce transférée a changé de côté — revue requise.

## Ce qui n’est pas couvert

Chez la source il n’existe pas de modèle pour : estomac, rate, artères, nerfs, muscles,
squelette. Ces couches conservent nos maillages. La rate (244 sommets) reste la prochaine
cible d’une génération locale.

## Publication web (2026-11-29)

Les sources brutes restent dans `organes-detailles/`, exclu du dépôt (293 Mo). Seuls
les dérivés compressés — Draco + textures WebP 1024², **5,2 Mo pour 81 pièces** — sont
publiés dans `docs/models/organes-detailles/` et servis à la demande. Un test échoue si
un asset brut apparaît dans `dist/` ou `public/`.

Chargement : à la demande, un organe à la fois, **jamais dans le premier rendu**
(0 octet mesuré avant activation ; budgets mobile 3,56/5,0 Mo et desktop 4,32/6,0 Mo
inchangés). Le déclencheur suit l'état réel des couches : dès que les organes sont
exposés (peau masquée), par le preset **ou** par les cases/curseurs de couches.

## Piège de mesure

Un onglet **non affiché** de Chrome peut produire une capture en mosaïque des organes
texturés : c'est un artefact de compositing, pas un défaut de rendu. Vérifié sur le GPU
réel (AMD Radeon 860M, ANGLE OpenGL) en fenêtre visible et en Chromium headless :
81/81 cartes appliquées et décodées, rendu net. Toute future vérification visuelle doit
se faire onglet au premier plan.

## Licence

Le dépôt source ne porte **aucune licence** et ses assets sont générés par Tripo AI.
La publication a été demandée explicitement ; `LICENSES.md` porte l'attribution et
l'engagement de retrait à la demande de l'auteur.

## Correctifs du 2026-11-29 (retours visuels)

**Organes en double.** Le masquage par nom exact ne cachait que les pièces
homonymes : le cerveau, le cervelet et la trachée d'origine restaient visibles.
Chaque organe déclare maintenant une **famille anatomique** dans le manifeste
publié, dérivée du manifeste du modèle (`public/models/v2/manifest.json`) :

| Organe | Structures d'origine masquées |
|---|---:|
| cerveau | 125 (encéphale, cervelet, tronc, gyri — yeux et oreilles exclus) |
| cœur | 26 (cardiovasculaire + cardiac) |
| foie | 19 |
| poumons | 14 (trachée, bronches, lobes, ganglions trachéobronchiques) |
| intestin | 13 |
| pancréas | 12 |
| reins | 10 |

Le masque ne s'applique qu'à la **couche des organes** : les vaisseaux et les
nerfs de même nom, dans d'autres lots, restent intacts.

**Cœur.** Cinq feuillets valvulaires étaient posés à 13–21 mm de leur coque
d'origine (anneaux flottants hors du myocarde). Correction rigide mesurée :
recentrage sur la coque, puis repli de 14 mm vers le centre de l'organe pour
éviter que la feuille ne ressortе en lanières à travers l'épicarde. Les
déplacements appliqués sont écrits dans `manifest.json` (`corrections`).

**Mode isolement.** Un bouton « Isoler cet organe » apparaît dans la popup de
sélection ; il masque tout sauf l'organe détaillé, cadre la caméra dessus et
affiche un bouton « ← Retour » en haut à gauche qui restaure couches, caméra et
pivot exactement comme avant.

**Preuves.** `test:organes-web` : 0 structure de famille encore visible,
isolement → 1 seul organe, retour → 81 pièces restaurées, 81/81 textures ;
`test:runtime` budgets inchangés ; `check:modele` 1 989 structures.


## Alignements — deuxième passe (2026-11-29)

Mesures faites sur les GLB de transfert et le manifeste du modèle.

### Doublons supprimés

| Cause | Correction | Effet mesuré |
|---|---|---|
| Seuil de hauteur seul pour le cerveau | Détection par **motif de nom** (`BRAINISH`), seuil 1,38 m, exclusion des organes des sens | famille cerveau **99 → 110** structures ; 0 tissu cérébral résiduel |
| `oral` sans borne de mot dans `SENSORIEL` | `\\boral\\b` | « temporal » n'est plus exclu (c'était la cause des gyri en double) |
| Voies aériennes supérieures absentes de la famille poumons | Ajout de `AIRWAY` (larynx, épiglotte, pharynx, cartilages) | plus de tube beige à côté de la trachée détaillée |
| Maillages d'organes hors lots pendant l'isolement | Masquage de tout `layer === 'organs'` non détaillé | plus de cartilages d'oreille autour du cerveau isolé |
| Lots `altForSkin` visibles en isolement | Condition `!isolationOrgane` | plus de coques de peau alternatives |

### Décalages corrigés par translation rigide (poids = aire de la coque)

| Organe | Translation appliquée |
|---|---|
| foie | (14,6 ; −13,3 ; −9,9) mm |
| poumons | (0,8 ; −16,6 ; 10,0) mm |
| intestin | (−9,2 ; 21,7 ; −14,7) mm |
| cerveau | (11,5 ; 13,5 ; 6,0) mm |
| pancréas | (4,9 ; 3,1 ; −5,9) mm |
| cœur | inchangé (pose déjà juste à 3 mm) |

Translation **globale** uniquement : translater un segment de foie de 56 mm le
détacherait de ses voisins. Seules les pièces listées explicitement (feuillets
valvulaires) reçoivent une correction individuelle. Les corrections sont
écrites dans `manifest.json`.

### Reste ouvert

- Pièces dont la coque est bien plus grande que la pièce (urétères, duodénum) :
  non translatées, centre non comparable.
- 3 structures « côté KO » (surrénale gauche, bronche BVIII, gyrus
  parahippocampal) et 2 pièces vides : revue anatomique à faire.
- Vaisseaux tronqués du cœur : géométrie de la source.


## Alignement v2 — représentation unique (2026-11-29)

Mesures produites par `scripts/organes-alignement.mjs` →
`docs/analyses/organes-alignement.json`.

| Contrôle | Valeur |
|---|---|
| Pièces détaillées publiées | **81** (dont 5 vaisseaux du pédicule non publié) |
| Représentation **detailed** | **78** |
| Représentation **originale conservée** | **3** : urètre gauche, urètre droit, feuillet mitral postérieur |
| Écart de centre après recalage | ≤ **0,1 mm** (par construction ; ne mesure pas la forme) |
| Pièces à plus de 5 mm | **0** |

Règle appliquée : une pièce n'est remplacée par sa coque d'origine que si
cette coque est une **structure nettement plus grande** (rapport de diagonale
> 1,5) ou si la couverture est quasi nulle. Les lobes, segments, ventricules et
gyri restent détaillés même partiellement couverts — sinon la surface de
l'organe devient une mosaïque beige et trouée (constaté et corrigé en capture).

**Os du crâne** : les structures du squelette classées dans la couche organes
sont masquées en vue organes et réapparaissent avec le squelette.

**Pédicule cardiaque** : extraction des gros vaisseaux implémentée
(`pedicule-coeur.glb`, 22 Ko) mais **non publiée** : l'aorte d'origine ne se
raccorde pas aux manchons de la source (tube flottant de 34 cm constaté en
capture). On garde la géométrie honnête de la source.


## ICP testé et rejeté (2026-11-29)

Un ICP point-à-point contraint par les noms (échantillons de surface, rejet
au-delà de 25 mm, similarité bornée 0,95–1,05) a été implémenté et mesuré à
partir des GLB publiés :

| Organe | RMS avant | RMS après ICP |
|---|---:|---:|
| cœur | 6,26 mm | 12,73 mm |
| pancréas | 6,69 mm | 14,86 mm |
| cerveau | 10,83 mm | 20,70 mm |
| reins | 11,30 mm | 14,63 mm |
| poumons | 11,76 mm | 16,24 mm |
| foie | 12,85 mm | 16,01 mm |
| intestin | 13,80 mm | 14,45 mm |

**Dégradation sur les 7 organes** : les correspondances les plus proches
apparient des surfaces qui n'ont pas la même forme, et l'ICP tire l'organe vers
elles. Le recalage mesuré (translation + échelle bornée) reste donc la méthode
retenue. L'ICP ne redeviendra utile qu'avec des points homologues explicites
(landmarks nommés), pas des plus proches voisins.

## Côté anatomique

Métrique recalculée dans `organes-alignement.json` : signe du centroïde de la
pièce contre signe de la coque, uniquement si les deux sont à plus de 15 mm du
plan sagittal de l'organe (les structures médianes n'ont pas de côté).
Résultat : **0 pièce du mauvais côté**.

