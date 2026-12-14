# Catégories et choix des repas

Les catégories Mealie déterminent les recettes proposées pour chaque repas. Les tags restent des critères secondaires (budget, protéines, batch cooking…) et ne remplacent pas une catégorie de repas.

| Destination | Catégories reconnues |
| --- | --- |
| Petit-déjeuner | Breakfast, Petit Déjeuner / petit-dejeuner |
| Déjeuner | Lunch, Déjeuner / dejeuner |
| Dîner | Dinner, Dîner / diner |

Les noms reconnus ou leurs slugs exacts servent à la correspondance. Accents, espaces et tirets simples sont normalisés pour cette comparaison uniquement. Les noms, slugs et identifiants Mealie sont conservés. Une recette portant plusieurs catégories de repas convient à chaque destination correspondante. Aucun classement ne se déduit du titre ou des ingrédients.

Le tirage individuel et le tirage hebdomadaire prennent uniquement les recettes de la catégorie du repas. Chaque type conserve son propre cycle de variété ; les doublons entre types sont évités tant que des recettes éligibles différentes restent disponibles. Un type sans recette éligible est signalé et reste sans proposition ; il ne reçoit jamais une recette d’une autre catégorie.

La recherche manuelle et le remplacement d’un repas appliquent le même classement. Toutes les pages de résultats sont lues avant filtrage ; ouvrir un ajout affiche les recettes compatibles sans imposer de saisir une recherche. Les retours tardifs après fermeture ou changement de destination sont ignorés. La planification depuis une fiche limite aussi les destinations principales proposées.

Les collations restent facultatives et librement choisies. Les recettes classées uniquement accompagnement, dessert ou boisson peuvent toujours être ajoutées explicitement au déjeuner ou au dîner ; elles ne sont pas tirées comme plat principal et ne deviennent pas automatiquement des petits-déjeuners. Une catégorie principale explicite prévaut sur un tel classement secondaire.

Une recette sans catégorie de repas reconnue n’entre pas dans les tirages. Pour l’y inclure, modifier ses catégories dans Mealie. L’app ne recatégorise aucune recette et ne déplace aucun repas existant. Les anciennes entrées de planning et leur rattachement explicite restent inchangés.

Implémentation : `mealRecipeEligibility.ts` partage les règles ; `mealRecipeChoices.ts` charge les choix ; `randomWeekPlan.ts`, `RandomWeekDialog`, `MealPlanScreen` et `RecipePlanDialog` les appliquent. Les confirmations et gardes contre les doubles écritures sont conservées.

Référence : [organisation des recettes et règles du planning Mealie](https://mealie.io/documentation/getting-started/features/).
