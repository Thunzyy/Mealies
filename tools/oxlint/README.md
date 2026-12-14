# Oxlint anti-slop

Le dossier `anti-slop/` contient les règles génériques du plugin `install-anti-slop` utilisées par le projet.

- `oxlint` et `@oxlint/plugins` sont des dépendances de développement figées à `1.88.0`, versions vérifiées dans le registre npm lors de l'installation.
- `.oxlintrc.json` active les 15 règles génériques au niveau `error`. Les règles natives par défaut d'Oxlint restent actives.
- `npm run lint` analyse le code du projet, y compris `src/`, `tests/` et `plugins/`. Le plugin fourni et les sorties générées sont ignorés explicitement, sans ignorer globalement les dossiers cachés.
- Le `package.json` de ce dossier déclare seulement ces outils comme modules ES ; les configurations Expo et Babel à la racine restent inchangées.
- `allowImportingTsExtensions` permet de vérifier les imports `.ts` du plugin avec `tsc --noEmit`. Le plugin reste inclus dans le contrôle de types.

Utiliser Node 22.18.0 ou plus récent sur la branche Node 22 LTS : [le chargement TypeScript natif est activé par défaut à partir de cette version](https://nodejs.org/docs/latest-v22.x/api/typescript.html). Le minimum du paquet Oxlint seul ne suffit pas à charger ce plugin `.ts` sans option supplémentaire. La CI existante sélectionne le dernier Node 22.

L'installation ne migre pas le code applicatif. Ne pas désactiver les règles, ajouter des exclusions de code applicatif ou des assertions artificielles pour obtenir un résultat vert.
