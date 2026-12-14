# Live Activity iOS : configuration unique du portail Apple

Le mode cuisine s'affiche dans la Dynamic Island et sur l'écran verrouillé grâce à une extension widget (`ExpoWidgetsTarget`, générée par `expo-widgets`). L'app et l'extension partagent un **App Group**. L'API App Store Connect utilisée par Codemagic ne sait pas créer un App Group ni l'associer à un identifiant : cette étape se fait une seule fois à la main.

## Étapes (developer.apple.com → Certificates, Identifiers & Profiles)

1. **Créer l'App Group**
   Identifiers → bouton **+** → **App Groups** → Continue.
   - Description : `Mealie Mobile`
   - Identifier : `group.fr.pgnrd.mealiemobile`
   → Continue → Register.
2. **Identifiant de l'extension** (s'il n'existe pas encore)
   Identifiers → **+** → **App IDs** → **App** → Continue.
   - Description : `Mealie Mobile Widgets`
   - Bundle ID (Explicit) : `fr.pgnrd.mealiemobile.ExpoWidgetsTarget`
   → Continue → Register. Codemagic le crée aussi tout seul si besoin ; le créer ici évite seulement un aller-retour.
3. **Activer l'App Group sur l'app**
   Identifiers → `fr.pgnrd.mealiemobile` → cocher **App Groups** → **Configure** → cocher `group.fr.pgnrd.mealiemobile` → Continue → **Save** (confirmer la modification).
4. **Activer l'App Group sur l'extension**
   Identifiers → `fr.pgnrd.mealiemobile.ExpoWidgetsTarget` → même manipulation que l'étape 3.
5. Lancer le workflow Codemagic **`ios-app-store`** depuis la branche voulue (démarrage manuel).

## Ce que fait Codemagic ensuite

`scripts/codemagic-ios-profiles.sh` installe deux profils App Store :

- « Mealies Mobile App Store Push » pour l'app (Push + App Group) ;
- « Mealies Mobile Widgets App Store » pour l'extension (App Group).

Un profil créé avant l'activation de l'App Group n'a pas le bon droit : il est supprimé et recréé. Si l'App Group n'a pas été associé (étapes 3–4), le script s'arrête avec un message qui renvoie vers ce document.

## Remarques

- La Live Activity n'existe pas dans Expo Go : il faut l'app compilée (TestFlight).
- L'IPA Sideloadly continue de se construire, mais la Live Activity n'y est pas garantie (re-signature de l'extension et de l'App Group par un compte gratuit).
- Dynamic Island : iPhone 14 Pro et suivants. Les autres iPhone affichent la Live Activity sur l'écran verrouillé seulement.
- Réglages iOS → Mealie Mobile → **Activités en direct** doit rester activé.
