# Nutrition par personne

## Valeurs Mealie et estimation (6 novembre 2026)

La fiche recette affiche uniquement les valeurs **par portion enregistrées dans Mealie** (champs `calories`, `proteinContent`, `carbohydrateContent`, `fatContent`, `fiberContent`, `sugarContent`, `sodiumContent`). La section est absente tant qu’aucune valeur n’est renseignée, et les portions affichées ne la recalculent pas. Un nombre seul reçoit son unité (kcal, g, mg) ; un texte importé (« 330 kcal ») est affiché tel quel.

« Modifier la recette » propose ces sept champs. Un champ modifié doit être un nombre (virgule acceptée, enregistrée avec un point) ; un champ laissé intact garde son texte d’origine, et les autres champs nutrition de Mealie (lipides saturés, cholestérol…) sont conservés. Un champ vidé est effacé à l’enregistrement.

L’estimation locale décrite ci-dessous n’est plus affichée sur la fiche. Elle reste disponible dans « Modifier la recette », repliée, pour une recette qui déclare son nombre de portions : elle est calculée sur les ingrédients enregistrés, garde la revue et les corrections locales, et le bouton « Utiliser ces valeurs » recopie dans les champs les nutriments connus (arrondis, seuils arrondis vers le haut, inconnus laissés vides). Rien n’est écrit dans Mealie avant « Enregistrer ».

## Planning détaillé (3 décembre 2026)

En vue détaillée, le planning affiche sous chaque plat ses calories, protéines, glucides et lipides **par portion, tels qu’enregistrés dans Mealie**. Rien ne s’affiche pour un plat sans valeur ; l’estimation Ciqual n’apparaît pas ; rien n’est recalculé ni écrit dans Mealie. La vue compacte reste inchangée et ne charge rien.

- Les entrées du planning (`GET /api/households/mealplans`) ne renvoient qu’un résumé de recette sans `nutrition`. La vue détaillée lit donc chaque recette planifiée (`GET /api/recipes/{slug}`), une seule fois par version (`id` + `updatedAt`) tant que l’écran reste monté, quatre lectures au plus en parallèle. Une recette modifiée sur le serveur est relue après le rafraîchissement du planning ; une lecture échouée est retentée au rafraîchissement suivant ; une réponse arrivée après la fermeture de l’écran est ignorée.
- Un nombre seul, ou suivi de l’unité du champ (`kcal`, `calories`, `g`…), compte comme valeur. Tout autre texte (kJ, mg, plage, phrase) est affiché tel quel mais n’entre pas dans un total.
- Le **total du jour** additionne une portion de chaque plat du jour (un plat planifié deux fois compte deux fois). Il n’apparaît qu’à partir de deux plats, une fois toutes les recettes du jour lues. Si un plat n’a pas ses quatre valeurs (note sans recette, recette vide, texte libre, lecture échouée), le total est annoncé **partiel** avec le nombre de plats concernés, et chaque somme incomplète est précédée de « ≥ » (« au moins » pour les lecteurs d’écran). Un nutriment qu’aucun plat ne renseigne est absent, jamais zéro. Pas de total par repas : un repas compte le plus souvent un seul plat.

## Estimation locale (Ciqual)

Demande approuvée dans l’issue #21. Seules les valeurs **par personne** sont affichées. Le changement du nombre de personnes continue d’adapter les ingrédients comme auparavant : multiplier toutes les quantités et les portions par deux laisse les valeurs par personne identiques.

## Données et calcul

- Base embarquée : **Anses, Ciqual 2020**, 3 185 aliments, sept nutriments par 100 g de partie comestible. [Source officielle et téléchargement](https://www.data.gouv.fr/datasets/table-de-composition-nutritionnelle-des-aliments-ciqual-2020), [Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/). Cette version est figée pour rendre le calcul reproductible; elle ne prétend pas être la dernière publication Ciqual.
- `src/data/ciqual.json` conserve les identifiants, noms français/anglais, version, URL, licence et SHA-256 de l’archive. `python scripts/import-ciqual.py <archive.zip>` reproduit le fichier à partir de l’archive officielle. L’import corrige uniquement les caractères XML `<` et `&` non échappés et sélectionne les champs; il ne modifie pas les valeurs de composition.
- Énergie : constituant 328 en kcal; protéines 25000, glucides 31000, lipides 40000, fibres 34100, sucres 32000 en g; sodium 10110 en mg. Les teneurs inconnues et traces restent `null`. Un seuil `< x` est conservé comme borne supérieure, jamais assimilé à zéro; l’affichage `≤` est arrondi vers le haut.
- Pour les aliments simples du jeu de correspondances revu, si l’énergie manque et que protéines/glucides/lipides/fibres sont connus, estimation `4P + 4G + 9L + 2F`. Facteurs de l’[annexe XIV du règlement UE 1169/2011](https://eur-lex.europa.eu/eli/reg/2011/1169/oj/eng). Cette estimation simplifiée ne tient pas compte des acides organiques ni des pertes de cuisson et est annoncée dans l’interface. Elle n’est pas appliquée à tous les plats composés, alcools ou produits de la base.
- Calcul sans arrondi intermédiaire : `somme(teneur pour 100 g × masse de base / 100 × facteur de quantités) / personnes affichées`. Un rendement en bocaux n’est pas un nombre de personnes : sans `recipeServings` positif, aucune valeur par personne n’est fabriquée.

## Correspondances et conversions

Les alias nutritionnels sont indépendants des photos. Correspondances exactes après normalisation de casse/accents/apostrophes; pas de rapprochement flou. Le nom complet Ciqual retenu est visible dans « Vérifier les ingrédients ». Les variantes crues/cuites ont des identifiants différents; les mentions de cuisson séparées dans une note ne sont pas ignorées. Les aliments ambigus comme les pois chiches sans état sec/cuit nécessitent une sélection.

Masses : g, kg, mg, oz, lb. Volumes : ml, cl, dl, l, cuillères métriques 5/15 ml et mesures US explicites. Un volume nécessite une densité connue; une tasse de riz n’est pas assimilée à une tasse d’eau. Les boîtes, pincées, unités inconnues et quantités absentes sont à préciser. Les lignes libres simples acceptent décimales françaises, fractions et unités; les plages restent non calculées.

Les poids suivants sont des **conventions culinaires approximatives de l’app**, pas des mesures fournies par Ciqual : œuf 50 g, citron 60 g, oignon 100 g, carotte 80 g, tomate 120 g, banane 120 g, pomme 150 g, gousse d’ail 3 g de partie comestible. Densités approximatives : huile d’olive 0,91 g/ml, lait entier 1,03, jus de citron 1,03, miel 1,42. Le signe `≈` indique ces masses dans la revue; l’utilisateur peut les remplacer par une pesée.

## Complétude et corrections

Un ingrédient non résolu ne vaut pas zéro : la section annonce « Estimation partielle », son décompte et la possibilité de compléter. Les chiffres éventuels ne représentent alors que les ingrédients reconnus. Si un nutriment manque pour l’un des ingrédients reconnus, son résultat est `—`, même si les autres le renseignent.

La revue permet de rechercher parmi les 3 185 aliments et d’indiquer une masse comestible **pour la recette de base**, avant adaptation des portions. La correction est limitée au calcul nutritionnel; elle ne change pas la liste d’ingrédients. Annuler ne sauvegarde rien; rétablir retire la correction. Les corrections sont enregistrées localement après validation, avec une clé par serveur/compte/recette et une empreinte exacte des ingrédients. Toute modification de la recette invalide l’ancien jeu de corrections.

Les données Mealie existantes restent inchangées. Aucune estimation n’est envoyée au serveur, aucun appel API externe ni clé n’est nécessaire. Les valeurs Mealie dont la base par portion est inconnue ne sont pas mélangées avec le calcul.

## Objectifs par jour

Réglages → Objectifs nutritionnels enregistre, sur ce téléphone uniquement et par serveur/compte, un objectif et des valeurs journalières facultatives pour l’énergie, les protéines, les glucides et les lipides. Rien n’est envoyé à Mealie, qui n’a pas de champ pour cela.

L’objectif décide comment chaque total du jour est jugé :

| Objectif | Calories | Protéines | Glucides | Lipides |
|---|---|---|---|---|
| Maintien | cible ±10 % | cible ±10 % | cible ±10 % | cible ±10 % |
| Perte de poids | maximum (+5 %) | minimum (−5 %) | cible ±10 % | cible ±10 % |
| Sèche | maximum (+5 %) | minimum (−5 %) | maximum (+5 %) | maximum (+5 %) |
| Prise de masse | minimum (−5 %) | minimum (−5 %) | cible ±10 % | cible ±10 % |

- La vue détaillée du planning affiche `somme / objectif`, une barre jusqu’à 120 % de l’objectif et un statut écrit (atteint, en dessous, au-dessus, incomplet). Avec des objectifs, un seul plat forme déjà un total du jour.
- Une somme partielle est un minimum : elle peut prouver un maximum dépassé ou un minimum atteint, jamais qu’une cible ou un plafond est respecté ; sinon le statut est *incomplet*.
- La semaine aléatoire peut s’équilibrer selon les objectifs. Elle lit alors une fois par version les valeurs Mealie des recettes candidates (cache partagé), ne tire que les recettes qui déclarent chaque valeur visée (un repas sans aucune garde son tirage habituel), compte ce que la journée contient déjà et garde la plus proche de plusieurs combinaisons tirées au hasard par jour. Rien n’est écrit avant la confirmation explicite.

### Profil et calcul des objectifs

Comme MacroFactor, Yazio ou MyFitnessPal, la première configuration est guidée : objectif, profil (sexe, année de naissance, taille, poids), activité, cible (poids visé et rythme, pour la perte de poids et la sèche), puis le résultat. Ensuite, la même page regroupe ces sections pour ajuster. L’entrée se trouve dans le profil, au-dessus de « Personnel ».

- Dépense : métabolisme de base Mifflin-St Jeor × facteur d’activité (1,2 / 1,375 / 1,55 / 1,725 / 1,9).
- Rythme de perte : 0,25 %, 0,5 % (recommandé), 0,75 % ou 1 % (maximum) du poids par semaine ; de prise de masse : 0,1 %, 0,25 % (recommandé) ou 0,5 % (débutants), car seule une partie d’un surplus devient du muscle. Environ 7 700 kcal par kilo dans les deux sens. La durée suit une variation en pourcentage du poids courant ; la date estimée part du jour de l’enregistrement. Le poids visé est inférieur au poids actuel pour la perte et la sèche, supérieur pour la prise de masse.
- Plancher : jamais moins que le métabolisme de base ni 1 200 kcal (femme) / 1 500 kcal (homme) ; un avertissement signale que la perte sera alors plus lente.
- Macros : protéines 1,6 / 1,8 / 2,2 / 1,8 g par kilo (maintien / perte / sèche / prise de masse), lipides 30 / 30 / 25 / 25 % de l’énergie, glucides pour le reste. Le plancher d’énergie ne concerne que la perte et la sèche.
- Ces valeurs sont des estimations modifiables (« Ajuster les valeurs moi-même ») et ne remplacent pas un avis médical. Le profil reste sur le téléphone. Elles ne touchent jamais les valeurs nutritionnelles des recettes, qui restent celles de Mealie.

### Suivi du poids

Profil → Suivi du poids enregistre les pesées sur ce téléphone, par serveur/compte, une par jour (une nouvelle pesée le même jour la remplace ; jusqu’à 60 jours en arrière). Rien n’est envoyé à Mealie.

- Tendance : moyenne mobile exponentielle qui comble 10 % de l’écart par jour (davantage après plusieurs jours sans pesée), pour lisser l’eau et les repas.
- Rythme réel : variation de la tendance sur les deux dernières semaines (au moins une), ramenée à la semaine. Progression : part du chemin entre la première pesée et le poids visé. Date d’arrivée estimée au rythme réel, seulement si la tendance va vers la cible.
- Graphique sur 30 jours, 90 jours ou tout : points des pesées, courbe de tendance, ligne pointillée du poids visé quand elle est dans l’échelle. Historique avec écart à la pesée précédente et suppression confirmée.
- Une pesée la plus récente met à jour le poids du profil (avec la tendance) ; en mode calculé, les calories et macros du jour sont recalculées et la date d’arrivée repart d’aujourd’hui. Une pesée antidatée ou des valeurs saisies à la main ne changent pas les objectifs.
