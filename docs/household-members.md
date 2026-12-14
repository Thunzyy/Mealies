# Membres du foyer — issue 50

La section **Membres du foyer** apparaît dans Réglages pour un administrateur. Elle affiche les membres du foyer connecté, permet de les actualiser et propose **Ajouter un membre**. Un utilisateur ordinaire ne voit pas cette section ; le serveur conserve aussi son contrôle d’accès administrateur.

Le formulaire demande le nom affiché, le nom d’utilisateur, une adresse e-mail valide et un mot de passe initial d’au moins huit caractères, qui ne peut pas être composé uniquement d’espaces. Le mot de passe est transmis tel que saisi ; les espaces autour des autres champs sont retirés. Le foyer est affiché comme destination fixe. L’action crée un compte ordinaire dans ce foyer, sans droit d’administration, de gestion, d’invitation ou d’organisation.

Les contrôles réutilisent `ActionButton`, `FormField`, `FormDialog`, `AppIcon` et `AppAlert`. Ils suivent le thème courant et les traductions françaises et anglaises. L’annulation ferme le formulaire et efface le brouillon. Pendant l’enregistrement, la fermeture et les actions concurrentes sont désactivées.

## Contrat Mealie 3.17

| Étape | Requête et condition |
| --- | --- |
| Lire les membres | `GET /api/households/members?perPage=-1`, limité au foyer courant par Mealie |
| Vérifier l’autorisation avant création | `GET /api/users/self`, avec contrôle du compte, du statut administrateur et des UUID de groupe et de foyer |
| Détecter un doublon visible | Nouvelle lecture des membres ; comparaison du nom d’utilisateur et de l’e-mail sans distinction de casse |
| Créer le compte | Un seul `POST /api/admin/users` après validation et soumission explicite |
| Confirmer | Réponse de création validée, puis présence du même compte et des mêmes UUID dans une nouvelle lecture des membres |

Le corps de création contient `username`, `fullName`, `email`, `password`, `authMethod: "Mealie"`, ainsi que les **noms exacts** `group` et `household` du profil fraîchement relu. Cette route attend des noms, contrairement aux champs `groupId` et `householdId` utilisés pour vérifier la portée. `admin`, `canInvite`, `canManage`, `canManageHousehold` et `canOrganize` sont tous forcés à `false` ; ces options ne sont pas proposées dans le formulaire.

Les doublons hors du foyer restent contrôlés par le serveur : un HTTP 409 devient un message de compte existant. Un refus explicite HTTP 403 devient un message de permission insuffisante. Une réponse vide, malformée, perdue ou incohérente, ou l’absence de confirmation dans la relecture, conserve le statut **non confirmé**. La création peut alors avoir été appliquée : l’app actualise les membres et demande de vérifier avant de recommencer. Elle ne rejoue jamais le POST automatiquement.

## Protection de la session et des identifiants

La validation locale précède toute requête. Un verrou synchrone protège les doubles appuis. Chaque requête conserve le serveur, le jeton et l’identité de l’écran capturés ; un changement de compte, de foyer, de focus ou un démontage invalide l’opération et ses résultats tardifs. Un changement détecté avant le POST empêche l’écriture. Une création déjà envoyée ne peut pas être annulée en changeant d’écran : son résultat doit être vérifié dans le foyer concerné.

Le mot de passe reste dans le brouillon en mémoire. Il est effacé à la fermeture, après une erreur de soumission et lors d’un changement d’identité ; il n’est pas enregistré dans les préférences ou les comptes mémorisés. Le profil de retour élimine un éventuel champ de mot de passe renvoyé par le serveur. Les messages d’erreur sont des textes fixes traduits : les réponses brutes de validation, susceptibles de recopier les champs soumis, ne sont jamais présentées à l’utilisateur.

Mealie ne propose pas ici de membre fictif constitué seulement d’un nom. La création nécessite un vrai compte et ses identifiants ; aucune adresse n’est inventée. Le mot de passe initial n’est pas associé à un changement obligatoire à la première connexion. Le parcours n’envoie pas d’invitation ou d’e-mail et ne modifie pas les droits d’un compte existant.

## Lien avec les courses

Les mêmes comptes du foyer alimentent le choix des personnes dans les [courses partagées](shopping-collaboration.md). Le suivi d’ajout, l’attribution et la dernière prise enregistrée dans l’app restent distincts de la gestion des comptes. Créer un membre ne modifie aucun article de courses et n’invente aucun historique.

## Sources et vérification

- [Création des utilisateurs par l’administrateur](https://github.com/mealie-recipes/mealie/blob/v3.17.0/mealie/routes/admin/admin_management_users.py)
- [Schémas UserIn et UserOut](https://github.com/mealie-recipes/mealie/blob/v3.17.0/mealie/schema/user/user.py)
- [Résolution des noms de groupe et de foyer](https://github.com/mealie-recipes/mealie/blob/v3.17.0/mealie/db/models/users/users.py)
- [Liste des membres du foyer](https://github.com/mealie-recipes/mealie/blob/v3.17.0/mealie/routes/households/controller_household_self_service.py)
- [Formulaire officiel et longueur minimale du mot de passe](https://github.com/mealie-recipes/mealie/blob/v3.17.0/frontend/app/composables/use-users/user-form.ts)

Les créations de membres, l’attribution d’articles et le redémarrage ont été vérifiés sur un appareil Android avec de vrais comptes de test.
