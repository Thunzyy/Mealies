<p align="center">
  <img src="assets/brand/app-logo.png" alt="Mealie's apron logo" width="144" />
</p>

<h1 align="center">Mealie's</h1>

<p align="center"><strong>A mobile client for your self-hosted Mealie server</strong></p>

<p align="center">
  <a href="https://apps.apple.com/app/id6841128239"><img src="docs/readme/app-store-badge.svg" alt="Download on the App Store" height="52" align="middle" /></a>
  <a href="https://play.google.com/store/apps/details?id=fr.pgnrd.mealiemobile"><img src="docs/readme/google-play-badge.png" alt="Get it on Google Play" height="77" align="middle" /></a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue.svg" alt="AGPL-3.0 license" /></a>
  <a href="https://mealie.io"><img src="https://img.shields.io/badge/for-Mealie-E58325" alt="Made for Mealie" /></a>
  <img src="https://img.shields.io/badge/Expo%20SDK-58-000020?logo=expo&amp;logoColor=white" alt="Expo SDK 58" />
  <img src="https://img.shields.io/badge/React%20Native-TypeScript-111213" alt="React Native with TypeScript" />
</p>

Plan meals at home, check the shared list at the grocery store and follow a recipe at the stove. **Mealie's** connects directly to [Mealie](https://mealie.io) on Android and iPhone. Your recipes live on your own server, and edits sync through the Mealie API.

[Get started](#get-started) · [Screenshots](#screenshots) · [Features](#features) · [Documentation](#documentation) · [Privacy](https://gist.github.com/Thunzyy/462d3cadb989946d8526a821e5f16089)

## Screenshots

### Android

<table>
  <tr>
    <td width="33%"><img src="docs/readme/google-play/01-home.jpg" alt="Today’s meals above the recipe library" width="285" /></td>
    <td width="33%"><img src="docs/readme/google-play/02-recipe.jpg" alt="Lemon Salmon with adjustable servings and cooking time" width="285" /></td>
    <td width="33%"><img src="docs/readme/google-play/03-week.jpg" alt="Breakfast, lunch and dinner in the weekly meal plan" width="285" /></td>
  </tr>
  <tr>
    <td width="33%"><img src="docs/readme/google-play/04-ingredients.jpg" alt="Basil Farfalle ingredients and nutrition for one serving" width="285" /></td>
    <td width="33%"><img src="docs/readme/google-play/05-shopping.jpg" alt="Market Day shopping list grouped by aisle" width="285" /></td>
    <td width="33%"><img src="docs/readme/google-play/06-cooking.jpg" alt="Guided cooking with a ten-minute pasta timer" width="285" /></td>
  </tr>
</table>

### iPhone

<table>
  <tr>
    <td width="33%"><img src="docs/readme/iphone/01-home.jpg" alt="Today’s meals above the recipe library" width="285" /></td>
    <td width="33%"><img src="docs/readme/iphone/02-recipe.jpg" alt="Lemon Salmon with adjustable servings and cooking time" width="285" /></td>
    <td width="33%"><img src="docs/readme/iphone/03-week.jpg" alt="Breakfast, lunch and dinner in the weekly meal plan" width="285" /></td>
  </tr>
  <tr>
    <td width="33%"><img src="docs/readme/iphone/04-ingredients.jpg" alt="Basil Farfalle ingredients and nutrition for one serving" width="285" /></td>
    <td width="33%"><img src="docs/readme/iphone/05-shopping.jpg" alt="Market Day shopping list grouped by aisle" width="285" /></td>
    <td width="33%"><img src="docs/readme/iphone/06-cooking.jpg" alt="Guided cooking with a ten-minute pasta timer" width="285" /></td>
  </tr>
</table>

[Browse the recipe library](docs/readme/iphone/07-library.jpg) · [Photo and illustration credits](docs/release/photos.md)

## Get started

Download Mealie's from the [App Store](https://apps.apple.com/app/id6841128239) or [Google Play](https://play.google.com/store/apps/details?id=fr.pgnrd.mealiemobile). You'll need a [Mealie server](https://docs.mealie.io/documentation/getting-started/installation/installation-checklist/) that your phone can reach. To try the app first, use [Mealie’s public demo](https://demo.mealie.io) and the credentials on its sign-in page.

1. Enter your server address, such as `https://mealie.example.com`, and tap **Connect**.
2. Sign in with your Mealie account or API token. If your server uses Cloudflare Access, choose **Sign in with browser**, complete the access check and sign in to Mealie in the same window. Custom proxy headers are available under **Advanced**.
3. Open a recipe to adjust the servings, add its ingredients to a list or start cooking.

The app keeps your Mealie token in your phone’s secure storage. For backups, administration and other web features, go to **Settings → Open full Mealie**.

## Features

| What you want to do | How it works |
| --- | --- |
| Find a recipe | Search by name, filter by category or tag, browse favorites and organize recipes into cookbooks. Choose a grid, compact list or detailed list. |
| Add a recipe | Write your own or import one from a URL. Edit ingredients and steps, then add photos and attachments. |
| Adjust portions | Change the serving count to scale ingredient quantities. Check the tools you need and see nutrition per serving when available. |
| Cook step by step | Check off ingredients, follow one instruction at a time and start a timer from a step. |
| Plan the week | Schedule breakfast, lunch, dinner and snacks. See today’s meals above your recipe library. |
| Shop together | Send ingredients to a shared list, see who added each item and divide the shopping between household members. |

Choose a color palette and follow your device’s appearance or switch between light and dark modes. The interface supports English, French, German, Spanish and Portuguese.

### Ingredient and kitchen tool images

Mealie's uses a shared image catalog. When an ingredient or tool is missing, the app sends its name, type and interface language to the catalog. Recipes, quantities and Mealie identifiers stay out of these requests.

The catalog matches aliases and translations to existing entries. For new entries, it generates an illustration and checks its background, framing and size before publication. Until a match is available, the app shows an icon. These images appear in the app without changing your recipes on the server.

See the [catalog guide](docs/catalogue.md) for details on reviewing images and hosting your own catalog.

## Documentation

- [Visual design](docs/design.md) and [component guide](docs/design-system.md)
- [Authentication and sessions](docs/authentication-session.md)
- [Nutrition and optional Ciqual estimates](docs/nutrition.md)
- [Image catalog](docs/catalogue.md)
- [Feature comparison with the Mealie web app](docs/functional-parity.md)

## Credits and license

Mealie's is an independent, unofficial client for [Mealie](https://github.com/mealie-recipes/mealie). It is not affiliated with the Mealie team.

Some interface components are adapted from [Norish](https://github.com/norish-recipes/norish) under AGPL-3.0. The original app was based on [Mealie Go](https://github.com/Vorisek-Labs/mealie-go). Its [MIT notice](LICENSES/MIT-mealie-go.txt) is included in this repository.

The app and CMS source code are available under the [GNU AGPL-3.0](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for dependency licenses.
