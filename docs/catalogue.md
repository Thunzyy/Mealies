# Catalogue d'illustrations

Les ingrédients et les ustensiles des recettes s'affichent avec une petite illustration détourée. Ces images ne viennent pas de votre serveur Mealie : elles forment un **catalogue commun**, partagé par toutes les installations de l'app et alimenté au fil de l'usage.

## Ce que voit l'utilisateur

- Un ingrédient ou un ustensile reconnu s'affiche avec son illustration, dans les recettes comme dans les courses.
- Un nom encore inconnu s'affiche avec une icône générique. Rien n'est deviné à partir d'un morceau de nom : « huile de sésame » n'emprunte pas l'image du sésame.
- Quand une nouvelle illustration est publiée, l'app la récupère seule, au démarrage ou au retour dans l'app (au plus une vérification toutes les cinq minutes). Les images consultées restent en cache sur le téléphone (64 Mio au plus), et les illustrations embarquées servent de secours hors connexion.

**Une image peut mettre du temps à apparaître.** Chaque nouvelle illustration est générée puis relue avant d'être publiée. Entre le moment où un nom manquant est repéré et celui où son image s'affiche, il peut se passer quelques heures, parfois quelques jours. Ce n'est pas une panne : l'icône générique reste affichée en attendant.

## Comment le catalogue grandit

```text
App ──(nom, type, langue)──▶ CMS du catalogue ──▶ analyse ──▶ génération ──▶ relecture ──▶ publication ──▶ App
```

1. **Proposition automatique.** À l'ouverture d'une recette, et à l'affichage des listes Réglages → Ingrédients et Ustensiles, l'app envoie au CMS les noms qui n'ont pas encore d'illustration. Seuls le nom, le type (ingrédient ou ustensile) et la langue de l'interface partent, par lots de 40 au plus. Les lignes d'ingrédients libres, le texte des recettes et les identifiants Mealie ne quittent jamais le téléphone.
2. **Analyse.** Le CMS regroupe les propositions et les compare au catalogue existant. Un modèle de langage décide si le nom est un synonyme ou une variante d'une fiche existante (« oignon nouveau » → Oignon), ou s'il faut créer une fiche, avec ses noms en français, anglais et allemand. Les produits dérivés restent distincts : l'huile de sésame n'est pas le sésame. Les cas douteux restent en vérification manuelle.
3. **Génération.** Pour une fiche sans image, un relais demande une illustration au fournisseur choisi dans les réglages du CMS : Codex, Grok Build (outil Imagine du compte Grok du PC, fond vert retiré par le relais), l'API OpenAI (PNG transparent natif) ou l'API Gemini (fond vert retiré par le relais). Le relais contrôle chaque PNG (transparence réelle, sujet entier avec marges, 512 pixels au plus) et le renvoie au CMS comme brouillon.
4. **Relecture et publication.** Un administrateur vérifie l'image et les traductions, puis enregistre la fiche : l'enregistrement la publie aussitôt. Ce qui arrive de l'analyse, de la génération ou d'une contribution reste en brouillon tant qu'il n'a pas été enregistré, et une fiche sans image reste en brouillon. « Régénérer l'image » marche aussi sur une fiche publiée : l'app garde la version publiée jusqu'à ce que la nouvelle image soit enregistrée. Supprimer une fiche l'efface définitivement, et elle disparaît de l'app ; les noms proposés qu'elle avait traités repassent en attente. Une image que plus aucune fiche, version conservée ou photo proposée n'utilise est effacée au bout de 7 jours (vérification toutes les heures). Une fiche déjà illustrée qui reçoit un nouvel alias garde son image : aucune nouvelle génération n'est demandée.

Les images générées sont marquées comme telles dans le catalogue, avec leur provenance. Elles sont illustratives : elles ne sont jamais envoyées sur votre serveur Mealie et ne modifient pas vos recettes.

## Héberger son propre catalogue

Le CMS est un Worker Cloudflare (D1 pour les données, R2 pour les images, Rate Limiting contre les abus), dans `cms/`. Le guide pas à pas (prérequis, `wrangler.production.jsonc`, migrations, secrets, déploiement, import depuis la banque publique) est dans [`cms/README.md`](../cms/README.md). Le contrat partagé entre l'app et le CMS (schémas, normalisation des noms, origine) vit dans `shared/catalogue-contract/` ; le CMS n'importe jamais `src/` (vérifié par `tests/codeBoundaries.test.ts`).

- Développement : `npm ci`, `npm run db:local`, `npm run build`, puis `npm run dev`. Créer un fichier `.dev.vars` ignoré par Git, avec des clés locales aléatoires d'au moins 32 caractères.
- Vérifications : `npm run check` et `npm test`.
- Déploiement : copier `wrangler.jsonc` en `wrangler.production.jsonc` (ignoré par Git), y mettre l'identifiant de votre base D1 et votre domaine, appliquer les migrations avec `npx wrangler d1 migrations apply DB --remote --config wrangler.production.jsonc`, définir les secrets avec `npx wrangler secret put <NOM> --config wrangler.production.jsonc`, puis lancer `npm run deploy`.
- Démarrer avec les images existantes : Réglages du CMS → « Banque publique » → « Importer les images manquantes » copie les images publiées de la banque publique, un bucket R2 public (`https://mealie-bank.pgnrd.fr`) que le CMS de référence tient à jour chaque minute après une publication, distinct du CMS lui-même (environ 600 images par heure : 5 images toutes les 30 secondes ; si la limite est atteinte, le panneau attend une minute puis reprend tant que la page reste ouverte). Les photos envoyées par les utilisateurs ne sont jamais importées et les fiches déjà présentes ne sont pas modifiées. Les fiches importées sont publiées à la fin de l'import, même s'il a été arrêté.
- Côté app, Réglages → Source des images → Mon CMS permet de saisir l'adresse https de votre catalogue ; seules les images de ce CMS sont alors utilisées, les illustrations embarquées servant de secours. `EXPO_PUBLIC_CATALOGUE_URL` fixe l'adresse par défaut à la compilation. HTTPS est requis en production ; une valeur vide désactive le service.

Notifications par e-mail : le CMS peut vous prévenir par e-mail des nouvelles propositions d'aliments, d'ustensiles et de photos (Réglages → « Notifications par e-mail »). L'envoi passe par un serveur SMTP (TLS sur le port 465, par défaut, ou STARTTLS sur le port 587 : si le serveur ne propose pas STARTTLS, le mot de passe et le message partent en clair ; le port 25 est bloqué par Cloudflare), selon le rythme choisi : immédiat, groupé toutes les N minutes ou récapitulatif quotidien. Rien n'est envoyé s'il n'y a aucune demande en attente, une demande déjà annoncée n'est pas répétée, et l'activation ne déclenche pas de message pour les demandes déjà présentes. Le mot de passe SMTP est enregistré sans jamais être réaffiché ; certains fournisseurs, comme Gmail, exigent un mot de passe d'application. Pour mettre à jour une instance déjà déployée, depuis `cms/` : appliquez d'abord la migration D1 avec `npx wrangler d1 migrations apply DB --remote --config wrangler.production.jsonc`, ajoutez ensuite `"triggers": { "crons": ["* * * * *"] }` à votre `wrangler.production.jsonc`, puis redéployez avec `npm run deploy`.

Le relais de génération tourne sur un PC (`cms/scripts/codex-relay.mjs`, installé par `cms/scripts/install-codex-relay.ps1`). Il n'ouvre aucun port entrant : il interroge le CMS, et les demandes attendent tant qu'il est éteint. Les clés des API d'images sont saisies dans le CMS, ne sont jamais réaffichées, et ne sont transmises au relais qu'au moment de traiter une demande, dans un en-tête.

## Limites et coûts

Le service plafonne lui-même son stockage et ses accès R2 (voir `cms/src/limits.ts`) : 5 Go et 10 000 images au plus, 4 Mio par fichier, 100 000 lectures et 1 000 écritures R2 par jour. Les propositions sont limitées à 5 requêtes par minute et par adresse. Chaque image générée par une API est facturée sur le compte du fournisseur ; le plafond quotidien du CMS limite le nombre de demandes, pas la facturation.
