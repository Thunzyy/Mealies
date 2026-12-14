# Direction visuelle de Mealie Mobile

Direction retenue à partir d'une référence visuelle et des conventions Apple / mobile.

Lecture du brief : une cuisine personnelle facile à parcourir et à utiliser au pouce, avec des photos lisibles, des surfaces calmes et des actions immédiatement compréhensibles. La direction retenue est **Mealie × Rainbow**. Elle précise les familles communes à toute l’app ; le contenu et les parcours restent ceux de Mealie. Aucun code ou asset Rainbow n’est intégré.

La grille photo, la fiche continue et la préparation guidée s’inspirent de Meshi et de 750g. Les palettes claire et sombre propres à l’app restent celles du tableau ci-dessous.

Le haut de la fiche regroupe le cœur à droite du titre, les portions, la durée et la dernière préparation renseignée par Mealie. Le bouton Cuisiner précède les actions Planning et Courses, placées côte à côte. Le cœur remplace l’entrée Favori du menu. Cuisiner ouvre directement le mode pas à pas ; les étapes restent toutes visibles dans la fiche, avec le minuteur dans Préparation et sans bouton de guide supplémentaire. La date absente ou invalide reçoit un état explicite, jamais une date supposée. Le rendement libre reste distinct du nombre de personnes.

## Couleurs et typographie

Les palettes sémantiques sont définies dans [`src/theme/palettes.ts`](../src/theme/palettes.ts), exportées par [`src/theme/index.ts`](../src/theme/index.ts), et dans [`global.css`](../global.css) pour HeroUI Native. Ces deux représentations doivent rester alignées ; voir la [fondation de composants et d'icônes](design-system.md).

| Rôle | Clair | Sombre |
| --- | --- | --- |
| Fond général | `#F7F2EA` crème | `#16110D` espresso |
| Surface de contenu | `#FFFDF9` blanc farine | `#211A14` |
| Surface secondaire | `#EFE6D9` | `#2C231B` |
| Action principale | `#88552F` caramel | `#E9B47C` safran |
| Fond d'accent discret | `#F2E3D0` sable | `#3B2D20` |
| Accent | `#B4472E` tomate | `#F0A07E` paprika |
| Texte principal | `#2A2019` | `#F6EEE5` |
| Texte secondaire | `#6E6054` | `#CDBDAB` |
| Bordure de surface | `#E8DDCE` | `#3E3127` |
| Erreur | `#A8352F` | `#F4A9A0` |

Palette « cuisine chaude » retenue le 6 novembre 2026 : le vert est remplacé par un marron caramel en clair, et le mode sombre reprend les tons des plats (espresso, safran, paprika). Chaque paire texte/fond ci-dessus atteint au moins 4,5:1 (WCAG AA), y compris le caramel sur le sable des sélections (4,9:1).

Dans Réglages → Apparence, chacun choisit la **couleur des boutons du thème clair** (Caramel par défaut, Tomate, Olive, Myrtille, Prune, Ardoise) et le **fond du thème sombre** (Espresso par défaut, Charbon, Nuit, Forêt, Aubergine). Ces choix sont des préréglages de `src/theme/palettes.ts` (`lightPalette`, `darkPalette`), pas un sélecteur libre : `tests/theme.test.ts` vérifie le contraste 4,5:1 de chacun. Ils sont enregistrés localement sur l'appareil, appliqués après confirmation de l'enregistrement, et transmis à HeroUI par `Uniwind.updateCSSVariables` ; `global.css` garde les valeurs par défaut. Le fond sombre ne change pas le safran des actions.

La police système est utilisée pour les titres, le contenu et les contrôles. Le titre principal partagé mesure 32 points ; les textes suivent l'échelle 11/13/15/17/20/24/32 du thème. La lecture guidée utilise les variantes nommées `typography.cooking.body` (22) et `section` (24). Les métriques communes sont : marge d’écran 20, espace entre cartes 12, padding de carte 16, grandes sections 24, cible tactile 48. Les rayons `corners` sont 16 pour les champs et images internes, 24 pour les cartes, 28 pour les fenêtres et 999 pour les capsules.

Les photos portent la richesse visuelle. Les groupes de paramètres et les sections de repas reposent sur des surfaces crème et blanc farine en clair, espresso en mode sombre ; la couleur distingue une action ou un état. Le choix **Système / Clair / Sombre** est accessible dans Réglages et conservé localement. Uniwind détermine le thème actif ; `ThemeProvider`, `useTheme` et `useThemedStyles` synchronisent les styles sans remettre à zéro les écrans ou la connexion. Les contrôles sur photos restent blancs avec `onPhoto`, séparé de `textInverse` utilisé sur les actions principales.

## Composants et navigation

- **En-tête** : `ScreenHeading` réunit titre, courte indication de contexte et actions utiles. L’accueil Recettes utilise une version plus compacte, sans sous-titre, avec recherche et accès aux filtres avancés. Les titres exposent leur rôle aux lecteurs d'écran.
- **Actions** : `ActionButton` compose les composants HeroUI Native `Button` et `Button.Label`. Il fournit une cible d'au moins 48 × 48 points, une hauteur adaptable au texte, les états désactivé/occupé et un libellé accessible, y compris pour les boutons compacts sans texte visible.
- **Cartes** : `AppCard` compose HeroUI Card avec une enveloppe commune : surface, bordure, rayon 24 et profondeur discrète. Les variantes `default`, `inset`, `flat` et `grouped` ont des rôles explicites. `grouped` laisse le padding aux lignes internes et les découpe dans la même enveloppe ; une ligne ne reçoit pas sa propre ombre.
- **Cartes de recettes** : grille initiale à deux colonnes, ligne, compacte et développée utilisent la même enveloppe. Les titres restent complets, les photos internes ont un rayon 16 et le favori de 48 points reste indépendant de l’ouverture. Suggestions et livres réutilisent `RecipeCard` ; son pied de carte optionnel affiche les informations contextuelles.
- **Types de recettes** : un ruban horizontal propose Tous les types, Favoris et les catégories du serveur. Les catégories sélectionnées portent une coche. Le ruban conserve sa hauteur naturelle quand le texte grandit ; il ne se comprime pas contre la grille. Le tri, les filtres avancés et la pagination restent accessibles.
- **Fiche et préparation** : photo, titre avec cœur et informations utiles précèdent les onglets Ingrédients / Ustensiles, puis Préparation et Notes. Les commentaires sont retirés. Le réglage Portions appartient au résumé de fiche ; il n’est pas répété au-dessus des ingrédients. Les lignes séparent nom, quantité et note lorsque les données structurées le permettent, avec photo locale approuvée ou fallback Lucide et coche locale. Les textes libres restent intacts. Les ustensiles sont ceux renseignés dans Mealie, avec état vide explicite. Modifier, supprimer, partager et exporter restent uniquement dans le menu « … » en haut à droite, également disponible dans l’en-tête fixe. Le minuteur apparaît uniquement près des étapes, sans raccourci flottant. Le mode guidé affiche une étape à la fois, sa position dans la recette, les ingrédients et le minuteur. Un numéro d’étape dans la fiche permet d’ouvrir directement cette étape.
- **Formulaires** : `SearchField` partage recherche, icône et effacement ; `FormField` partage libellé, champ et messages. Les éditeurs de texte structurés qui conservent un `TextInput` utilisent `fieldSurface`. Les formulaires réutilisent `FormDialog` ou une fenêtre native `AppModal` selon leur contexte. Le portail de `FormDialog` ne doit pas être imbriqué dans une fenêtre native. Le réglage de visibilité d’un livre utilise `Checkbox`. Les validations et protections des écritures Mealie restent en place.
- **Navigation** : cinq destinations conservées — Recettes, Planning, Courses, Livres et Réglages. `AppIcon` fournit les pictogrammes Lucide ; la barre en capsule combine surface sélectionnée, texte renforcé et épaisseur du trait. La sélection ne dépend donc pas uniquement de la couleur. Les actions de création restent dans leur écran.
- **Zones sûres et clavier**. La barre en capsule flotte au bas de l’écran et se masque pendant la saisie. Les listes et formulaires laissent assez de marge pour faire défiler leur dernier élément au-dessus de la barre. Les en-têtes principaux reprennent les libellés des onglets.

Les surfaces restent opaques, sans dépendance au verre ou au flou. Les quatorze écrans et leurs fenêtres consomment les familles communes. Les contrôles spécialisés conservés (cases, étoiles, lignes de sélection, texte structuré) gardent leurs rôles et utilisent les mêmes tokens. Les exceptions de disposition sont explicites dans la [matrice de couverture](design/rainbow-coverage.md).

Le choix de langue suit l’appareil par défaut. Réglages propose aussi le français, l’anglais, l’allemand, l’espagnol et le portugais, et enregistre le choix. L’anglais sert de langue de repli. `categoryLabel` traduit les noms de repas reconnus pour l’affichage et préserve les noms des catégories dans Mealie.

Dans les versions natives, Réglages propose deux variantes d’icône, à fond blanc ou noir. Le système conserve l’icône active jusqu’au prochain choix.

Une sélection rapide remplace uniquement les catégories, avec leurs slugs serveur, et conserve les autres filtres. Des catégories distinctes ne sont pas fusionnées lorsque leur traduction affiche le même libellé. Recherche, tri et filtres partagent une protection contre les réponses périmées, y compris les anciennes pages encore en chargement.

## Mouvement, retour et états

Une pression sur `ActionButton` reçoit le retour intégré de HeroUI Native, avec une échelle pressée de 0,97. Le fournisseur désactive ses animations lorsque la réduction du mouvement est active. Les pages entrent par la droite. Les piles utilisent la transition native iOS et son équivalent Android, qui garde la page précédente visible derrière la fiche. Les onglets glissent suivant leur ordre en 240 ms, avec la barre fixe. Les formulaires et fenêtres plein écran utilisent PageEntrance en 290 ms. Les panneaux bas conservent leur mouvement vertical et les menus restent ancrés à leur bouton. La réduction des animations désactive ces glissements horizontaux dès la première image. Leur fermeture conserve les callbacks différés et la file des alertes. `AppModal` fournit un contexte de zones sûres propre à sa fenêtre, sans ajouter de padding global au contenu.

Le changement d'onglet déclenche un retour haptique facultatif, adapté à la plateforme. Une indisponibilité de l'haptique ne bloque pas la navigation. Aucun mouvement décoratif continu ni vibration sur chaque action n'est ajouté.

Les états vides des collections proposent une action utile : créer une recette, une liste ou un livre, ou revenir à toutes les recettes après un filtre. Chargement, recherche vide et erreur restent distincts. Une erreur de recherche du planning propose de réessayer ; les réponses anciennes sont ignorées lorsqu'une nouvelle recherche les remplace. Les suppressions de repas et de listes affichent aussi leurs erreurs.

Le retour immédiat accuse réception de l'action ; il ne doit pas annoncer une écriture serveur réussie avant sa confirmation. Les ajouts, imports et fusions Mealie ne reçoivent pas de mise à jour optimiste aveugle ni de nouvelle tentative automatique après une réponse ambiguë.

Le minuteur propose durée réglable, démarrage, pause, reprise et réinitialisation confirmée lorsqu’il est actif. Son échéance permet de recalculer le temps écoulé au retour au premier plan via `AppState`. Fermer le mode cuisine conserve le minuteur et son rappel dans la fiche ; quitter cette fiche avec un minuteur actif demande confirmation. La progression, les coches et le minuteur restent locaux à la session, sans écriture Mealie. Aucun réveil système, notification en arrière-plan ou stockage après fermeture du processus n’est promis. L’état terminé reste visible ; le retour haptique est facultatif.

## Vérification et limites

La refonte Rainbow est suivie dans sa [matrice exhaustive](design/rainbow-coverage.md). Les résultats historiques ci-dessous gardent leur révision et ne remplacent pas ces contrôles.

Lors de la refonte initiale, les cinq écrans principaux ont été inspectés dans l'émulateur Android, avec leurs captures locales dans `.local-data/ui-refresh/`. Le contrôle à 150 % de taille de texte a couvert les recettes, la recherche et le planning. Les contenus continuent à suivre la taille système. Seuls les libellés des cinq onglets plafonnent leur agrandissement à `1.2` pour éviter une dernière lettre isolée ; leurs libellés accessibles restent complets. Ce compromis n'est pas une validation de toutes les tailles d'accessibilité.

Les contrôles du clavier et des zones sûres ont été réalisés sur cet émulateur. Le ressenti physique de l'haptique, VoiceOver/TalkBack, les petites largeurs supplémentaires et les parcours iPhone restent à vérifier sur les appareils correspondants. Un export iOS réussi ne remplace pas une recette sur iPhone. La [parité fonctionnelle](functional-parity.md) distingue fonctions disponibles et fonctions vérifiées.


## Planning journalier et mode compact — issue 49

L’en-tête « Planning » précède la période et les commandes de navigation. Les sept jours de la semaine apparaissent sur une seule rangée. Le planning s’ouvre sur la date courante. Un appui rejoint la carte du jour et le défilement vertical actualise la sélection. Le fond, la bordure renforcée et le jour en gras distinguent la sélection, également annoncée au lecteur d’écran. Chaque carte regroupe les trois repas, les collations ajoutées et les anciennes entrées à rattacher. Le menu du jour ajoute explicitement une recette ou une note au repas choisi.

La vue Détaillée utilise des sections de repas et des espacements généreux ; Compact regroupe la miniature, le type de repas et son titre dans une seule ligne, avec le jour et la date sur un même en-tête. Les noms complets, suppressions, ajouts aux repas vides et collations restent accessibles. Le ruban de dates n'affiche plus de point signalant les repas présents. Un appui sur le bouton d’affichage passe immédiatement à l’autre vue, sans menu, confirmation ni indicateur de chargement dans le bouton. La préférence est enregistrée en arrière-plan ; les appuis répétés sont protégés pendant cette écriture et un échec rétablit la vue précédente avec un message. Les cartes et leurs photos conservent leur identité React. Aucune fonction n’est réservée à une formule payante. Les deux modes suivent les palettes, la police système, la taille de texte et la réduction des animations existantes.

Le planning conserve jusqu'à six semaines consultées en mémoire de l'écran. Une semaine inchangée réapparaît sans nouvelle lecture ; une modification confirmée invalide sa révision et déclenche une actualisation en gardant les repas visibles. Une erreur d'actualisation reste visible au-dessus de la liste avec Réessayer. Le premier chargement et les semaines encore inconnues gardent un état de chargement explicite. Tirer la liste vers le bas actualise les données, notamment après un changement depuis un autre client ; il ne s'agit pas d'une synchronisation externe en temps réel ni d'un stockage hors ligne persistant.

Les dates restent des jours civils locaux calculés à midi. Un ajout conserve la date et le repas de son ouverture, même si la semaine change ensuite. Le défilement programmatique attend les mesures du contenu. Les contrôles d’ajout, de rattachement et de suppression conservent confirmation, annulation et protection des répétitions. La vue n’invente aucune recette ni aucun repas serveur.


Retours Recettes du 22 octobre 2026 : le filtre global affiche « Tout » sans coche (état accessible sélectionné conservé) ; la recherche de cet onglet est en capsule. Dans les cartes grille et développées, la catégorie précède la durée alignée à droite, avec retour à la ligne lorsque le texte agrandi le nécessite.
