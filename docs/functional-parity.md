# Parité fonctionnelle avec Mealie web

État de l’inventaire : **19 octobre 2026**, instance cible **Mealie 3.17**.

**La parité native complète n’est pas atteinte.** L’app couvre les parcours quotidiens de recettes, planning et courses, mais certains outils de Mealie restent accessibles uniquement dans sa web app. La présence d’une fonction dans le code, un test automatisé et un essai Android avec relecture serveur sont trois preuves différentes. Aucun de ces éléments ne prouve à lui seul que tous les parcours fonctionnent sur Android et iOS.

Ce document décrit les capacités actuelles et leurs limites. Les choix d’interface récents, notamment l’absence des commentaires et l’emplacement des actions, prévalent sur les propositions initiales.

## Lecture des statuts

| Statut | Signification |
|---|---|
| **Natif** | Un parcours existe dans les écrans React Native. Sa validation est précisée séparément. |
| **Partiel** | Une partie du parcours est native ; les limites ou champs manquants sont explicités. |
| **Web seulement** | Pas de parcours natif équivalent identifié. Utiliser « Mealie complet » dans les réglages, avec les permissions du compte. L’accès web ne vaut pas parité native. |
| **Absence volontaire** | Comportement choisi volontairement ; ne pas le réintroduire comme une correction de parité. |
| **Non disponible** | Capacité non fournie par l’app ; aucun comportement équivalent n’est promis. |

Dans les colonnes de validation, **Android confirmé** désigne seulement le scénario précis rapporté pendant l’audit. **Historique** renvoie aux vérifications antérieures documentées. **Code / tests** ne remplace pas une validation sur appareil. **Non testé** signifie que cet audit n’établit pas de résultat de bout en bout.

## Connexion et session

| Capacité | Couverture dans l’app | Validation et limites |
|---|---|---|
| URL de serveur personnalisée, accès Mealie | Natif | Le client et les écrans de connexion existent. Variantes de sous-chemin, refus réseau et tous les formats d’URL non rejoués dans cet audit. |
| Connexion mot de passe / jeton API | Natif | Parcours présents ; renouvellement, expiration forcée et nouveau compte non testés dans cette passe. |
| Connexion interactive derrière Cloudflare | Natif avec navigateur intégré et transport authentifié | La session existante permet les lectures et écritures QA Android. Une nouvelle authentification, l’expiration Access et la reprise après révocation restent non testées ici. |
| Médias protégés | Natif | Images de recettes affichées lors des validations antérieures. Téléversement puis renouvellement du média non retestés ici. |
| OIDC et autres configurations de proxy | Partiel | Dépend du parcours navigateur et du serveur. Aucune généralisation à toutes les configurations à partir de la session actuelle. |
| Profil, serveur et foyer courants | Natif en lecture | Réglages affichés depuis la session. Pas d’éditeur natif des données du compte. |
| Déconnexion et stockage de session | Natif | Coordination et transport couverts par les tests existants. Déconnexion/reconnexion réelle non effectuée dans cette passe pour préserver la session de test. |
| Plusieurs comptes / instances simultanés | Non disponible comme gestion native de profils multiples | Pas de sélecteur natif de profils multiples. Changement d’identité et isolation complète des caches à vérifier séparément. |
| Web app complète | Natif comme point d’accès, contenu web | `SettingsScreen` ouvre le navigateur intégré quand disponible, sinon le navigateur externe. Les fonctions présentées dans ce navigateur restent des fonctions web. |

## Bibliothèque et recherche

| Capacité | Couverture dans l’app | Validation et limites |
|---|---|---|
| Accueil en grille de deux colonnes, autres listes de recettes | Natif | Historique Android : grille, images, texte agrandi et thèmes. La disposition choisie est conservée. |
| Recherche textuelle | Natif | Android confirmé : une recherche QA retourne les mêmes cinq résultats, y compris les correspondances approchées, que le web. Cela ne couvre pas toutes les recherches. |
| Tri, pagination et rafraîchissement | Natif | Protection contre les réponses périmées dans les tests de requêtes. Bibliothèque dépassant chaque limite de page non parcourue intégralement sur le serveur réel. |
| Filtres rapides par type | Natif | Utilisent les catégories et slugs du serveur ; leurs libellés connus sont traduits à l’affichage seulement. Historique Android du filtre de catégorie. |
| Filtres avancés catégories, tags, outils, aliments | Natif | Présents dans le code. Toutes les combinaisons, exclusions et permissions non testées de bout en bout. |
| Favoris personnels | Natif | Android confirmé sur la recette QA : ajout, maintien après rechargement, retrait. Action dans le menu de la recette et filtres associés. |
| Recette aléatoire | Natif | Parcours existant ; contraintes et absence de résultats non testées sur serveur dans cette passe. |
| Suggestions selon les ingrédients | Natif | Écran et contrat API présents. Pertinence et combinaisons réelles non testées dans cette passe. |

## Lecture d’une recette et cuisine

| Capacité | Couverture dans l’app | Validation et limites |
|---|---|---|
| Photo, nom, description, catégories, temps, rendement | Natif | Android confirmé : création et sauvegarde d’une description QA, relue dans le web. Historique de lecture des autres métadonnées. |
| Source originale et tags dans la fiche de lecture | Partiel | Pas de présentation native complète identifiée. Les tags existants sont sélectionnables dans l’éditeur, ce qui ne remplace pas leur affichage sur la fiche. |
| Ingrédients, unités, quantités, notes et sections | Natif | Android confirmé : ingrédient QA de 200 g. Les tests couvrent les lignes libres et structurées ; l’audit renforce la conservation des sections lors de l’édition. Tous les cas d’import ne sont pas validés sur appareil. |
| Ajustement des portions à la lecture | Natif, local | Android confirmé : passer de 1 à 2 portions affiche 400 g pour l’ingrédient QA de 200 g. Ce contrôle ne modifie pas les portions enregistrées de la recette. |
| Onglets Ingrédients / Ustensiles | Natif | Android confirmé : état vide pour une recette QA sans outil. Historique Android : vrais outils du serveur affichés. Aucune photo d’aliment ou d’ustensile inventée. |
| Cases à cocher des ingrédients | Natif, local | Historique Android et tests de présentation. Ne constituent pas une modification des courses ou de la recette serveur. |
| Instructions et titres de sections | Natif | Étape QA contenant une durée de 15 minutes sauvegardée et relue dans le web. Métadonnées des étapes préservées par le correctif d’édition. |
| Photos d’étapes et recettes imbriquées | Partiel | Pas de parcours natif complet établi pour tous les médias et références d’étapes. À vérifier avant de prétendre une lecture exhaustive des recettes complexes. |
| Notes de recette et nutrition | Natif en lecture | Présentes si fournies par le serveur. Tous les champs nutritionnels et valeurs absentes non vérifiés sur appareil. |
| Cuisine guidée | Natif, local | Historique Android : étapes précédentes/suivantes, progression, retour et fermeture. Entrée uniquement près des étapes conformément à la demande. |
| Minuteur intégré | Natif, un seul compte à rebours local | Historique Android : pause, reprise, fermeture du guide, retour d’arrière-plan, fin et confirmation avant de quitter. État et commandes uniquement près des étapes. |
| Alarme du minuteur, affichage hors de l’app | Natif, build compilé (pas Expo Go) | Notification locale à l’échéance, même app suspendue ou arrêtée ; Live Activity iOS (Dynamic Island, écran verrouillé) et Live Update Android (notification permanente, pastille Android 16+). Spécification : `docs/superpowers/specs/2026-12-04-cooking-live-activity-design.md`. Vérification appareil en cours. |
| Widgets d’écran d’accueil (prochain repas, repas du jour, calories) | Natif, build compilé (pas Expo Go) | iOS (écran d’accueil et verrouillé) et Android. Calories restant à prévoir = objectif − kcal Mealie des plats prévus aujourd’hui. Voir `docs/home-widgets.md`. Vérification appareil à faire. |
| Plusieurs minuteurs simultanés dans une même recette | Non disponible | Un minuteur par recette ouverte ; l’affichage système suit le plus récent. |
| Conservation de la progression après arrêt du processus | Minuteur seulement | Le minuteur (en cours, en pause, ou terminé depuis moins d’une heure) est mémorisé par serveur, compte et recette, puis restauré à la réouverture de la recette. L’étape et la liste cochée ne sont pas restaurées. |
| Commentaires | Absence volontaire | Retirés de la fiche volontairement. Les commentaires du serveur sont conservés et restent consultables dans le web. |
| Historique de cuisine / « J’ai cuisiné » | Web seulement | Pas de parcours natif identifié pour créer et consulter la chronologie complète. |

## Création, modification et partage

| Capacité | Couverture dans l’app | Validation et limites |
|---|---|---|
| Création manuelle d’une recette | Natif | Android confirmé : création d’une recette QA, puis édition et relecture indépendante dans le web. |
| Édition du nom, description, temps, rendement textuel | Natif | Sauvegarde QA de description confirmée ; autres champs non tous rejoués dans cette passe. |
| Édition des ingrédients, étapes, sections et notes | Natif | Correctif de conservation des objets imbriqués, identifiants, références et métadonnées. Tests de non-régression ; relecture réelle d’une recette complexe encore nécessaire. |
| Analyse structurée des ingrédients | Natif | Les choix dans la revue d’analyse ne créent plus implicitement d’alias serveur. Résultats périmés ignorés après annulation ; sections conservées après réorganisation/suppression. Tests ciblés, analyse réelle complète non testée ici. |
| Catégories et tags existants sur une recette | Natif | Sélection existante dans l’éditeur. Création, fusion et gestion du catalogue restent dans le web. |
| Portions numériques enregistrées, outils, nutrition, source, droits, verrouillage | Web seulement pour l’édition complète | Le rendement textuel éditable et le multiplicateur local ne remplacent pas ces champs du serveur. Le mobile doit les conserver lorsqu’il enregistre d’autres champs. |
| Import depuis une URL avec progression | Natif | Implémenté. Import lent, annulation, reprise après timeout et doublons non testés de bout en bout dans cette passe. |
| Import de photo par l’IA du serveur | Natif, selon configuration serveur | Présent ; disponibilité du fournisseur et comportement réel non testés ici. |
| Import HTML, JSON, ZIP et lots | Web seulement | Aucun parcours natif équivalent identifié. L’import depuis une URL saisie ne couvre pas ces usages. |
| Import via extension de partage système | Non disponible | Pas de réception native d’un partage depuis une autre app identifiée. |
| Téléversement photo de recette et pièce jointe | Natif | Actions du menu et transport multipart présents ; sélection et téléversement réels à valider dans le rapport QA. |
| Gestion complète des images d’étapes / suppression des pièces jointes | Web seulement | Pas de parcours natif complet identifié. |
| Duplication de recette | Web seulement | Pas d’action native de duplication identifiée. |
| Suppression de recette | Natif | Confirmation thématisée et annulation historiquement vérifiées. Essai de suppression effective réservé aux fixtures QA ; résultat et nettoyage à lire dans le rapport courant. |
| Note personnelle | Natif, partiel pour les demi-étoiles | Android confirmé : vote 4/5 persisté, retrait, moyenne rafraîchie immédiatement. Routes personnelles distinctes de la note agrégée ; absence en lecture peut retourner 404, retrait encodé par `rating: 0`. Le web autorise les demi-étoiles ; le contrôle natif propose les entiers. |
| Partage par lien, liste des liens et révocation | Natif | Création avec durée fixe de 30 jours. Un lien réellement ouvert sans session puis révoqué n’est pas établi par cet inventaire. |
| Réglage libre de l’expiration d’un lien | Web seulement | Pas de sélection native de toutes les options du serveur. |
| Export PDF d’une recette | Natif | Android confirmé : sauvegarde SAF, PDF de 40 264 octets relu et rendu inspecté, sélecteur de partage ouvert puis annulé. Correctifs : ingrédients structurés sans `display`, HTML/sections, octets Expo Print pour contourner la portée de son cache dans Expo Go. Réception du partage et iPhone non testés. Nutrition/outils/source ne sont pas tous inclus dans le PDF. |
| Exports de données, sauvegardes et opérations par lots | Web seulement | Le PDF individuel ne remplace pas l’export structuré des recettes ou du foyer. |
| Emplacement des actions | Absence volontaire des groupes d’actions dans le corps | Favori, édition, partage, PDF, photo, fichier et suppression restent dans le menu « … » en haut à droite, également dans l’en-tête fixe. |

## Livres de recettes

| Capacité | Couverture dans l’app | Validation et limites |
|---|---|---|
| Liste des livres et consultation de leur contenu | Natif | Code existant ; chargement de la collection sans ancien plafond fixe corrigé par l’audit. Gros catalogue réel non testé. |
| Créer, renommer, modifier description/visibilité, supprimer | Natif | Le renommage conserve maintenant le filtre et les métadonnées du livre au lieu de les effacer. Test de conservation ; cycle de mutations réel à confirmer. |
| Modifier le filtre enregistré d’un livre | Web seulement | L’app préserve le filtre existant lors d’une édition simple, mais ne propose pas son éditeur complet. |
| Réordonner les livres et régler toutes leurs options | Web seulement | Pas de parcours natif de gestion complète de l’ordre identifié. |

## Planning

| Capacité | Couverture dans l’app | Validation et limites |
|---|---|---|
| Vue hebdomadaire et navigation entre semaines | Natif | Les réponses périmées sont ignorées après changement de semaine ; tests de concurrence. Les collections ne sont plus limitées aux 100 premières entrées. |
| Repas quotidiens et collations facultatives | Natif après correctif #40 | Petit-déjeuner, déjeuner et dîner regroupent toutes leurs recettes, y compris desserts, boissons et accompagnements. Plusieurs collations peuvent être ajoutées. Les sept types serveur restent lisibles ; les anciennes entrées sans repas se rattachent explicitement par PUT. Aucune migration automatique. |
| Premier jour de semaine selon préférence serveur | Partiel | Semaine native commençant le lundi ; préférence serveur non intégralement reflétée. |
| Ajouter une recette, une note ou un repas aléatoire | Natif | Ajout QA au déjeuner du 19 octobre observé dans l’app ; relecture web indépendante à confirmer dans le rapport. Verrou synchrone contre double validation et annulation pendant écriture. |
| Ouvrir la recette planifiée | Natif après correctif | Navigation native depuis l’entrée du planning. Vérification de bout en bout à confirmer. |
| Supprimer une entrée de planning | Natif | Mutation et confirmation présentes ; cycle réel et nettoyage des fixtures à confirmer. |
| Modifier, déplacer ou copier une entrée existante | Web seulement | Pas de parcours natif complet identifié. |
| Portions propres au repas | Web seulement | Ne pas confondre avec le multiplicateur local de la fiche recette. |
| Règles de tirage aléatoire et gestion avancée | Web seulement | L’action aléatoire native ne remplace pas l’éditeur des règles du foyer. |
| Calendrier, export et abonnement | Web seulement | Pas de parcours natif identifié. |

## Courses

| Capacité | Couverture dans l’app | Validation et limites |
|---|---|---|
| Consulter, créer et supprimer plusieurs listes | Natif | Liste QA créée et identité relue dans le web. Suppression et nettoyage à confirmer ; ancien plafond de collection supprimé par l’audit. |
| Renommer une liste et modifier toutes ses options | Web seulement | Pas d’éditeur natif complet identifié. |
| Ajouter un article libre avec quantité | Natif | Android confirmé : `1,5` est enregistré comme 1½. Validation stricte des nombres positifs ; plus de troncature silencieuse en 1. |
| Cocher et décocher un article | Natif | Android confirmé sur article QA. Les modifications simultanées depuis deux clients ne sont pas validées. |
| Supprimer un article | Natif | Action existante. Annulation après suppression non disponible ; suppression réelle à confirmer dans le rapport QA. |
| Édition complète quantité/unité/aliment/note/label d’un article | Web seulement | Ajout libre et coche ne remplacent pas un éditeur complet de ligne structurée. |
| Grouper les articles par rayon/label | Natif | Les articles dont le label manque au catalogue restent désormais visibles. Tests synthétiques des labels connus, inconnus et absents. |
| Réordonner les rayons/articles, modifier les options de liste | Web seulement | Pas de gestion native complète identifiée. |
| Ajouter une recette et retirer sa contribution | Natif | Android confirmé sur fixtures QA : ajout puis retrait de la contribution de recette, avec conservation d’un article QA libre indépendant. Cela ne prouve pas tous les cas de fusion de notes/unités. |
| Ajouter plusieurs recettes / une semaine du planning | Natif | Les occurrences répétées d’une même recette dans le planning sont conservées après correctif ; tests. Les portions propres à chaque repas restent un écart. |
| Rechercher une recette à ajouter | Natif | Les réponses d’une recherche annulée ou remplacée sont ignorées ; erreur et nouvelle tentative présentes. Tests de concurrence. |
| Fusionner des listes | Natif | Parcours et tests existants. Fusion réelle de listes QA et vérification exhaustive de contributions non établies par cet inventaire. |
| Synchronisation concurrente et résolution des conflits | Partiel | Requêtes en ligne et rafraîchissements ; aucune preuve de résolution complète des conflits entre deux clients. |
| Écritures hors ligne et reprise après fermeture | Non disponible | Pas de file persistante de mutations avec résolution des conflits. |

## Réglages, organisation et administration

| Capacité | Couverture dans l’app | Validation et limites |
|---|---|---|
| Thème Système / Clair / Sombre | Natif, préférence persistée | Historique Android clair/sombre et texte agrandi ; tests de thème. Changement sans perte de session/navigation. |
| Langue et catégories traduites | Natif, préférence persistée | Français initial, interface FR/EN, repli anglais pour les nouvelles clés des autres langues. Les noms, identifiants et slugs serveur ne sont jamais traduits en écriture. |
| Unités originales / conversion métrique | Natif à l’affichage | Préférence existante ; toutes les unités serveur et leurs arrondis non vérifiés dans cette passe. |
| Dialogues, confirmations et menus de l’app | Natif, thématisé | Historique Android : annulation, retour système, menu, texte agrandi. Les demandes de permission, fichiers/photos et partage système restent des services de la plateforme. |
| Lecteurs d’écran, tablette, paysage et iPhone physique | Partiel / non testé intégralement | Libellés accessibles et adaptation présents, mais pas de validation matérielle complète. Un export iOS réussi ne constitue pas un test iPhone. |
| Lecture hors ligne persistante | Non disponible comme garantie | Le cache courant est en mémoire ; ne pas promettre une bibliothèque complète consultable après arrêt du processus. |
| Gestion aliments, unités, labels, tags, catégories et outils | Web seulement pour la gestion complète | Recherche/sélection de références existantes dans certains formulaires ; pas de CRUD/fusion natif exhaustif. |
| Foyers, membres, invitations, groupes et utilisateurs | Web seulement | Le profil en lecture ne remplace pas ces outils. Cloisonnement entre comptes et matrice de droits non testés dans cet audit. |
| Intégrations, webhooks, actions recette et notifications | Web seulement | Aucune configuration ou exécution exhaustive native. |
| Sauvegardes, restaurations, migrations et maintenance | Web seulement | Aucune opération d’administration destructive exécutée pendant la recette fonctionnelle. |

## Correctifs révélés par l’audit

Ces éléments sont des défauts corrigés dans le code de l’audit, à distinguer des fonctions encore absentes. La validation finale, notamment sur appareil, appartient au rapport QA de l’issue #17.

| Défaut observé avant correction | Correction / couverture de test |
|---|---|
| Enregistrer une recette pouvait réduire ses ingrédients/étapes/notes à quelques champs et perdre des références ou métadonnées. | Conservation des objets imbriqués et modification des seuls champs édités ; `recipeEditPreservation.test.ts`. |
| Une analyse d’ingrédients annulée pouvait modifier les alias globaux ; une ancienne réponse pouvait remplacer une nouvelle analyse. | Pas d’écriture implicite d’alias dans la revue ; invalidation des réponses périmées et conservation des sections. |
| Un PDF pouvait omettre un ingrédient structuré sans texte `display`. | Formatage de secours et échappement HTML ; `recipePdf.test.ts`. |
| Notes personnelles et agrégat de recette confondus, cas d’absence/retrait Mealie 3.17 à traiter. | Routes personnelles et tests dédiés ; contrôle réel en cours dans le rapport QA. |
| Plafonds fixes tronquant certaines collections. | Récupération complète des collections concernées ; `apiCollectionParity.test.ts`. Charge d’un très grand foyer non mesurée. |
| Trois types de repas valides faisaient échouer la validation d’un planning. | Sept types partagés entre schéma, types et interface ; `mealPlan.test.ts`. |
| Une réponse tardive d’une autre semaine remplaçait la semaine courante. | Garde de génération et de plage courante ; tests de réponses dans le désordre. |
| Double validation de création planning possible avant le rerendu. | Verrou synchrone pendant l’opération. |
| Renommer un livre effaçait son filtre enregistré. | Préservation du livre complet ; `cookbookEditing.test.ts`. |
| La quantité française `1,5` devenait 1. | Analyse décimale stricte ; `shoppingPresentation.test.ts` et vérification Android sur fixture QA. |
| Articles de courses invisibles lorsque leur label n’était pas chargé. | Groupe de secours sans perte d’article ; `shoppingPresentation.test.ts`. |
| Ancienne recherche de recette pouvant écraser la recherche courante des courses. | Invalidation et nettoyage ; `shoppingSearch.test.ts`. |
| Une même recette planifiée plusieurs fois n’était ajoutée qu’une fois aux courses. | Conservation des occurrences ; `mealPlanShoppingOccurrences.test.ts`. |

## Priorités pour fermer les écarts

1. **Achever la preuve de fiabilité des fonctions existantes** : notes personnelles, édition sans perte d’une recette complexe, partage/révocation, fichiers/PDF, livres et nettoyage des fixtures. Rejouer les changements de compte, renouvellements Cloudflare, erreurs réseau et doubles actions ; vérifier sur iPhone physique.
2. **Compléter les gestes quotidiens natifs** : édition/déplacement/copie du planning, portions par repas, renommage des listes et édition complète des articles, historique de cuisine, duplication et métadonnées de recette manquantes.
3. **Compléter l’organisation** : filtres/ordre des livres et catalogues de tags, catégories, outils, aliments, unités et labels. Chaque ajout doit préserver les champs que le mobile ne sait pas encore éditer.
4. **Traiter séparément le hors ligne et les capacités système** : cache persistant, mutations différées, conflits, import par partage, notifications de minuteur et reprise après arrêt. Ce sont des fonctions à concevoir et vérifier, pas des propriétés déjà acquises d’Expo Go.

Les outils d’administration peuvent rester dans « Mealie complet » si ce périmètre est accepté explicitement. Les commentaires restent volontairement absents de la fiche native. Aucune de ces limites ne doit être masquée par une mention globale « rien ne manque ».

## Sources internes et portée des preuves

- Inventaire du code : `src/screens`, `src/hooks`, `src/lib/mealieApi.ts`, `src/lib/mealieSchemas.ts`, `src/types/index.ts` et tests associés.
- Contrat de référence : schéma de l’instance Mealie 3.17 consulté pendant l’audit. Les fixtures sont synthétiques ; les identifiants, captures privées et réponses authentifiées ne sont pas publiés ici.
- Une opération ou une plateforme non documentée comme testée reste non vérifiée.


## Planning par repas (issue #40)

Le planning et le choix depuis une recette proposent les mêmes quatre destinations : petit-déjeuner, déjeuner, dîner et collation. Les trois repas sont toujours visibles ; le groupe des collations apparaît seulement s’il en contient. Chaque ajout crée une occurrence distincte et les courses conservent ces occurrences. Le choix d’un repas ne modifie aucune catégorie de recette.

Les anciens `side`, `drink`, `dessert` restent visibles sous « À rattacher à un repas ». Une action explicite change uniquement leur type de destination, en conservant date, identifiants, recette, titre et texte. Annuler le choix ne produit aucune écriture. Le [contrat Mealie 3.17](https://github.com/mealie-recipes/mealie/blob/v3.17.0/mealie/schema/meal_plan/new_meal.py) ne contient pas de repas parent permettant de deviner leur rattachement. Les essais sur appareil sont consignés dans l’issue ; l’export iOS ne vaut pas essai sur iPhone.
