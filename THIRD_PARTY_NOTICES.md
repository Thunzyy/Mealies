# Origine et licences

Depuis le 9 décembre 2026, Mealie's est distribué sous licence **GNU AGPL-3.0** (fichier `LICENSE`). Il est issu d'une adaptation de **Mealie Go** par Vorisek Labs, sous licence MIT ; le code d'origine reste couvert par sa notice MIT, conservée ci-dessous.

- Source : https://github.com/Vorisek-Labs/mealie-go
- Révision importée : `602dab635f2dcb7fb6d7431025a4ba3ad6f78da2`
- Import : 18 octobre 2026.
- La licence et l'attribution d'origine sont conservées intégralement dans `LICENSES/MIT-mealie-go.txt`.
- `src/`, les ressources initiales et la configuration Expo proviennent de cette base ; les adaptations locales sont identifiables dans l'historique Git.
- Le logo A5 de Mealie's reprend l'idée du tablier à sangle en M proposée par un utilisateur. La version en toile terracotta avec cuillère et fourchette a été créée avec OpenAI ImageGen. Les sources PNG sont `assets/brand/apron-a5.png` (transparent) et `assets/icon.png` (fond crème).
- Aucun fichier `.env`, aucune clé de signature, aucun secret ni compte de publication upstream n'a été importé.
- Identifiants de l'adaptation : `fr.pgnrd.mealiemobile`, slug `mealie-mobile`. Le nom de travail est **Mealie Mobile**.

Les applications Ghee, Meshi, Mela et Crouton sont des références de recherche. Leurs captures, marques et contenus ne sont pas réintégrés comme ressources de cette app. Mealie Mobile n'est pas une publication officielle de Mealie, de Vorisek Labs ou de ces éditeurs.

## Icônes et composants

- [Norish](https://github.com/norish-recipes/norish) : composants d'interface adaptés (fenêtres, cartes, contrôle segmenté, boutons), licence AGPL-3.0. Chaque fichier adapté le signale dans son en-tête.

- [Lucide](https://lucide.dev/) : `lucide-react-native` 1.59.0, licence ISC. Les icônes sont utilisées via la dépendance, dont la licence est conservée dans le paquet.
- [Material Design Icons](https://pictogrammers.com/library/mdi/) : le couteau et la fourchette du logo sont tirés du pictogramme `silverware-fork-knife`, celui du logo de Mealie, sous licence Apache-2.0, séparés et redressés. Copyright Pictogrammers.
- [HeroUI Native](https://github.com/heroui-inc/heroui-native) : `heroui-native` 1.0.10, licence Apache-2.0 selon les métadonnées du paquet installé. Ses composants sont adaptés au thème de Mealie Mobile sans changement de leur licence.

Les versions exactes des bibliothèques et de leurs dépendances figurent dans `package-lock.json`. Leurs licences et notices restent celles de leurs paquets respectifs.
