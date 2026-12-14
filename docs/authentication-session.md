# Connexion durable et diagnostic Cloudflare

## Incident du 23 octobre 2026

L'erreur Android « SSL error: The date of the certificate is invalid » venait de l'horloge LDPlayer : PC UTC 2026-10-23 12:22, Android UTC 2026-10-22 23:11 (environ 13 heures de retard). Le certificat public mealie.example.com, vérifié par une connexion TLS stricte sur PC, est valable du 2026-10-23 04:52:17 UTC au 2027-01-21 05:51:08 UTC. Il était donc trop récent pour l'horloge Android. Correction locale via le service Android alarm set-time ; date UTC Android confirmée le 23 octobre à 12:23. Aucun contournement TLS, changement du certificat serveur ou règle Cloudflare affaiblie.

Le navigateur Cloudflare reste disponible, mais sa session Access est temporaire. Elle est distincte de la session Mealie et ne peut pas être prolongée indéfiniment par l'app. Aucun délai exact de la politique Cloudflare de ce serveur n'a été inspecté. Le passage à un jeton API ne résout pas une horloge incorrecte.

## Option mobile recommandée

Créer un jeton API Mealie dédié à l'app dans Profil > Jetons API, avec une expiration choisie par son propriétaire. Dans l'app : Connexion avec un jeton API ; pour une application derrière Access, saisir aussi les en-têtes de service CF-Access-Client-Id et CF-Access-Client-Secret si la politique Cloudflare existante les autorise. Un jeton API Mealie et un service token Cloudflare ont deux rôles distincts. Les valeurs sont saisies uniquement dans l'app et stockées dans SecureStore, jamais dans Git, les captures, les logs ou les messages.

Le jeton API est validé directement en HTTPS avec ses en-têtes, même si une ancienne session navigateur existe. Le mode navigateur n'est détaché qu'après validation réussie ; un candidat erroné ne doit pas effacer l'ancienne connexion. Le type de jeton est conservé en stockage sécurisé ; les anciens enregistrements sans type gardent le comportement session. Un ancien jeton API déjà remplacé par un JWT temporaire ne peut pas être reconstitué : il faut saisir une fois un jeton API valide via le formulaire dédié.

Ne jamais appeler auth/refresh sur un jeton API personnel : Mealie3.17 émet alors un JWT de session dont la durée dépend de TOKEN_TIME, pas un nouveau jeton API personnel. Les sessions navigateur/mot de passe continuent leur renouvellement existant. Les jetons API restent soumis à expiration/révocation, et les en-têtes Access à leur propre politique/expiration. Aucune règle Service Auth n'est créée ou modifiée par ce correctif.

## Sources et vérification

- [Mealie API tokens](https://mealie.io/documentation/getting-started/api-usage/)
- [Mealie3.17 auth refresh](https://github.com/mealie-recipes/mealie/blob/v3.17.0/mealie/routes/auth/auth.py)
- [Mealie3.17 durée du JWT](https://github.com/mealie-recipes/mealie/blob/v3.17.0/mealie/core/security/security.py)
- [Cloudflare service tokens](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/)
- [Cloudflare session durations](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/)
- [Meshi annonce les en-têtes proxy](https://apps.apple.com/ga/app/meshi-plan-mealie-appli/id6754854918) ; son code fermé n'a pas été inspecté.

Tests synthétiques : authTokenKind et mealieApiBoundary couvrent persistance, absence de refresh API, conservation du renouvellement session, validation native avec en-têtes, refus des redirections, détachement du navigateur au même serveur et restauration. Le correctif n'invente pas d'identifiants, ne lit pas les secrets du téléphone et n'effectue aucune authentification de production avec un jeton API.
