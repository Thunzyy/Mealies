# Couverture de la refonte Rainbow — issue 61

La refonte couvre 14 écrans et 31 composants initiaux, auxquels s’ajoutent AppCard et SearchField : **14 écrans et 33 composants réels**. Les thèmes, la navigation et les hôtes sont inclus. Aucun code ou asset Rainbow n’est copié.

L’audit source exhaustif et les deux revues finales passent sur `6543962`, y compris le correctif natif du long header de carnet. Le favori de fiche partage l’état occupé des cartes, avec garde synchrone. Les **14 écrans ont été examinés dans les deux thèmes**, ainsi que leurs fenêtres accessibles, ouvertures, annulations et retours. Les scénarios étroits et grands textes sont détaillés, avec leurs limites.

## Écrans

| Fichier dans src/screens | Familles et comportements examinés | Source | Preuve native finale |
| --- | --- | --- | --- |
| RecipesScreen.tsx | Titre, SearchField, catégories, filtres, tri, trois vues, états et réponses périmées | Conforme | Clair/sombre100% : native-recipes-light/dark-100 ; fenêtres dans le rapport |
| RecipeDetailScreen.tsx | Photo, titre/cœur, résumé, sections, cuisine directe, fenêtres, erreurs/reprise et gardes | Conforme | Clair/sombre100% : native-recipedetail-light/dark-100 ; fenêtres dans le rapport |
| AddRecipeScreen.tsx | Trois modes, champs, images, actions et erreurs | Conforme | Clair/sombre100% : native-addrecipe-light/dark-100 ; fenêtres dans le rapport |
| RecipeEditScreen.tsx | Champs structurés, sections, options/reprise, médias, brouillons et sélection préservés | Conforme | Clair/sombre100% : native-recipeedit-light/dark-100 ; fenêtres dans le rapport |
| RecipeSuggestionsScreen.tsx | Choix, chargement/erreur/reprise, résultats RecipeCard et informations manquantes | Conforme | Clair/sombre100% : native-recipesuggestions-light/dark-100 ; fenêtres dans le rapport |
| MealPlanScreen.tsx | Sept cartes, ruban, deux vues, sept types lisibles, rattachement explicite, note/recherche | Conforme | Clair/sombre100% : native-mealplan-light/dark-100 ; fenêtres dans le rapport |
| ShoppingListsScreen.tsx | Cartes, formulaire, défaut local et confirmation | Conforme | Clair/sombre100% : native-shoppinglists-light/dark-100 ; fenêtres dans le rapport |
| ShoppingListDetailScreen.tsx | Lignes groupées, quantités, sélection, panier, attribution, fusion, recette/semaine | Conforme | Clair/sombre100% : native-shoppinglistdetail-light/dark-100 ; fenêtres dans le rapport |
| CookbooksScreen.tsx | Cartes, formulaire, visibilité et confirmations | Conforme | Clair/sombre100% : native-cookbooks-light/dark-100 ; fenêtres dans le rapport |
| CookbookDetailScreen.tsx | Titre, recherche/tri/filtre, cartes recettes et états | Conforme | Recaptures native-bookfix-light/dark-100-final ; défilement et recherche150% |
| SettingsScreen.tsx | Groupes, compte, membres, apparence, langue et toutes les options | Conforme | Clair/sombre100% : native-settings-light/dark-100 ; fenêtres dans le rapport |
| auth/ConnectScreen.tsx | Six champs, refs clavier, comptes/serveurs, proxy, jeton, SSO et états | Conforme | Clair/sombre100% : native-connect-light/dark-100 ; fenêtres dans le rapport |
| WelcomeScreen.tsx | Carte, texte, actions et navigation | Conforme | Clair/sombre100% : native-welcome-light/dark-100 ; fenêtres dans le rapport |
| GuideScreen.tsx | Titres, cartes, défilement, contenu et fermeture | Conforme | Clair/sombre100% : native-guide-light/dark-100 ; fenêtres dans le rapport |

## Composants

| Fichier dans src/components | Décision et famille | Preuve source / parcours natif associé |
| --- | --- | --- |
| ActionButton.tsx | HeroUI granulaire ; cible 48 ; tons default/danger/warning ; disabled/busy/selected/expanded | Revues T1/T4/T5 ; tous les parcours |
| ActiveFilterChips.tsx | Capsules partagées et suppression accessible | Revue T1 ; filtres Recettes/Livre |
| AppAlertProvider.tsx | Surface commune, menu/confirmation, défilement, FIFO et callbacks iOS différés ; provider local | Revues T1/T5 ; menus et annulations |
| AppCard.tsx (nouveau) | Card granulaire ; mêmes rayon/bordure/profondeur ; variantes default/inset/flat/grouped | Revues T1/T4 ; cartes de contenu et groupes |
| AppIcon.tsx | Famille Lucide unique, noms finis/imports statiques ; conservation délibérée | Audit complet ; tous les parcours |
| AppModal.tsx | Hôte technique, provider local, animation native none, priorité Back aux alertes | Revues T5 ; fenêtres natives et imbrications |
| CataloguePhoto.tsx | Images locales RGBA, contain, transparence et marges conservées ; fallback Lucide | Audit source ; fiche connectée, fixtures sans photos |
| CloudflareSessionProvider.tsx | Chrome commun ; couche plein écran conservée montée pour le bridge | Revues T5 ; connexion/navigateur/erreur synthétiques |
| CookModeModal.tsx | Étapes/ingrédients/minuteur ; typographie de lecture ; insets sous l’hôte natif | Revues T2/T5 ; cuisine et minuteur locaux |
| EmptyState.tsx | États explicites et action commune | Revue T1 ; collections vides/recherche |
| FoodOrUnitPicker.tsx | Fenêtre native au-dessus de la revue ; recherche, erreurs, reprise et création protégée | Revue T2 ; sélecteurs imbriqués/clavier |
| FormDialog.tsx | Portail HeroUI racine, scroll/clavier, annulation et verrou occupé | Revue T1 ; portions, livres, listes, membres, nutrition |
| FormField.tsx | Libellé/champ/messages partagés ; refs et props préservées | Revues T1/T5 ; connexion et formulaires |
| HouseholdMembersSection.tsx | Retiré le 6 novembre 2026 : l’ajout et la suppression de comptes sont dans Réglages → Gérer les membres (`settings/HouseholdMembers.tsx`) | Revue T4 ; réglages administrateur synthétiques |
| ImageViewerModal.tsx | Fenêtre photo ; image entière ; insets sous l’hôte ; actions partagées | Revues T2/T5 ; vraie photo connectée, sans enregistrement |
| IngredientParseReviewModal.tsx | Revue de texte structuré, confiance partielle, champs et sélecteurs | Revue T2 ; analyse synthétique et annulation |
| MobileTabBar.tsx | Capsule, cinq destinations, sélection non chromatique, insets et masquage clavier | Revue T1 ; navigation normale/étroite |
| OidcLoginModal.tsx | Chrome commun, annulation, safe area et WebView conservé | Revue T5 ; OIDC synthétique, sans authentification réelle |
| PortionDialog.tsx | Brouillon local, fermeture sans appliquer et validation explicite | Revue T2 ; fiche recette |
| RecipeCard.tsx | Même enveloppe, quatre variantes, noms complets, favori indépendant 48 et busy partagé | Revues T1/T2/T6 ; Recettes/Suggestions/Livre |
| RecipeFilterModal.tsx | Sections/choix et draft conservés pendant erreur/reprise ; fenêtres partagées | Revues T2/T6 ; filtres et options contrôlées |
| RecipeFooter.tsx | Contenu groupé et état indisponible distinct | Revue T2 ; bas de fiche |
| RecipeHeaderSummary.tsx | Portions/temps/lastMade réels, actions, disposition étroite | Revue T2 ; fiche et portions |
| RecipeIngredients.tsx | Ingrédients/Ustensiles, contenu lossless, images/fallbacks et coches locales | Revue T2 ; fiche et cuisine |
| RecipeNoteContent.tsx | Typographie, liens et contenu utilisateur préservés | Revue T2 ; notes de fiche |
| RecipeNutrition.tsx | Surface commune, couverture partielle, valeurs/personne et masses locales | Revue T2 ; fiche et ajustements annulés |
| RecipePlanDialog.tsx | Date/destination, brouillon et gardes sans écriture à l’ouverture | Revue T2 ; fiche/planning |
| RecipeSortBar.tsx | Tri et choix de vue avec actions communes | Revue T1 ; Recettes/Livre |
| RecipeSortModal.tsx | Fenêtre commune, choix sélectionné, scroll et annulation | Revue T1 ; tri étroit/150 % |
| RecipeTypeFilter.tsx | Capsules avec coche, hauteur naturelle, flexShrink 0 | Revue T1 ; catégories réelles et synthétiques |
| ScreenHeading.tsx | Variantes screen/compact/modal/onPhoto, titre 32 et actions | Revue T1 ; quatorze écrans |
| SearchField.tsx (nouveau) | Input commun, ref/props, icône et effacement accessibles | Revue T1 ; recherches et sélecteurs |
| ShoppingProductPicker.tsx | Fenêtre, recherche, catégories, quantités locales, sélection distincte de l’envoi | Revue T4 ; inventaire synthétique |

## Fondations et intégration

| Zone | Décision / résultat |
| --- | --- |
| src/theme/tokens.ts et index.ts | layout 20/12/16/24/48 ; corners 16/16/24/28/999 ; motion 0,97/180 ; typographie système et variantes cooking 22/24 |
| src/theme/surfaces.ts | cardSurface / fieldSurface / groupedRow / modalSurface / screenTitle, couleurs réactives, aucune marge d’écran implicite |
| palettes.ts et global.css | Couleurs exactes synchronisées ; contraste des paires utilisées testé dans les deux thèmes |
| ThemeProvider.tsx | Système/Clair/Sombre persistés avant application ; Uniwind actif, aucun remontage de session/navigation |
| App.tsx | Fournisseurs conservés ; métriques initiales du root ; réduction des animations HeroUI |
| RootNavigator.tsx | Toutes piles : fade 180 ms iOS / 150 ms Android, ou aucune animation ; réduction none |
| useRecipeFilterOptions.ts | Cache uniquement complet, état loaded/loading/error, reprise explicite ; générations/epoch et requêtes partagées |
| FavoritesContext.tsx | Verrou partagé par recette, busy, rollback ciblé, fusion refresh et protection compte/serveur |
| API et données | Aucun endpoint/dependency changé ; extras tiers, sept types et IDs conservés ; choix local distinct de toute mutation |

## Variantes et exceptions explicites

- `AppCard grouped` : padding extérieur zéro pour laisser chaque ligne posséder son padding 16 ; rayon 24, bordure et profondeur communs. Les lignes internes n’ont pas leur propre ombre et peuvent être carrées dans l’enveloppe découpée.
- Les quatre dispositions RecipeCard changent densité/photo/disposition, pas la famille de surface. `footer` ajoute le contexte des suggestions. Titres complets et favori indépendant ; marge historique row annulée dans les parents déjà rembourrés.
- Les champs structurés de RecipeEdit gardent leurs TextInput et utilisent fieldSurface. L’Input interne de SearchField a bordure/rayon zéro dans son champ externe ; cela évite une double bordure.
- Fenêtres : FormDialog reste un portail HeroUI racine et ne doit pas être placé dans AppModal. FoodOrUnitPicker utilise une vraie fenêtre native devant la revue native. Cuisine/photo sont de grands espaces avec chrome de fenêtre et contenu spécialisé ; AppModal ne les enveloppe pas dans une carte automatique.
- Cloudflare reste une couche plein écran montée, élévation technique 40, pour préserver son bridge. OIDC reste une WebView plein écran. Seul le chrome appartient au thème ; le document tiers garde sa fonction.
- Les cases, étoiles, photos, dates et lignes de choix sont des contrôles spécialisés avec rôle/accessibilité et cibles propres ; leur maintien n’autorise pas une famille de bouton privée.
- Points de calendrier (4), puces de guide (5) et poignée de tri (40 × 4) : décoration, pas cartes ni contrôles. Les couleurs/rayons du HTML PDF sont des styles d’impression.
- Les cinq libellés de navigation gardent leur plafond historique 1,2 ; leurs noms accessibles restent complets. Les autres textes suivent la taille système.
- Les photos catalogue restent RGBA/contain, transparentes et locales ; licences/provenance sont administratives et absentes de l’interface.

## Preuves et limites

La recette Android finale est terminée : 28 vues de base, fenêtres dans les deux thèmes, scénarios représentatifs à 360 points/150 %, vrai clavier, retours et annulations. Les captures privées restent ignorées sous `.local-data/rainbow-ui/` ; le banc synthétique utilise les vrais écrans et composants, des API/stockage isolés en RAM et refuse les mutations. Son bandeau réduit le viewport d’environ 56 points ; un provider local mesuré évite le double inset. Les captures antérieures à ce correctif ne prouvent pas la géométrie finale. Le rapport distingue ces essais des parcours dans l’app connectée, où les photos, la minuterie et la bascule automatique Système ont aussi été contrôlées.

À 150 %, le premier focus de certains champs sous un contenu très long n’assure pas leur visibilité automatique. Défilement, fermeture du clavier puis reprise sont vérifiés pour le livre, le proxy et le jeton fictif, sans perte du brouillon. Cette limite ergonomique P3 reste explicite ; elle n’est pas présentée comme un défilement automatique réussi.

La compilation iOS ne constitue pas une recette iPhone. iPhone, VoiceOver, TalkBack et haptique physique restent NOT_RUN sans appareil et test effectif. Aucun succès de connexion OAuth/Cloudflare réel, de notification de minuteur en arrière-plan ou de collaboration entre deux comptes n’est déduit des fixtures.
