# Tester Mealie mobile sur Android

## Lancement quotidien

Double-cliquer sur **Mealie mobile - Android** sur le Bureau. Le lanceur démarre le téléphone virtuel, attend Android, démarre Expo en arrière-plan et ouvre le projet dans Expo Go. Un nouveau double-clic réutilise le téléphone et le serveur déjà lancés. Le démarrage à froid peut prendre environ une minute ; les instantanés Quick Boot sont désactivés après un blocage constaté de leur restauration. Les applications et leurs données restent conservées.

Le serveur utilise **127.0.0.1:8087**. `adb reverse` relie le téléphone virtuel au serveur local : aucun tunnel public ni compte Expo/Google n'est nécessaire. Les modifications du code se rechargent dans le téléphone.

Le script retrouve le projet depuis son propre emplacement. Si le dossier est déplacé, recréer le raccourci avec `scripts/create-android-shortcut.ps1`.

```powershell
# Émulateur + application
.\scripts\start-android.ps1

# Téléphone seul
.\scripts\start-android.ps1 -EmulatorOnly

# Arrêter le téléphone dédié et le serveur Expo de ce projet
.\scripts\stop-android.ps1
```

Fermer simplement la fenêtre Android laisse le serveur de développement actif pour la prochaine ouverture. `stop-android.ps1` arrête les deux. Les autres émulateurs et services sont préservés.

## Configuration de référence

| Élément | Configuration |
| --- | --- |
| SDK Android | `%LOCALAPPDATA%\Android\Sdk` |
| Émulateur Android | 36.3.10 avec WHPX |
| Téléphone dédié | `Mealie_Mobile`, profil Pixel 5, 1080 × 2340 |
| Image Android | Android 16, API 36.1, Google Play x86_64, révision 4 |
| Ressources | 4 cœurs virtuels, 3 Go RAM, partition de données 8 Go |
| Graphismes | GPU hôte ; `-GpuMode swiftshader_indirect` disponible si nécessaire |
| Expo Go | 58.0.6, compatible avec Expo SDK 58 |
| Port Expo | 8087, indépendant des autres projets |
| Raccourci | `%USERPROFILE%\Desktop\Mealie mobile - Android.lnk` |

L'audio est désactivé par défaut. Pour tester le son, fermer le téléphone puis lancer `start-android.ps1 -EnableAudio`. Caméra, son, notifications et performances réelles restent à tester sur téléphones physiques.

## Reproduire la préparation

Installer Android Studio, Android Emulator et l'image **Android 36.1 / Google Play / x86_64** dans son SDK Manager. Accepter soi-même les licences demandées. Installer Node.js compatible avec le projet, puis :

```powershell
.\scripts\setup-android.ps1
.\scripts\start-android.ps1
```

`setup-android.ps1` crée le téléphone dédié s'il est absent, configure ses ressources, prépare l'APK Expo Go et crée le raccourci. Il ne supprime aucun téléphone. Le lanceur installe les dépendances avec `npm ci` si elles manquent et qu'un fichier de verrouillage est présent ; sinon il utilise `npm install`. Il ne modifie pas les fichiers `.env`.

L'APK vient du lien de téléchargement affiché par [Expo pour SDK 58](https://expo.dev/go?device=false&platform=android&sdkVersion=58), vers la [release officielle Expo Go 58.0.6](https://github.com/expo/expo-go-releases/releases/tag/Expo-Go-58.0.6) (dernière release 58 fournie en APK). Son SHA-256 correspond au champ `digest` de cette release GitHub :

```text
d15a4e02fc97ac4d86b8bfa4bde9dad377359fa26a42f40ff84a1f718bd70fb8
```

Le lanceur réinstalle cet APK si la version d'Expo Go présente sur le téléphone virtuel n'est pas une 58.x.

Les fichiers téléchargés et journaux restent dans `%LOCALAPPDATA%\MealieMobile`, hors Git. Ne pas mettre à jour Expo Go seul vers un SDK différent de celui du projet.

## Dépannage

Les journaux sont dans `%LOCALAPPDATA%\MealieMobile\logs` : `launcher.log`, `emulator.out.log`, `emulator.err.log`, `expo-8087.out.log` et `expo-8087.err.log`. Le raccourci affiche une explication si le lancement échoue.

- **Port occupé** : le lanceur vérifie le chemin du processus et refuse de réutiliser un autre projet. Choisir `-MetroPort 8088` au besoin.
- **Écran noir ou redémarrages Android** : vérifier les deux fichiers `.android\avd\Mealie_Mobile.ini` et `.android\avd\Mealie_Mobile.avd\config.ini`. La cible doit être `target=android-36.1`. Une cible `android-0` peut provoquer des crashs de SurfaceFlinger. `setup-android.ps1` corrige cette configuration du téléphone dédié. Ce problème est décrit dans le [signalement des images GitHub Actions](https://github.com/actions/runner-images/issues/14484).
- **Problème graphique distinct** : fermer le téléphone, puis essayer `start-android.ps1 -GpuMode swiftshader_indirect`.
- **Expo Go vide** : il n'est pas nécessaire de se connecter à Expo. Le raccourci ouvre directement l'URL du projet quand le serveur répond.
- **Cloudflare** : les sessions du navigateur Windows ne sont pas automatiquement partagées avec l'application Android. L'authentification doit être réalisée dans le flux prévu par l'application.

Les [instructions Expo pour Android](https://docs.expo.dev/workflow/android-studio-emulator/) et la [documentation de lancement Android Emulator](https://developer.android.com/studio/run/emulator-commandline) expliquent les outils utilisés. Le simulateur iOS nécessite macOS. Sous Windows, utiliser Expo Go sur un iPhone physique.

## Vérifications du 18 octobre 2026

- Accélération : `emulator -accel-check` annonce WHPX installé et utilisable.
- Téléphone : `adb devices -l` présente `Mealie_Mobile` en état `device`, et `sys.boot_completed=1`.
- Stabilité après correction `android-0` : PID de SurfaceFlinger inchangé pendant plusieurs contrôles, tampon des crashs vide, capture d'écran Android valide.
- Expo Go : installation `Success`, package `host.exp.exponent`, `versionName=57.0.9`, `versionCode=444`.
- Raccourci créé et ses cible, arguments et dossier de travail relus.
- `start-android.ps1 -EmulatorOnly` réutilise correctement le téléphone déjà démarré.
- Le vrai raccourci Bureau démarre Android à froid (21 secondes observées), puis le serveur Expo et le projet. Écoute HTTP vérifiée sur `127.0.0.1:8087`, redirection `adb reverse` active, bundle Android chargé. Le processus enfant conserve Fast Refresh ; il supprime son éventuel mode CI et privilégie IPv4 pour `localhost`.
- Second lancement complet : même téléphone et même processus Metro, sans doublon. Un service de test occupant un autre port a été refusé et laissé intact.
- Après correction d'une dépendance native incompatible avec Expo Go dans l'application, l'écran de connexion Mealie Mobile en français et la page Cloudflare Access de `mealie.example.com` ont été affichés. Aucun identifiant n'a été saisi pendant cette vérification.

### Validation avec le serveur réel

Le propriétaire du serveur a lui-même terminé Cloudflare Access et la connexion Mealie dans l'émulateur. Aucun mot de passe, jeton ou stockage d'authentification n'a été lu pour ces tests. Les captures restent hors Git dans `%LOCALAPPDATA%\MealieMobile\evidence` ; les heures ci-dessous sont celles de Paris.

| Parcours | Résultat observé | Preuve locale |
| --- | --- | --- |
| Recettes natives | 27 recettes chargées avec leurs photos | `02-recipes.png`, 22:23 |
| Recherche « saumon » | 4 recettes avec photos | `03-search-saumon.png`, 22:24 |
| Reprise de session | Après arrêt forcé d'Expo Go puis relance du projet, les 27 recettes et photos réapparaissent sans nouvelle connexion ; contrôle répété après le dernier correctif web | `04-restored-session.png`, 22:25 ; `20-final-session-restored.png`, 22:39 |
| Détail recette | Photo, durées, 2 portions, nutrition et ingrédients visibles pour « Saumon riz brocoli citron » | `05-recipe-detail.png`, `06-ingredients-original.png`, 22:26 |
| Planning | Semaine du 12 au 18 affichée, créneaux du jour sélectionné vides, aucune action d'ajout | `09-planning.png`, 22:31 |
| Courses | Écran des quatre listes existantes consulté ; aucune case cochée pendant cette reprise | `10-shopping-lists.png`, 22:31 |
| Livres | État vide correctement affiché ; aucun livre créé | `11-cookbooks.png`, 22:31 |
| Confirmation d'ajout corrigée | Choisir une liste affiche le nom de la recette, de la liste et 2 portions. « Annuler » revient au choix de liste ; le second « Annuler » ferme ce choix. « Ajouter » n'a pas été pressé | `17-confirmation.png`, `18-confirmation-cancelled.png`, 22:37 |
| Mealie complet | Web authentifiée affichée à la bonne taille après correction du zoom initial ; recettes et photo visibles, titre et notice adaptés, aucun indicateur de chargement restant | `21-mealie-web-fixed.png`, 22:40 |
| Retour à l'application | « Retour à l'app » ferme le web et affiche les paramètres natifs ; onglet Recettes ensuite avec 27 recettes et photos | `22-web-back-native.png`, `23-final-native-recipes.png`, 22:41 |

La reprise de session valide le transport authentifié de cette session, pas l'expiration future de Cloudflare ni tous les modes d'authentification. La relance finale a d'abord laissé le lanceur Android visible ; une seconde ouverture du lien Expo a affiché le projet, sans crash enregistré ni reconnexion. Les contrôles de portions et le mode cuisine ne sont pas validés en interaction. Les écritures volontaires, les fonctions d'administration, les pièces jointes et iOS sur téléphone restent à tester. Ces observations ne prouvent pas la parité fonctionnelle complète avec Mealie web.

### Incident pendant la validation

La session de test n'a **pas** été entièrement en lecture seule. Vers 22:27, des coordonnées devenues obsolètes après défilement et des actions rapprochées ont sélectionné une liste et déclenché l'ajout des ingrédients de « Saumon riz brocoli citron » à « Courses Life Cockpit 2026-06-25 → 2026-06-30 ». L'alerte de succès a été conservée dans `incident-shopping-list-add.png`. La recette affichait 2 portions ; l'appel utilisait une unité de recette. La fusion éventuelle avec des articles préexistants n'est pas connue, faute de relevé préalable de la liste.

L'incident a été signalé immédiatement. Le choix explicite a été **« Laisser la liste ainsi »**. Aucune suppression ou tentative de retour arrière n'a été effectuée. Le code a ensuite reçu une confirmation explicite avant l'écriture ; le parcours « Annuler » décrit ci-dessus a été testé sur l'émulateur. Les tests repris ont utilisé un état d'interface frais avant chaque action et se sont limités aux consultations et à l'annulation.

Attention aux noms de captures exploratoires : `07-ingredients-scaled.png` montre le choix de liste, `08-steps.png` montre des ingrédients, `12-mealie-web.png` montre « Que puis-je cuisiner ? », et `19-final-cold-restore.png` montre le lanceur Android. Elles ne constituent pas des preuves de modification des portions, de mode cuisine, de navigation web réussie ou de session restaurée.
