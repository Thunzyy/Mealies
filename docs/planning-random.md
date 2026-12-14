# Ajout aléatoire au planning

Dans Planning, ouvrir Ajouter sur un repas ou une collation, puis choisir Aléatoire. Tirer une recette affiche une proposition issue de la bibliothèque Mealie. Relancer le tirage refait la demande ; la même recette peut être proposée à nouveau. Ajouter cette recette est la seule action qui écrit au planning, à la date et au repas affichés.

L'ouverture, le changement de mode, le tirage et l'annulation n'écrivent rien. Annuler ou changer de mode invalide les tirages en cours. Les doubles pressions sont gardées pendant le tirage et l'ajout ; une erreur permet une nouvelle tentative explicite. Recette et Note gardent leurs parcours existants, et les sept types serveur/anciennes affectations restent intacts.

Le mode est disponible en vues compacte et développée, FR/EN (autres langues : fallback anglais). Il remplace l'ancien bouton Surprends-moi qui ajoutait immédiatement. Aucun remplissage automatique de semaine ni remplacement de repas existant n'est effectué.

Validation : tests/mealPlanScreen.test.ts couvre prévisualisation sans écriture, retirage, destination, confirmation unique, annulation, réponse périmée, liste vide et erreur ; tests/mealPlan.test.ts couvre le verrou partagé des écritures. Smoke Android : ouvrir, tirer puis annuler ; ajout réel vérifié avec API synthétique dans les tests.


## Semaine entière

Planning > Semaine aléatoire > Proposer la semaine affiche les petits-déjeuners, déjeuners et dîners libres du lundi au dimanche de la semaine affichée (21 au maximum). Le tirage parcourt la bibliothèque entière, conserve les notes et recettes existantes, ne réaffecte aucun ancien accompagnement/dessert/boisson et ne crée aucune collation. Les recettes sont tirées sans répétition jusqu'à épuisement de la bibliothèque, puis réutilisées si nécessaire.

La semaine est figée à l'ouverture de la fenêtre ; relancer recalcule les propositions en relisant le planning. Ajouter les repas proposés confirme une fois le lot. Un nouveau GET préserve les repas ajoutés depuis l'aperçu. Les POST sont séquentiels : à la première erreur, le lot s'arrête, les succès restent enregistrés, la fenêtre indique le nombre confirmé et aucune nouvelle tentative n'est automatique. Fermer puis vérifier le planning avant tout nouveau tirage. L'API ne fournit pas de transaction atomique pour ces ajouts ; un autre client pourrait modifier le planning après la dernière lecture.

Les tests randomWeekPlan vérifient 21 destinations, dates civiles/DST, petites bibliothèques, notes et catégories historiques préservées, occupation récente, ordre des écritures, arrêt partiel et interruption après démontage.


### Choisir les repas de la semaine

Le bouton Semaine aléatoire se trouve sous le ruban des jours. Toute la semaine sélectionne les 21 repas par défaut. Personnaliser permet d'activer séparément petit-déjeuner, déjeuner et dîner pour chaque jour ; un repas exclu n'entre ni dans le tirage ni dans les écritures. La sélection reste locale à cette fenêtre. Revenir à Toute la semaine ignore les exclusions ; les repas existants restent protégés dans les deux modes.

Toute modification invalide l'aperçu : Générer doit être utilisé à nouveau avant Ajouter. Si aucun repas n'est choisi, Générer est désactivé. Modifier rouvre les choix et conserve les exclusions personnalisées. Le bouton de génération reste accessible en bas pendant le choix des jours. L'interface affiche les noms des jours, des sélecteurs sans icônes et leur surbrillance ; les états accessibles sélectionnés et les dates complètes des libellés accessibles sont conservés.
