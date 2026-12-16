<p align="center">
  <img src="assets/brand/app-logo.png" alt="Logo de Mealie's : un tablier dont la sangle dessine un M, une cuillère et une fourchette dans la poche" width="160" />
</p>

<h1 align="center">Mealie's — le client mobile pour votre serveur Mealie</h1>

<p align="center"><strong>Vos recettes, votre planning et vos courses Mealie dans une app Android et iOS pensée pour la cuisine.</strong></p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-AGPL--3.0-blue.svg" alt="Licence AGPL-3.0" /></a>
  <a href="https://mealie.io"><img src="https://img.shields.io/badge/pour-Mealie-E58325" alt="Client pour Mealie" /></a>
  <img src="https://img.shields.io/badge/Expo%20SDK-58-000020?logo=expo&logoColor=white" alt="Expo SDK 58" />
  <img src="https://img.shields.io/badge/stack-React%20Native%20%7C%20TypeScript-111213" alt="Stack : React Native, TypeScript" />
  <img src="https://img.shields.io/badge/version-0.1.0-6E4B2A" alt="Version 0.1.0" />
</p>

<p align="center">
  <a href="https://play.google.com/store/apps/details?id=fr.pgnrd.mealiemobile" target="_blank" rel="noopener noreferrer">
    <img src="docs/readme/google-play-badge.png" alt="Disponible sur Google Play" height="60" />
  </a>
  <a href="https://apps.apple.com/fr/app/id6841128239">
    <img src="docs/readme/app-store-badge.svg" alt="Télécharger dans l’App Store" height="60" />
  </a>
</p>

<p align="center">
  <a href="https://mealie.io">Mealie</a>
  ·
  <a href="https://github.com/mealie-recipes/mealie">Mealie sur GitHub</a>
  ·
  <a href="https://demo.mealie.io">Démo Mealie</a>
  ·
  <a href="https://gist.github.com/Thunzyy/462d3cadb989946d8526a821e5f16089">Confidentialité</a>
</p>

**Mealie's** est un client mobile non officiel pour [**Mealie**](https://mealie.io), le gestionnaire de recettes open source que l'on héberge soi-même. Connectez l'app à votre propre serveur Mealie : recherche de recettes, mode cuisine guidé, planning de la semaine et listes de courses sont accessibles depuis le téléphone, dans une interface chaleureuse qui suit le thème clair ou sombre de l'appareil.

L'app n'héberge ni ne copie vos recettes : elles restent sur votre serveur, et tout ce qui est modifié passe par l'API de Mealie. Mealie's est un projet indépendant, sans lien avec l'équipe Mealie.

## Sommaire

- [Ce que fait Mealie's](#ce-que-fait-mealies)
- [En images](#en-images)
- [Fonctionnalités](#fonctionnalités)
- [Ingrédients et ustensiles illustrés](#ingrédients-et-ustensiles-illustrés)
- [Installer](#installer)
- [Se connecter](#se-connecter)
- [Documentation](#documentation)
- [Crédits et licence](#crédits-et-licence)

## Ce que fait Mealie's

Mealie est très complet dans le navigateur ; Mealie's se concentre sur ce qu'on fait téléphone en main, au supermarché ou devant les fourneaux.

| Moment | Ce que propose l'app |
| --- | --- |
| Choisir quoi cuisiner | Recherche, filtres par type de repas, favoris, affichage grille, liste compacte ou détaillée |
| Préparer | Fiche recette avec ingrédients illustrés, ustensiles, portions ajustables et nutrition par portion |
| Cuisiner | Mode cuisine guidé étape par étape, minuteur à côté des étapes, ingrédients à cocher |
| Organiser la semaine | Planning petit-déjeuner, déjeuner, dîner et collations, ajout en un geste |
| Faire les courses | Listes de courses synchronisées avec Mealie, livres de recettes |

## En images

### Android

<table>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/release/play-store/screenshots/01-recettes.png" alt="Pancakes, farfalle et saumon au menu du jour" width="250" />
      <p><strong>Aujourd’hui</strong><br />Les repas du jour et vos recettes favorites</p>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/release/play-store/screenshots/06-recette.png" alt="Saumon au citron avec réglage des portions et accès au mode cuisine" width="250" />
      <p><strong>Fiche recette</strong><br />Les portions et le temps de préparation</p>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/release/play-store/screenshots/02-ingredients.png" alt="Valeurs nutritionnelles et quantités de pâtes, de tomates et de basilic" width="250" />
      <p><strong>Ingrédients</strong><br />Les quantités pour une personne</p>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/release/play-store/screenshots/03-cuisine.png" alt="Étape 2 sur 4 avec dix minutes de cuisson pour les farfalle" width="250" />
      <p><strong>En cuisine</strong><br />Une étape à la fois, avec minuteur</p>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/release/play-store/screenshots/04-planning.png" alt="Planning du mercredi avec les plats et leurs apports nutritionnels" width="250" />
      <p><strong>Planning</strong><br />Les menus de la semaine</p>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/release/play-store/screenshots/05-courses.png" alt="Liste du marché classée par rayon avec les ajouts de Camille et de Lou" width="250" />
      <p><strong>Courses</strong><br />Les articles ajoutés par chacun</p>
    </td>
  </tr>
</table>

<details>
<summary><strong>Voir les captures sur iPhone</strong></summary>

<table>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/release/app-store/screenshots/6.9/01-recettes.png" alt="Pancakes, farfalle et saumon au menu du jour" width="250" />
      <p><strong>Aujourd’hui</strong></p>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/release/app-store/screenshots/6.9/06-recette.png" alt="Saumon au citron avec réglage des portions et accès au mode cuisine" width="250" />
      <p><strong>Fiche recette</strong></p>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/release/app-store/screenshots/6.9/02-ingredients.png" alt="Valeurs nutritionnelles et quantités de pâtes, de tomates et de basilic" width="250" />
      <p><strong>Ingrédients</strong></p>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/release/app-store/screenshots/6.9/03-cuisine.png" alt="Étape 2 sur 4 avec dix minutes de cuisson pour les farfalle" width="250" />
      <p><strong>En cuisine</strong></p>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/release/app-store/screenshots/6.9/04-planning.png" alt="Planning du mercredi avec les plats et leurs apports nutritionnels" width="250" />
      <p><strong>Planning</strong></p>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/release/app-store/screenshots/6.9/05-courses.png" alt="Liste du marché classée par rayon avec les ajouts de Camille et de Lou" width="250" />
      <p><strong>Courses</strong></p>
    </td>
  </tr>
</table>

[La bibliothèque de recettes](docs/release/app-store/screenshots/6.9/07-bibliotheque.png) · [Toutes les captures iPhone 6,3 pouces](docs/release/app-store/screenshots/6.3)

</details>

[Crédits des photos de recettes](docs/release/photos.md)

## Fonctionnalités

- **Toutes vos recettes Mealie** — recherche, filtres par catégorie et tags, tri, favoris, trois affichages mémorisés
- **Ingrédients et ustensiles illustrés** — des images détourées générées pour chaque aliment et ustensile, partagées par toutes les installations ([détails](#ingrédients-et-ustensiles-illustrés))
- **Fiche recette claire** — onglets Ingrédients / Ustensiles, quantités recalculées selon le nombre de personnes, nutrition par portion quand Mealie la renseigne
- **Mode cuisine** — étapes guidées, minuteur calé sur une échéance réelle, rappel avant de quitter une recette en cours
- **Création et édition** — ajout manuel, import depuis une URL, photos et pièces jointes
- **Planning et courses** — semaine complète en un coup d'œil, ajout au planning ou à la liste depuis la recette, livres de recettes
- **Connexions variées** — identifiants Mealie, jeton d'API, Cloudflare Access ou en-têtes de proxy personnalisés
- **Thème et langue** — Système / Clair / Sombre avec palettes au choix, interface en français, anglais, allemand, espagnol et portugais
- **Vos données restent chez vous** — pas de compte Mealie's, pas de publicité, aucun suivi

## Ingrédients et ustensiles illustrés

Chaque ingrédient et chaque ustensile s'affiche avec une petite illustration détourée, dans les recettes comme dans la liste de courses. Ces images forment un **catalogue commun** qui grandit tout seul :

1. Quand l'app croise un ingrédient ou un ustensile sans illustration, elle envoie **uniquement son nom, son type et la langue de l'interface** au catalogue. Ni vos recettes, ni vos quantités, ni vos identifiants Mealie ne sont envoyés.
2. Le catalogue reconnaît les synonymes et les variantes (« oignon nouveau » réutilise l'image de l'oignon) et prépare les traductions.
3. Une illustration est générée par IA, contrôlée automatiquement (fond transparent, sujet entier), puis **relue et publiée** par un administrateur.
4. L'app récupère les nouvelles images d'elle-même, sans mise à jour.

> **Une image ne s'affiche pas encore ?** C'est normal pour un ingrédient ou un ustensile nouveau : son illustration est en cours de création ou de relecture. Cela peut prendre quelques heures, parfois quelques jours. En attendant, une icône générique s'affiche, et l'image apparaîtra seule au prochain retour dans l'app.

Les illustrations sont indicatives : elles ne sont jamais enregistrées sur votre serveur Mealie et ne modifient pas vos recettes. Le fonctionnement complet et l'hébergement de votre propre catalogue sont décrits dans [le guide du catalogue](docs/catalogue.md).

## Installer

- **Android** · [Google Play](https://play.google.com/store/apps/details?id=fr.pgnrd.mealiemobile)
- **iPhone** · [App Store](https://apps.apple.com/fr/app/id6841128239)
- **Pré-requis** : un serveur [Mealie](https://docs.mealie.io/documentation/getting-started/installation/installation-checklist/) accessible depuis le téléphone. Pour essayer sans serveur, la [démo publique](https://demo.mealie.io) fonctionne avec les identifiants affichés sur sa page de connexion.

## Se connecter

1. Saisir l'adresse du serveur, par exemple `https://mealie.example.com`.
2. Se connecter avec son compte Mealie ou un jeton d'API.
3. Si le serveur est protégé par **Cloudflare Access**, choisir **Connexion Cloudflare**, s'authentifier dans la fenêtre intégrée, puis se connecter à Mealie dans la même fenêtre.

Le jeton Mealie est conservé dans le stockage sécurisé du téléphone. **Réglages → Ouvrir Mealie complet** donne accès à l'interface web pour l'administration, les sauvegardes et les fonctions pas encore disponibles en natif.

## Documentation

- [Direction visuelle](docs/design.md) et [système de composants](docs/design-system.md) — HeroUI Native, Lucide, palette cuisine
- [Authentification et session](docs/authentication-session.md) — connexion directe, jeton, Cloudflare Access
- [Nutrition](docs/nutrition.md) — valeurs Mealie par portion, estimation Ciqual facultative
- [Catalogue d'illustrations](docs/catalogue.md) — génération, relecture et hébergement des images d'ingrédients et d'ustensiles
- [Parité fonctionnelle](docs/functional-parity.md) — ce que l'app couvre par rapport à Mealie web

## Crédits et licence

- [**Mealie**](https://github.com/mealie-recipes/mealie) — le gestionnaire de recettes auto-hébergé sans lequel cette app n'existerait pas. Mealie's n'est pas une publication officielle de Mealie.
- [**Norish**](https://github.com/norish-recipes/norish) — certains composants de l'interface en sont adaptés, sous licence AGPL-3.0.
- [**Mealie Go**](https://github.com/Vorisek-Labs/mealie-go) — la base d'origine de l'app, sous licence MIT ; sa notice est conservée dans [LICENSES/MIT-mealie-go.txt](LICENSES/MIT-mealie-go.txt).

Mealie's est distribué sous licence [GNU AGPL-3.0](LICENSE). Le code source complet de l'app et du CMS est ce dépôt. Les licences des composants tiers sont détaillées dans [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
