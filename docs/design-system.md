# Composants et icônes

Décision prise le 18 octobre 2026.

## Fondation retenue

| Usage | Choix installé | Point d’entrée dans l’app |
| --- | --- | --- |
| Icônes | `lucide-react-native` 1.59.0 | `AppIcon`, noms sémantiques finis et imports explicites |
| Composants mobiles | `heroui-native` 1.0.10 | Imports par composant, fournisseur dans `App.tsx` |
| Styles de la bibliothèque | Uniwind 1.12.2 / Tailwind 4.3.3 | `global.css`, `metro.config.js`, types générés Uniwind |
| Variantes | tailwind-variants 3.3.1 / tailwind-merge 3.7.0 | Dépendances de HeroUI, pas un second kit |
| Modules Expo Go | SVG 15.15.4, Reanimated 4.5.1, Worklets 0.10.1 | Versions sélectionnées par Expo SDK 57 |

Les [imports Lucide](https://lucide.dev/guide/react-native/getting-started) rendent des SVG natifs. Les icônes usuelles mesurent 20–24 points avec un trait de 2 ; seul le cœur ou l’étoile reçoit un remplissage sémantique. Les onglets associent fond sélectionné, texte renforcé et épaisseur du trait. Les anciennes polices Ionicons et la dépendance directe `@expo/vector-icons` sont retirées.

Les [composants HeroUI Native](https://heroui.com/en/docs/native/getting-started/quick-start) sont installés dans le projet existant. Aucun starter ne remplace l’application. Les composants web shadcn/ui, Mantine et MUI restent hors de cette app Android/iOS. Les alternatives du document utilisateur sont conservées dans le vault comme choix conditionnels pour d’autres besoins.

## Boutons et textes sobres

Un bouton avec libellé ne porte pas d’icône qui répète ou décore le mot : pas de coche sur Enregistrer, Valider ou Terminer, pas de chevron ni de flèche sur Continuer, Suivant ou Précédent, pas de `plus` sur Ajouter ou Nouveau. La coche marque seulement un état sélectionné ; les boutons icône seule (`compact`), le chevron de déroulement d’une ligne et le chevron retour de l’en-tête restent. Une icône retenue est le pictogramme Lucide le plus précis (`paperclip`, `utensils`, `share`). L’écran ne porte ni avertissement, ni explication de stockage ou de calcul, ni mention démo ou test : ces garanties vivent dans les tests et dans `docs/`. `tests/leanUi.test.ts` vérifie les boutons et les fichiers de langue.

## Réutilisation réelle

- `ActionButton` compose **Button** et **Button.Label**, avec Lucide, chargement, désactivation, sélection et état `expanded` des menus. La hauteur reste automatique avec un minimum de 48 pour les grandes polices. Les tons partagés sont `default`, `danger` et `warning` ; l’avertissement conserve au moins 5,23:1 pour les paires testées dans les deux thèmes.
- `SearchField` compose **Input**, Lucide et l’effacement accessible, en conservant les props/ref de saisie. Il est partagé par les recherches de recettes, planning et sélecteurs.
- `AppCard` compose **Card**, conserve les props de View, les mesures et la ref, et n’ajoute aucune marge d’écran implicite. `default` utilise un padding de 16, `inset` 12, `flat` retire la profondeur. `grouped` conserve rayon/bordure/profondeur mais délègue son padding aux lignes et découpe leur contenu ; ne pas doubler le padding.
- `RecipeCard` partage cette enveloppe avec quatre variantes : `grid`, `row` par défaut, `compact` et `expanded`. Tous les titres restent complets ; le favori indépendant mesure 48 points. Le `footer` optionnel reçoit les informations contextuelles des suggestions.
- `RecipeTypeFilter` réutilise **ActionButton** dans un ruban horizontal dont la hauteur ne rétrécit pas face à la liste. Les catégories sélectionnées conservent leur fond et leur bordure accentués, sans coche ; les filtres avancés et rapides partagent le même état.
- `FormField` compose **TextField**, **Label.Text** et **Input** pour les noms et descriptions. Les valeurs, validations et services Mealie restent ceux des écrans existants.
- `FormDialog` utilise **Dialog**, son portail, son fond et son titre. Il conserve une fermeture explicite, le retour Android, le clavier, le défilement et les zones sûres. Le formulaire ne peut pas être fermé pendant son enregistrement.
- `AppAlert` présente les confirmations, choix et messages avec les couleurs de l’app et les boutons HeroUI partagés. `AppModal` fournit un hôte dans chaque fenêtre native : un message ouvert depuis une visionneuse ou un choix de liste doit rester au-dessus de cette fenêtre. Les fermetures ne peuvent déclencher que l’annulation ; seul un choix explicite exécute l’action correspondante.
- Les formulaires Livres et Courses utilisent ces composants. Le réglage « public » d’un livre utilise **Checkbox** avec indicateur Lucide.
- Les glyphes des parcours existants — accueil, connexion, photos, mode cuisine, tri, filtres, planning, courses, notes et aide — sont harmonisés avec **AppIcon**. Les onze traductions conservent leurs clés et interpolations ; les guides citent désormais les noms d’actions.

Les contrôles spécialisés conservent leurs rôles : étoiles de notation, cases, lignes de sélection, photos et éditeurs structurés. Leurs surfaces et métriques sont communes ; la [couverture exhaustive](design/rainbow-coverage.md) distingue ces rôles des boutons et champs partagés.

Les métriques sont exportées par `src/theme/index.ts` : `layout` (20/12/16/24/48), `corners` (16/16/24/28/999), `motion` (0,97/180), `typography` et ses variantes de lecture `cooking`. Le nom `corners` respecte le lint du projet. Les fonctions `cardSurface`, `fieldSurface`, `groupedRow`, `modalSurface` et `screenTitle` composent les styles réactifs sans marges implicites. Une ligne interne peut avoir un rayon zéro lorsqu’elle est découpée par sa carte ; les points de calendrier, puces du guide et poignée de tri sont décoratifs. Le HTML d’export PDF conserve ses styles d’impression.

Les actions de gestion, partage et export de fiche recette se trouvent dans le menu « … » supérieur droit. Le favori dispose d’un cœur à côté du titre depuis l’issue 19. `ActionButton` propose les apparences capsule, ligne et texte ainsi qu’un ton destructif ; les autres usages conservent leur apparence par défaut. La suppression est séparée des autres actions dans ce menu et demande confirmation. Les confirmations et notifications propres à l’app ne doivent pas appeler `Alert` natif. Les demandes d’autorisation du système, sélecteurs de documents/photos et feuilles de partage gardent leur fonctionnement de plateforme.

La fiche s’organise autour des onglets Ingrédients / Ustensiles et des sections continues Préparation et Notes. `CookModeModal` conserve sa couche d’état montée lorsque sa fenêtre se ferme : progression, cases locales et minuteur restent disponibles depuis la fiche. Le contenu visible utilise **ActionButton**, **FormField**, **AppIcon** et **AppModal** ; la réinitialisation d’un minuteur actif utilise **AppAlert**. `useCountdown` s’appuie sur les fonctions pures de `countdown.ts`, une échéance et la reprise `AppState`, plutôt que de compter les seuls rafraîchissements de l’interface. Le maintien de l’écran éveillé concerne uniquement le mode cuisine visible.

## Thème et accessibilité

Le [thème HeroUI](https://heroui.com/en/docs/native/getting-started/theming) reprend la crème `#F7F2EA`, le blanc farine `#FFFDF9` et le caramel `#88552F` en clair ; en sombre, le fond espresso `#16110D`, les surfaces `#211A14` et le safran `#E9B47C` conservent la même hiérarchie. Les surfaces secondaires sont `#EFE6D9` / `#2C231B`, les fonds de sélection `#F2E3D0` / `#3B2D20` et les bordures `#E8DDCE` / `#3E3127`. `global.css` expose les variables de la bibliothèque, tandis que `src/theme/palettes.ts`, exporté par `src/theme/index.ts`, fournit les couleurs sémantiques aux écrans StyleSheet. Ces deux vues des palettes doivent évoluer ensemble.

L’apparence propose le choix **Système / Clair / Sombre** dans Réglages. `ThemeProvider` restaure la préférence locale au démarrage et ne l’applique qu’après confirmation de son enregistrement. Uniwind reste la source de vérité de l’apparence active, y compris lorsque le système change de mode. `useTheme` fournit les couleurs et `useThemedStyles` recalcule les StyleSheets sans remonter les écrans, la navigation ou la session Cloudflare. Les contrôles sur photo utilisent `onPhoto` ; les libellés sur l’action principale utilisent `textInverse`, dont la valeur change entre les thèmes. La navigation, la barre d’état et les claviers iOS suivent l’apparence active.

Le fournisseur conserve l’agrandissement système du texte et désactive les animations HeroUI lorsque la réduction du mouvement est active. Les libellés d’onglets gardent leur plafond historique de 120 %, documenté dans [design.md](design.md). Les noms accessibles ne sont pas tronqués.

`GestureHandlerRootView`, `SafeAreaProvider`, `ThemeProvider` et `HeroUINativeProvider` entourent l’application. `AppModal` est un hôte technique, sans carte ni padding global ; il fournit un SafeAreaProvider local à ses enfants et à l’alerte hébergée. Les grandes vues cuisine/photo lisent les insets sous ce fournisseur. L’alerte racine possède aussi son fournisseur natif. La fenêtre OIDC garde son WebView plein écran ; le provider Cloudflare reste une couche plein écran montée (élévation technique 40), afin de conserver son bridge et sa session. Seul leur chrome est harmonisé. Le preset Babel Expo configure Reanimated ; aucune seconde configuration Babel n’est ajoutée. Les versions installées sont celles de la [documentation Expo 58](https://docs.expo.dev/versions/v58.0.0/sdk/reanimated/). Une modification de Metro ou des dépendances demande un redémarrage du serveur local.

## Langues et contenu Mealie

Réglages suit par défaut la première langue de l’appareil prise en charge. Le sélecteur propose la langue de l’appareil, puis le français, l’anglais, l’allemand, l’espagnol et le portugais avec leurs drapeaux. Le choix est enregistré avant son application et restauré au démarrage. Les chaînes sans traduction utilisent l’anglais.

`categoryLabel` traduit seulement les noms de repas reconnus à l’affichage : `Lunch` devient par exemple `Déjeuner` en français, dans les cartes, les filtres et les choix de catégories ou de tags. Les noms personnalisés, noms de recettes, IDs et slugs Mealie restent intacts. La langue du contenu des recettes et celle de l’interface web intégrée ne sont pas réécrites par ce réglage.

Les filtres rapides utilisent ces slugs existants, remplacent uniquement la sélection de catégories et conservent les autres critères. Deux catégories ayant le même libellé traduit gardent chacune leur identité serveur. `useRecipes` invalide les anciennes requêtes dès une nouvelle recherche, un filtre, un tri ou une actualisation ; une réponse ou une page tardive ne peut plus remplacer la sélection courante.

## Limites

Expo Go Android/iOS reste la cible. Le résultat d’un export iOS ne remplace pas un essai sur iPhone. Les avis npm propagés depuis Metro/React Native restent suivis ; aucune mise à jour forcée vers un ancien SDK n’est utilisée pour masquer leur compteur. Les contrôles en production restent en consultation, et les captures privées restent sous `.local-data/`.

Le minuteur et les coches n’écrivent pas dans Mealie. Fermer le mode cuisine conserve leur état tant que la fiche reste montée ; quitter une fiche avec un minuteur actif est confirmé et abandonne le minuteur et son alarme. L’échéance corrige le temps affiché après un passage en arrière-plan.

### Surfaces système du mode cuisine (2026-12-04)

Dans l’app compilée (pas dans Expo Go), le mode cuisine s’affiche hors de l’app : Live Activity iOS (Dynamic Island, écran verrouillé) et Live Update Android (notification permanente silencieuse avec décompte natif, pastille de barre d’état sur Android 16+). Une notification locale sonne à l’échéance du minuteur. Le minuteur est restauré après l’arrêt du processus ; les coches ne le sont pas. Les textes sont traduits dans l’app et transmis tels quels. Exception d’icônes : l’extension WidgetKit ne peut pas afficher Lucide, elle utilise des symboles SF (`frying.pan.fill`, `timer`, `pause.fill`, `checkmark.circle.fill`) ; la pause et la fin portent une icône en plus du texte. Accents : caramel `#88552F` de jour, safran `#E9B47C` de nuit et dans la Dynamic Island. Configuration Apple : `docs/ios-live-activity-setup.md`. La vérification des parcours de l’issue #15 est consignée séparément ; cette description des composants ne vaut pas validation finale sur appareil.

## Retouche de fiche — issue 15, 19 octobre 2026

L’issue 15 a regroupé Favori, Modifier, Partager, Exporter en PDF, Photo, Pièce jointe et Supprimer dans le menu « … » supérieur droit. L’issue 19 déplace ensuite Favori près du titre ; les autres actions restent dans ce menu. `AppAlert` accepte `presentation: 'menu'` et des boutons `icon`, `disabled`, `selected`. Cette variante garde la même file et attend la fermeture native iOS avant le callback ; elle sépare la suppression, interdit les choix désactivés et défile avec les grands textes. Les confirmations restent centrées et thématisées.

`RecipeIngredients` présente les deux onglets Ingrédients / Ustensiles et des lignes groupées. Le contrôle Portions reste dans le résumé de fiche. `ingredientPresentation` sépare le nom, la quantité déjà calculée et la note seulement quand les champs structurés concordent ; sinon il conserve la ligne entière. `CataloguePhoto` utilise uniquement les alias exacts du catalogue local approuvé, avec Lucide pour les noms inconnus. Aucun contenu ou ustensile n’est inventé.

Commentaires et anciens raccourcis de sections retirés de la fiche. Les contrôles de cuisine guidée, de minuteur et son état restent uniquement près de Préparation. La suppression du dock flottant conserve l’annonce accessible de fin, le minuteur monté et la confirmation avant sortie.

## En-tête de recette — issue 19, 19 octobre 2026

Le cœur près du titre utilise `ActionButton` / `AppIcon`, une cible de 48 points, un libellé accessible, un remplissage sélectionné et un état occupé protégeant les écritures répétées. Le bandeau portions, durée et dernière préparation utilise les données réelles du serveur et les couleurs sémantiques existantes ; il conserve le texte agrandi et affiche explicitement les informations absentes. Le rendement textuel n’est pas transformé en nombre de personnes.

Le bouton Cuisiner ouvre directement le mode guidé. Toutes les étapes restent visibles en défilant la fiche ; le minuteur et son état sont uniquement près de Préparation. Planning et Courses ouvrent leurs choix thématisés ; seule la validation explicite enregistre un ajout. Les confirmations d’ajout aux courses et les garde-fous de mutation restent actifs.

## Catalogue photo local — suivi issue 19

Les photos embarquées dans l’app ont été choisies une à une. `CataloguePhoto` affiche une vignette de 64 points, sans recadrage, pour les alias FR/EN exacts de `photoCatalogue.ts`. Accents, casse et apostrophes sont normalisés ; les noms inconnus et compositions ne sont pas devinés. Les ingrédients structurés utilisent leur nom serveur, sinon seul le texte complet exact peut correspondre. Les noms, quantités et cases restent inchangés. Aucun appel réseau ni écriture Mealie pour afficher les vignettes.

Le catalogue couvre désormais 64 ingrédients et 28 ustensiles : 55 photos réelles et 37 visuels générés, examinés individuellement. L’inventaire illustré se trouve dans [photo-inventory.md](design/photo-inventory.md). Les 92 PNG RGBA transparents occupent 6 074 806 octets et sont embarqués, sans requête réseau au rendu. Les éléments inconnus conservent Lucide.

Le catalogue et ses crédits sont administratifs et absents de l’interface, y compris des Réglages. Les sources et licences des photos réelles, la provenance OpenAI des visuels synthétiques et les retouches restent dans `assets/catalogue/credits.json` et l’inventaire documentaire. Aucune licence Creative Commons n’est inventée pour les visuels générés ; les images BY-SA conservent leur licence.

Les vignettes sont détourées et recadrées avec assistance IA, avec objets entiers et marges transparentes. Le composant utilise contain, sans fond opaque ni découpe. Les crédits conservent les sources et licences et indiquent cette retouche.


## Planning hebdomadaire — issue 49

`MealPlanScreen` réutilise `ActionButton`, `AppAlert`, `AppModal` et `AppIcon` pour l’en-tête, les jours et les repas. `ActionButton` accepte un nom accessible distinct de son libellé visible : « Ajouter une collation » reste court tandis que le lecteur d’écran annonce aussi la date. Les touches restent d’au moins 48 points, y compris en vue compacte. Le bouton d’affichage bascule directement entre Détaillé et Compact, sans menu ni Annuler ; son icône et son nom accessible annoncent la destination. Il est indisponible pendant la lecture ou l’enregistrement de la préférence. Les menus de journée restent thématisés et se ferment sans mutation.

Le mode `expanded | compact` utilise `useMealPlanView`, séparé de la préférence des recettes. La liste finie des sept cartes reste montée dans une `ScrollView` bornée ; les mesures réelles des cartes et du contenu pilotent la navigation par date, selon la [documentation React Native](https://reactnative.dev/docs/scrollview#scrollto). La liste n’est ni un écran Premium ni une grille de catégories de plats. Les variantes restent fonctionnellement équivalentes, avec des espacements et tailles typographiques adaptés.

Les sept jours occupent des colonnes de largeur égale dans une rangée fixe. Les libellés accessibles annoncent les dates complètes. Un appui rejoint la carte du jour dans la liste verticale selon ses mesures et la préférence de réduction du mouvement.


Retours Recettes du 22 octobre 2026 : le filtre global affiche « Tout » sans coche (état accessible sélectionné conservé) ; la recherche de cet onglet est en capsule. Dans les cartes grille et développées, la catégorie précède la durée alignée à droite, avec retour à la ligne lorsque le texte agrandi le nécessite.


Les raccourcis Recettes regroupent les libelles traduits identiques sous un bouton unique et selectionnent tous leurs slugs (union Mealie, require_all_categories=False par defaut en 3.17). Les filtres avances conservent les categories individuelles et aucune donnee serveur ne change. Regression : tests/recipeCategoryFilter.test.ts.

Les raccourcis commencent par Favoris, puis les repas. Aucun bouton Tout : aucune categorie selectionnee affiche toutes les recettes ; toucher le repas actif efface uniquement la selection de categories. Les variantes accents/espaces/traits dunion des memes libelles sont regroupees. Les categories selectionnees ne sont pas repetees en pastilles sous le tri ; les autres filtres actifs gardent leurs pastilles.

Les sélecteurs de toute l’app (catégories, étiquettes, filtres, menus, réglages et quantités/unités) ne montrent pas de coche de sélection. Ils conservent leur état accessible, leur surbrillance et leur interaction. Les coches de progression des ingrédients, étapes et courses restent des états de tâche.
