<p align="center">
  <img src="assets/brand/app-logo.png" alt="Mealie's apron logo" width="144" />
</p>

<h1 align="center">Mealie's</h1>

<p align="center"><strong>A mobile client for your self-hosted Mealie server</strong></p>

<p align="center">
  <a href="https://apps.apple.com/app/id6841128239"><img src="assets/readme/app-store-badge.svg" alt="Download on the App Store" width="120" align="middle" /></a>
  <a href="https://play.google.com/store/apps/details?id=fr.pgnrd.mealiemobile"><img src="assets/readme/google-play-badge.png" alt="Get it on Google Play" width="154" align="middle" /></a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue.svg" alt="AGPL-3.0 license" /></a>
  <a href="https://mealie.io"><img src="https://img.shields.io/badge/for-Mealie-E58325" alt="Made for Mealie" /></a>
  <img src="https://img.shields.io/badge/Expo%20SDK-58-000020?logo=expo&amp;logoColor=white" alt="Expo SDK 58" />
  <img src="https://img.shields.io/badge/React%20Native-TypeScript-111213" alt="React Native with TypeScript" />
</p>

Plan meals at home, check the shared list at the grocery store and follow a recipe at the stove. **Mealie's** connects directly to [Mealie](https://mealie.io) on Android and iPhone. Your recipes live on your own server, and edits sync through the Mealie API.

<p align="center">
  <a href="https://github.com/user-attachments/assets/34c1e407-6db3-475f-8dfd-d8a3fe9121e7">
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcset="assets/readme/tour-cover.webp" />
      <img src="assets/readme/tour.webp" width="360" alt="Watch the 30-second Mealie's tour with sound" />
    </picture>
  </a>
</p>

## Screenshots

<table>
  <tr>
    <td width="33%"><img src="assets/readme/iphone/01-home.jpg" alt="Today’s meals above the recipe library" width="285" /></td>
    <td width="33%"><img src="assets/readme/iphone/02-recipe.jpg" alt="Lemon Salmon with adjustable servings and cooking time" width="285" /></td>
    <td width="33%"><img src="assets/readme/iphone/03-week.jpg" alt="Breakfast, lunch and dinner in the weekly meal plan" width="285" /></td>
  </tr>
  <tr>
    <td width="33%"><img src="assets/readme/iphone/04-ingredients.jpg" alt="Basil Farfalle ingredients and nutrition for one serving" width="285" /></td>
    <td width="33%"><img src="assets/readme/iphone/05-shopping.jpg" alt="Market Day shopping list grouped by aisle" width="285" /></td>
    <td width="33%"><img src="assets/readme/iphone/06-cooking.jpg" alt="Guided cooking with a ten-minute pasta timer" width="285" /></td>
  </tr>
</table>

## Get started

Download Mealie's from the [App Store](https://apps.apple.com/app/id6841128239) or [Google Play](https://play.google.com/store/apps/details?id=fr.pgnrd.mealiemobile). You'll need a [Mealie server](https://docs.mealie.io/documentation/getting-started/installation/installation-checklist/) that your phone can reach. To try the app first, use [Mealie’s public demo](https://demo.mealie.io) and the credentials on its sign-in page.

1. Enter your server address, such as `https://mealie.example.com`, and tap **Connect**.
2. Sign in with your Mealie account or API token. If your server uses Cloudflare Access, choose **Sign in with browser**, complete the access check and sign in to Mealie in the same window. Custom proxy headers are available under **Advanced**.
3. Open a recipe to adjust the servings, add its ingredients to a list or start cooking.

The app keeps your Mealie token in your phone’s secure storage.

## Features

### What Mealie's adds on your phone

| Feature | How it works |
| --- | --- |
| **Household notifications** | Choose which changes to recipes, shopping lists and meals trigger a push notification when someone else in your household uses Mealie's. See who added what, the recipe or list name and a photo when available. If you have items assigned to you on a list, you can get alerts when someone assigns an item, removes an assignment or moves an item in or out of the cart. |
| **Self-hosted services** | Use the shared services or host your own [image catalog CMS](cms/README.md) and [push relay](push-relay/README.md). Configure each address independently in Settings. |
| **Meal reminders** | Set a weekly reminder to plan your meals. Get an alert at mealtime, 15 minutes before or when you need to start cooking based on the recipe’s duration. |
| **Daily nutrition goals** | Set targets for calories, protein, carbs and fat. Compare each day’s planned meals with your targets and see where nutrition data is missing. You can also log your weight and follow your progress. |
| **Random meal plans** | Keep the meals you’ve picked and shuffle the rest of the week. **Balance with my goals** uses recipe nutrition to find combinations that bring each day closer to your targets. Enable **Double portions** to let the planner suggest a second serving when it helps. |
| **Nutrition estimates** | When a recipe has no nutrition data, estimate values per serving from ingredients matched to the Ciqual food database. Review the estimates in the recipe editor before saving. |
| **AI-generated recipe images** | Generate an image of the finished dish or an individual cooking step in the recipe editor. Preview it, try again or add it to your recipe. You can also generate a cover automatically for new recipes without a photo. |
| **Shared shopping** | Choose a default list and see who added each item. Drag one item or a whole selection onto a household member’s name to split up the shopping. |
| **Cooking timers** | Start a timer from a recipe step. Follow the current step and countdown on your iPhone’s Lock Screen or Dynamic Island, or in an ongoing Android notification. |
| **Home screen widgets** | Check your next meal, today’s menu or how many calories you have left to plan without opening the app. |

### Recipes and meal planning

- **Find a recipe.** Search by name, filter by category or tag, browse favorites and organize recipes into cookbooks. Switch between a grid, a compact list and a detailed list.
- **What Can I Make?** Select the ingredients and tools you have on hand to find matching recipes and see what’s missing.
- **Build your collection.** Write a recipe or import one from a URL. Edit ingredients and steps, then add photos and attachments.
- **Plan the week.** Schedule breakfast, lunch, dinner and snacks. Open today’s meals directly from the top of your recipe library.
- **Cook step by step.** Adjust servings to scale ingredient quantities, send ingredients to a shopping list and check off what you’ve prepared as you cook.

Choose a color palette and follow your device’s appearance or switch between light and dark modes. The interface supports English, French, German, Spanish and Portuguese.

### Ingredient and kitchen tool images

Mealie's uses a shared image catalog. When an ingredient or tool is missing, the app sends its name, type and interface language to the catalog. Recipes, quantities and Mealie identifiers stay out of these requests.

The catalog matches aliases and translations to existing entries. For new entries, it generates an illustration and checks its background, framing and size before publication. Until a match is available, the app shows an icon. These images appear in the app without changing your recipes on the server.

## License

Mealie's is an independent, unofficial client for [Mealie](https://github.com/mealie-recipes/mealie). It is not affiliated with the Mealie team.

The app and CMS source code are available under the [GNU AGPL-3.0](LICENSE).
