# Mode cuisine visible hors de l'app : Dynamic Island, Live Update Android et alarme de minuteur

Date : 2026-12-04 · Approche choisie : A (`expo-widgets` iOS + module natif Android + notification locale)

## Intention

Quand un utilisateur cuisine, il pose le téléphone, le verrouille ou passe dans une autre app. Il veut garder sous les yeux la recette en cours et son minuteur sans rouvrir Mealie Mobile : dans la Dynamic Island et sur l'écran verrouillé sur iPhone, et dans l'équivalent Android. Quand le minuteur se termine, il veut une **vraie alerte** (son et notification), même téléphone verrouillé.

Inspiration : un tweet montrant une reproduction open source de la Dynamic Island (`opencoredev/islandcn`). Elle n'est pas réutilisée : l'app doit utiliser les vraies surfaces système (ActivityKit sur iOS, notifications Android).

## Objectifs

1. Pendant le mode cuisine, une activité système affiche le nom de la recette, l'étape en cours (« Étape 3/7 » et son titre ou le début de son texte) et, si un minuteur est lancé, son décompte.
2. Le décompte défile seul (rendu par le système à partir de l'échéance), y compris quand l'app est suspendue.
3. À l'échéance, une notification locale sonne, même app suspendue, téléphone verrouillé ou processus arrêté.
4. Pause, reprise, remise à zéro, changement d'étape et fermeture se reflètent dans l'activité et dans l'alarme programmée.
5. Si le système ferme l'app pendant qu'un minuteur tourne, rien n'est perdu : l'île et l'alarme vont jusqu'au bout, et en rouvrant la recette le minuteur est restauré (en cours, en pause ou terminé) et reste contrôlable.
6. Rien ne casse dans Expo Go : la fonction y est simplement absente.

## Non-objectifs (v1)

- Contrôler le minuteur depuis l'île ou la notification (pause, +1 min) : pas de boutons.
- Plusieurs minuteurs simultanés.
- Mises à jour par push (APNs) de l'activité.
- Widgets d'écran d'accueil.
- Restaurer l'étape ou la liste d'ingrédients cochés après arrêt du processus (seul le minuteur est restauré).
- Ouvrir directement la recette ou l'étape en touchant l'activité (le toucher ouvre l'app, sans lien profond).

## Anti-objectifs (échec même si ça « marche »)

- Une alarme qui sonne pour un minuteur mis en pause, remis à zéro ou abandonné en quittant la recette, ou qui sonne deux fois.
- Une activité qui reste affichée après avoir quitté la recette sans minuteur actif, ou une activité fantôme au relancement de l'app.
- Une écriture quelconque vers Mealie : tout reste local.
- Une régression dans Expo Go, ou un plantage quand les permissions sont refusées.
- Afficher sur l'écran verrouillé autre chose que le nom de la recette, l'étape et le minuteur (pas d'ingrédients, pas de données de compte).

## Contraintes

- Expo SDK 58, React Native 0.88. Les modules natifs passent par `expo install`.
- iOS : `expo-widgets` 58.0.x, qui dépend de `@expo/ui` ~58.1. Il ajoute une cible d'extension `ExpoWidgetsTarget` (identifiant `fr.pgnrd.mealiemobile.ExpoWidgetsTarget`) et un App Group. Le texte du minuteur utilise `Text` d'Expo UI avec `timerInterval` + `countsDown` (et `pauseTime` en pause). Dynamic Island : iPhone 14 Pro et suivants ; les autres iPhone affichent seulement l'écran verrouillé.
- Android : `expo-widgets` ne gère pas les Live Updates. Il faut un module local `modules/cook-activity` (même structure que `modules/launcher-icon`) qui publie une notification permanente avec un chronomètre natif à rebours. Sur Android 16+ (API 36), elle demande la promotion en « Live Update » (pastille dans la barre d'état).
- Alarme : `expo-notifications` (déjà installé) avec un déclencheur à date fixe. Les rappels de repas n'annulent que leurs propres identifiants (préfixe `MEAL_REMINDER_PREFIX`), donc ils ne toucheront pas à l'alarme.
- Signature iOS : l'extension a besoin de son propre profil, et les deux identifiants ont besoin de la capacité App Groups. Le workflow Codemagic `ios-app-store` doit donc créer ou récupérer ces profils, comme il le fait déjà pour Push. `ios-sideloadly` produit une app non signée : Sideloadly re-signe l'extension (un identifiant d'app de plus sur un compte gratuit).
- Règles du projet à respecter : `AppAlert` pour toute confirmation, aucune écriture Mealie depuis le minuteur, la règle de confirmation existante pour quitter une recette avec un minuteur actif, les libellés traduits dans les dix langues (`src/i18n/locales`), et la palette chaude (caramel en clair, safran en sombre).
- Le minuteur doit aussi sonner en arrière-plan.

## Approches envisagées

| Approche | Pour | Contre |
|---|---|---|
| **A. `expo-widgets` (iOS) + module Android maison** — choisie | Module officiel aligné sur le SDK 58, mise en page en JS, peu de Swift à maintenir | Mise en page iOS limitée aux composants Expo UI |
| B. Extension SwiftUI écrite à la main (`@bacons/apple-targets`) + module Android | Contrôle total du rendu | Beaucoup plus de natif à maintenir, fragile à chaque montée de SDK |
| C. `expo-live-activity` (Software Mansion) + module Android | Le plus rapide à brancher | Modèle iOS figé, paquet tiers moins suivi |

La solution A a été retenue parce que c'est la voie officielle du SDK, avec le meilleur rapport entre rendu natif et code à maintenir.

## Conception

### Où vit l'état

`CookModeModal` reste monté tant que l'écran de recette l'est. Il détient l'étape courante (`stepIndex`) et le minuteur (`useCountdown`, avec une échéance `deadline`). Un nouveau hook `useCookActivity` y est branché. Il reçoit : visible ou non, nom de la recette, identifiant de la recette, étape courante et nombre d'étapes, état du minuteur (`status`, `deadline`, `remainingMs`, `durationMs`, `completionId`) et le libellé du minuteur s'il existe.

Toute la logique de décision est une **fonction pure** `planCookActivity(previous, next)` dans `src/lib/cookActivity.ts`. Elle renvoie les actions à exécuter (démarrer, mettre à jour ou terminer l'activité ; programmer ou annuler l'alarme) et le contenu à afficher. Elle est testée avec `tsx --test`. Le hook ne fait qu'exécuter ces actions via un adaptateur par plateforme.

### Cycle de vie de l'activité

- **Démarre** quand le mode cuisine s'ouvre.
- **Se met à jour** à chaque changement d'étape et de statut du minuteur. Pas de mise à jour à chaque seconde : le système fait défiler le décompte.
- **Mode cuisine fermé :** si le minuteur est en cours, en pause ou terminé, l'activité reste affichée et montre la recette et le minuteur. Si le minuteur est au repos, elle se termine.
- **Se termine** quand on quitte la recette (démontage du conteneur, après la confirmation existante si un minuteur est actif), ou quand le minuteur est remis à zéro alors que le mode cuisine est fermé.
- **Au lancement de l'app :** le coordinateur relit les minuteurs mémorisés (voir « Restauration ») et récupère l'activité existante (`getInstances()` sur iOS, notification active sur Android) au lieu d'en créer une autre. Une activité sans minuteur mémorisé est terminée. Un minuteur dont l'échéance est passée affiche « Minuteur terminé », puis l'activité se termine avec la politique de retrait par défaut.

### Contenu affiché

Tous les textes sont calculés et traduits côté app, puis passés comme propriétés : l'extension iOS n'a pas accès à i18n.

| Surface | Contenu |
|---|---|
| Écran verrouillé / bannière | Nom de la recette ; « Étape 3/7 · titre » ; décompte en gros si minuteur, sinon barre de progression des étapes |
| Île compacte gauche / droite | Icône du mode cuisine / décompte (ou « 3/7 » sans minuteur) |
| Île minimale | Décompte court ou icône |
| Île étendue | Nom de la recette, étape et son titre, décompte, libellé du minuteur |
| Pause | Valeur figée et icône pause ; l'état n'est pas signalé par la couleur seule |
| Terminé | « Minuteur terminé » (mis à jour au retour dans l'app). L'activité passe `staleDate = deadline` pour que le système la marque comme périmée à l'échéance. |

Android : titre = nom de la recette ; texte = étape ; chronomètre natif à rebours (`setUsesChronometer` + `setChronometerCountDown` + `setWhen(deadline)`) ; en pause, le temps restant en texte. Sur Android 16+, `setRequestPromotedOngoing(true)` et un texte court (le décompte ou « 3/7 ») pour la pastille. Canal silencieux dédié « Mode cuisine ».

### Alarme

- Programmée au démarrage ou à la reprise du minuteur, avec l'identifiant `cook-timer-alarm` (un seul minuteur à la fois). Déclencheur à date fixe = `deadline`. Le contenu donne le nom de la recette et le libellé du minuteur.
- Annulée en cas de pause, de remise à zéro, ou quand on quitte la recette avec abandon du minuteur. Elle est reprogrammée à la reprise. Programmer remplace toujours l'identifiant existant, donc l'alarme ne sonne jamais deux fois.
- Elle n'est **pas** annulée à l'arrêt du processus : elle sonne quand même. C'est voulu (de la nourriture est au four).
- Android : canal « Minuteur de cuisine », importance haute, son par défaut. iOS : niveau d'interruption `active` en v1 (le niveau `timeSensitive` demanderait un droit de plus ; il est prévu pour plus tard).
- App au premier plan à l'échéance : le gestionnaire existant affiche la bannière et joue le son, en plus du retour haptique existant.

### Restauration après arrêt du processus

- Chaque minuteur actif (en cours, en pause, ou terminé depuis moins d'une heure) est mémorisé dans AsyncStorage. La clé est limitée au serveur, au compte et à la recette (identifiant de recette, stable si la recette est renommée), comme les autres données locales. Contenu : `status`, `deadline` ou `remainingMs`, `durationMs`, libellé, nom de la recette, dernière étape affichée, identifiant d'alarme.
- L'écriture a lieu à chaque transition (démarrer, pause, reprendre, remettre à zéro, terminer) avant de programmer ou d'annuler l'alarme. Le minuteur affiché à l'écran reste la source de vérité ; ce qui est mémorisé n'en est que la copie.
- En rouvrant la recette, `useCountdown` démarre à partir de l'enregistrement (fonction pure `restoreCountdown(record, now)` : en cours → échéance conservée ; échéance passée → terminé ; en pause → temps restant). Le minuteur est alors contrôlable normalement, et l'annuler annule l'alarme.
- L'enregistrement est supprimé quand on remet à zéro, quand on quitte la recette en abandonnant le minuteur (confirmation existante), ou une heure après la fin. On ne restaure jamais un minuteur d'un autre compte ou serveur.
- L'étape courante et les ingrédients cochés ne sont pas restaurés.

### Permissions

- Au premier démarrage d'un minuteur, si la permission de notification n'a jamais été demandée, on la demande (avec le canal créé avant, comme pour les rappels).
- Si elle est refusée : le minuteur et l'activité fonctionnent quand même dans la mesure du possible, et une seule notice discrète via `AppAlert` indique que l'alerte ne sonnera pas, avec un lien vers les réglages. Pas de relance à chaque minuteur.
- Les Live Activities désactivées par l'utilisateur dans les réglages iOS rendent le démarrage silencieusement inopérant, sans erreur affichée.

### Expo Go et plateformes sans support

L'adaptateur détecte l'absence du module natif (`requireOptionalNativeModule` ou import protégé) et devient une version qui ne fait rien. L'alarme via `expo-notifications` reste active là où elle fonctionne.

### Build et configuration

- `app.json` : plugin `expo-widgets` avec un Live Activity nommé `CookActivity` et `groupIdentifier: group.fr.pgnrd.mealiemobile`. Plugin du module Android pour la permission `POST_PROMOTED_NOTIFICATIONS` si nécessaire.
- Codemagic `ios-app-store` : étape qui s'assure que les identifiants `fr.pgnrd.mealiemobile` et `.ExpoWidgetsTarget` ont App Groups (et Push pour l'app), puis qui crée ou récupère les deux profils App Store.
- `ios-simulator-smoke` : doit toujours compiler avec la cible d'extension.
- Build cible pour iPhone : **TestFlight / App Store** (workflow `ios-app-store`). Sideloadly doit seulement continuer à compiler ; la Live Activity n'y est pas garantie.
- **Étape manuelle unique (portail Apple Developer)** : créer l'App Group `group.fr.pgnrd.mealiemobile` et l'activer sur `fr.pgnrd.mealiemobile` et `fr.pgnrd.mealiemobile.ExpoWidgetsTarget` (identifiant à créer s'il n'existe pas). L'API App Store Connect ne peut pas créer l'App Group. Voir [la configuration iOS](../../ios-live-activity-setup.md). Codemagic crée ou récupère ensuite les deux profils et vérifie que Push et App Groups y sont présents, sans s'arrêter au premier profil déjà muni de Push.

## Vérification attendue

- Tests unitaires de `planCookActivity` : chaque transition (ouvrir, changer d'étape, démarrer, mettre en pause, reprendre, remettre à zéro, fermer, quitter, terminer) produit exactement les bonnes actions ; aucune alarme après pause, remise à zéro ou abandon.
- `npm run lint`, `npm run typecheck`, `npm test`, et `expo export` pour iOS et Android.
- Android : build de développement sur l'émulateur ou LDPlayer. On vérifie la notification permanente, le décompte, la pause, l'alarme téléphone verrouillé et la promotion sur une image Android 16.
- iOS : build simulateur Codemagic sur un iPhone avec Dynamic Island (captures compacte, étendue et écran verrouillé), puis essai sur iPhone via TestFlight.
- Restauration : tests unitaires de `restoreCountdown` et de la clé de stockage ; sur Android, minuteur lancé, app tuée depuis le gestionnaire de tâches, réouverture de la recette → décompte correct, alarme toujours programmée, annulation effective.
- Expo Go : le mode cuisine s'ouvre et le minuteur fonctionne sans erreur.

### Décisions à vérifier

- **Plusieurs recettes ouvertes** (A pousse B, onglets) : un coordinateur unique au niveau de l'app (`src/lib/cookActivity` + un module singleton) possède l'activité système. Chaque minuteur a sa propre alarme, `cook-timer-alarm-<identifiant de recette>` : démarrer un minuteur dans B ne supprime jamais celle de A ; un second écran de la même recette démarre sans minuteur et ne touche pas à celui du premier. L'activité affiche le dernier mode cuisine ouvert ou le dernier minuteur démarré. Quand celui-ci se termine, elle revient à un autre minuteur encore actif, s'il y en a un.
- **Précision de l'alarme Android** : la permission `SCHEDULE_EXACT_ALARM` est demandée au premier minuteur sur Android 12+, avec une seule explication via `AppAlert` et un lien vers le réglage système. Si elle est refusée, l'alarme reste inexacte (elle peut sonner en retard en veille profonde) et l'explication le dit. Pas de `USE_EXACT_ALARM`, que Google Play réserve aux apps d'alarme ou de minuteur.
- **Android après l'échéance, app suspendue** : la notification permanente utilise `setTimeoutAfter(reste)`. À l'échéance, elle disparaît et la notification d'alarme prend sa place. Au retour dans l'app, l'activité est republiée sans le minuteur si le mode cuisine est encore ouvert. Le chronomètre n'affiche ainsi jamais de temps négatif.

## Laissé au constructeur

Mise en page exacte et espacements dans Expo UI ; choix du symbole SF de l'île (Lucide ne peut pas être rendu dans l'extension WidgetKit ; Android utilise l'icône de notification monochrome existante) ; nom des canaux ; version exacte d'`androidx.core` requise pour l'API de promotion ; découpage du titre d'étape.
