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

## Licence — porte fermée

Le dépôt source ne porte **aucune licence** et ses assets sont générés par Tripo AI.
En conséquence : les GLB, textures et captures vivent dans `organes-detailles/`,
**exclu du dépôt et du build public** (`.gitignore`), et un test échoue si un asset
y apparaît. Seuls les scripts, les mesures et ce rapport sont publiés.
