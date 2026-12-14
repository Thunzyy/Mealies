# Widgets d’écran d’accueil

Trois widgets, sur iOS et Android, montrent le planning sans ouvrir l’app. Ils n’existent pas dans Expo Go : il faut l’app compilée.

| Widget | iOS | Android | Contenu |
| --- | --- | --- | --- |
| Prochain repas | petit, écran verrouillé (rectangulaire, en ligne) | 2 × 2, redimensionnable | repas, heure, plats, kcal si chaque plat les déclare |
| Repas du jour | moyen, grand | 4 × 2, redimensionnable | repas du jour dans l’ordre du planning, le prochain marqué par une icône et du gras ; calories restant à prévoir |
| Calories | petit, écran verrouillé (jauge circulaire, rectangulaire) | 2 × 2, redimensionnable | kcal restant à prévoir, prévu / objectif, barre de progression |

## Règles

- **Prochain repas** : le premier repas principal (petit-déjeuner, déjeuner, dîner) planifié dont l’heure + 60 min n’est pas passée, aujourd’hui puis demain (préfixé « Demain »). Les heures sont celles des réglages de rappel, jour par jour. Collations et anciens plats (accompagnement, dessert, boisson) apparaissent dans « Repas du jour » sans heure et ne deviennent pas « prochain repas ».
- **Calories restant à prévoir** = objectif kcal quotidien − somme des kcal par portion enregistrées dans Mealie pour chaque plat prévu aujourd’hui. Rien n’est supposé mangé. Un plat sans kcal (note, recette sans valeur, lecture impossible) n’est jamais compté zéro : le reste devient un maximum (« Jusqu’à … ») et le nombre de plats sans kcal est affiché. Un dépassement reste prouvé même avec une somme partielle ; il porte une icône d’alerte en plus de la couleur. Sans objectif kcal, le widget l’indique.
- **Données** : l’app prépare et traduit tout (`src/lib/homeWidgets.ts`) ; les widgets ne contactent jamais Mealie et n’écrivent rien. Elle lit le planning d’aujourd’hui et de demain et envoie une chronologie : maintenant, chaque changement de prochain repas, minuit, puis un état « Ouvrez l’app pour actualiser » au-delà de demain.
- **Mise à jour** : au démarrage connecté, au retour au premier plan, après une écriture du planning, un enregistrement d’objectifs ou d’heures de repas, et au changement de langue. Un échec de lecture garde l’affichage précédent. La déconnexion affiche un état neutre.
- Toucher un widget ouvre l’app.

## Implémentation

- iOS : `expo-widgets` (`createWidget`), mêmes extension et App Group que la Live Activity (`docs/ios-live-activity-setup.md`), layouts SwiftUI dans `src/widgets/` soumis aux règles de la directive `'widget'` (arguments et Expo UI uniquement). Symboles SF, Lucide ne pouvant pas s’afficher dans WidgetKit. Noms déclarés dans `app.json`.
- Android : module natif `modules/meal-widgets` (AppWidgetProvider + RemoteViews), icônes Lucide en vector drawables, palette en `values` / `values-night`. La chronologie est stockée dans les SharedPreferences ; une alarme inexacte redessine à l’entrée suivante, et `updatePeriodMillis` (1 h) sert de filet après un redémarrage.
