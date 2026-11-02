# Observatoire de la décentralisation — Plan de mise en place et architecture

Oct 19, 2026 · @Tonux Samb

## Synthèse

L'Observatoire est une instance autonome, avec son Directus, sa base et son site Nuxt, hébergée sur l'infrastructure Coolify mutualisée. Il sert d'atelier où l'équipe importe, contrôle et valide les données. Les données validées sont envoyées à vie-publique, qui en est le dépositaire et les rend réutilisables. L'Observatoire relit ensuite le détail depuis l'API de vie-publique pour ses analyses.

| Décision de l'atelier | Ce qu'elle implique techniquement |
| --- | --- |
| Plateforme indépendante, domaine distinct, infra mutualisée | Instance Observatoire complète (Directus, PostgreSQL, front Nuxt) déployée sur le même Coolify. L'équipe Observatoire n'a aucun accès à l'admin de vie-publique. |
| Données de travail sur vie-publique, réutilisables | Les données validées sont poussées dans le Directus de vie-publique par API, via un compte de service limité aux collections `obs_*`. Vie-publique devient la référence pour toute réutilisation : site, application mobile, open data. |
| L'Observatoire remonte les données détaillées depuis vie-publique | Le front Observatoire lit le détail publié dans l'API de vie-publique, côté serveur et avec cache. Il ne publie jamais directement depuis son atelier. |
| Vie-publique = dashboards simples | Vie-publique calcule et lit ses propres agrégats `obs_agg_*`. Chaque widget renvoie vers la page Observatoire correspondante. |
| Réutilisation des référentiels (collectivités, découpage, maires) | L'Observatoire lit les référentiels de vie-publique et en garde un miroir en lecture seule pour ses contrôles d'import. Toute donnée envoyée est rattachée à l'identifiant de la collectivité dans vie-publique. |
| Cartographie performante et réutilisable | Un banc d'essai de 2 semaines compare SVG, Canvas et tuiles vectorielles, puis livre un composant carte unique utilisé par les deux sites. |

Deux changements par rapport au dossier d'architecture du POC :

- **Front en Nuxt plutôt que Next.js.** Vie-publique tourne sur Nuxt (constaté sur le site). Aligner le front permet de partager composants et conventions.
- **Le Directus de l'Observatoire devient un atelier.** Il garde l'import, la validation, les contenus éditoriaux et les comptes, mais il n'est plus la source des données publiées. PostGIS n'est plus nécessaire : les géométries deviennent des fichiers statiques.

Principes retenus :

1. **Une donnée publiée a une seule adresse : vie-publique.** Pour les données, l'atelier ne sert de source à aucun site public ; le front Observatoire n'y lit que ses contenus éditoriaux.
2. **Un seul canal d'écriture vers vie-publique.** Le compte de service de l'Observatoire écrit uniquement dans `obs_*`, par mise à jour idempotente.
3. **Rien n'est envoyé sans validation.** Seules les données validées dans l'atelier partent vers vie-publique.
4. **Le public lit du pré-calculé ou du mis en cache.** Aucun front ne lance d'agrégation lourde sur l'API de vie-publique.

## Architecture cible

&#91;embedded content: architecture cible · 2 instances reliées par l'API vie-publique\]

Les deux instances ne communiquent que par l'API de vie-publique, dans trois sens : l'atelier **envoie** les données validées, vie-publique **fournit** les référentiels (et signale ses changements par webhook), le front Observatoire **lit** le détail publié. Personne de l'équipe Observatoire n'entre dans l'admin de vie-publique.

## Modèle de données : dépôt vie-publique et atelier Observatoire

Les données vivent à deux endroits aux rôles distincts. Vie-publique est le **dépôt** : il héberge les référentiels et les données validées, que tout le monde réutilise. L'Observatoire est l'**atelier** : il héberge les brouillons, les contrôles, le circuit de validation et ses contenus éditoriaux. Les noms des collections existantes de vie-publique sont à confirmer lors de l'audit (phase 0).

**Dans vie-publique : référentiels existants**

| Collection existante | Contenu constaté sur le site | Ajout demandé |
| --- | --- | --- |
| Régions | 14 régions | `code_officiel` |
| Départements | 46 départements | `code_officiel` |
| Collectivités (communes, villes) | 558 fiches : statut, région, département, arrondissement, population 2023, chef-lieu | `code_officiel` |
| Personnalités (catégorie maire) | 553 maires : nom, commune, date d'élection | aucun |

**Dans vie-publique : nouvelles collections `obs_*` (données validées, alimentées par l'Observatoire)**

| Collection | Contenu | Champs principaux |
| --- | --- | --- |
| `obs_indicateurs` | Catalogue des indicateurs | code, libellé, thème, unité, formule, périodicité |
| `obs_valeurs` | Valeur d'un indicateur pour une CT et une année | collectivité (M2O), indicateur (M2O), année, valeur, source |
| `obs_finances` | Détail budgétaire par CT et exercice | collectivité, année, section, nature, prévu, réalisé |
| `obs_gouvernance` | Fonctionnement des organes | collectivité, année, sessions tenues, date de vote du budget, compte administratif |
| `obs_population` | Séries historiques (2013, projections) | collectivité, année, valeur, source ANSD |
| `obs_sources` | Origine des données | organisme, document, date |
| `obs_publications` | Rapports et notes publiés | titre, type, région, fichier, date |
| `obs_agg_*` | Agrégats calculés par vie-publique | maille, année, indicateur, valeur |

Chaque ligne envoyée porte aussi `ref_observatoire` (son identifiant dans l'atelier), `version` et `envoye_le`. C'est ce qui rend l'envoi rejouable sans doublon et traçable jusqu'au fichier d'origine.

**Dans l'Observatoire : collections de l'atelier**

| Collection | Contenu |
| --- | --- |
| `miroir_regions`, `miroir_departements`, `miroir_collectivites` | Copie en lecture seule des référentiels de vie-publique, avec leur identifiant d'origine, rafraîchie chaque nuit et sur webhook |
| `atelier_imports` | Fichiers déposés, auteur, lignes lues et rejetées |
| `atelier_lignes_*` (finances, gouvernance, population, valeurs) | Données en cours, au statut `brouillon`, `a_valider` ou `valide` |
| `atelier_anomalies` | Écarts relevés par les contrôles et leur résolution |
| `atelier_correspondances` | Passage des noms trouvés dans les fichiers vers la collectivité de vie-publique |
| `atelier_envois` | Journal des envois vers vie-publique : lot, lignes, statut, erreurs |
| Contenus éditoriaux | Pages, analyses, actualités, brouillons de rapports |

**Rôles et accès**

| Où | Compte ou rôle | Droits |
| --- | --- | --- |
| Observatoire | Administrateur | Tout l'atelier, configuration des envois |
| Observatoire | Analyste | Import, saisie, correction des anomalies |
| Observatoire | Validateur | Validation ou rejet motivé, déclenchement de l'envoi |
| Vie-publique | Compte de service Observatoire | Écriture dans `obs_*` sauf `obs_agg_*`, lecture des référentiels |
| Vie-publique | Jeton de lecture du front Observatoire | Lecture des `obs_*` et des référentiels |

Point à réconcilier dès la phase 0 : le POC compte 601 CT, vie-publique en affiche 558. L'écart vient probablement des départements (CT au sens de l'Acte III) et de différences de découpage. Chaque CT du POC doit trouver sa fiche vie-publique avant tout envoi.

## Flux de données et réutilisation sur vie-publique

Toute donnée entre par l'atelier Observatoire, passe un contrôle automatique puis une validation humaine, et n'est envoyée à vie-publique qu'une fois validée. Les deux sites lisent ensuite la même donnée dans vie-publique.

**Cycle d'une donnée**

1. **Synchronisation des référentiels.** Chaque nuit, et sur webhook quand vie-publique modifie une collectivité, l'Observatoire met à jour ses miroirs.
2. **Dépôt.** L'analyste dépose un fichier Excel au gabarit standard (un gabarit par thème : finances, gouvernance, population) dans l'atelier.
3. **Contrôle automatique.** Un Flow appelle le service d'import (Python). Il rapproche chaque ligne d'une collectivité de vie-publique, contrôle types, bornes, doublons et cohérences (recettes/dépenses, réalisé ≤ prévu), puis écrit en `brouillon` avec les anomalies. C'est la logique du POC (2 058 anomalies et 175 alertes relevées), industrialisée.
4. **Correction.** L'analyste traite les anomalies et passe les lignes en `a_valider`.
5. **Validation.** Le validateur valide, ou rejette avec un motif, ce qui renvoie à l'étape 4.
6. **Envoi vers vie-publique.** Un Flow pousse les lignes validées par lots dans les `obs_*` de vie-publique. L'envoi met à jour la ligne si elle existe déjà (clé `ref_observatoire`), sinon la crée. Chaque lot est journalisé ; un échec est réessayé automatiquement puis signalé à l'administrateur.
7. **Recalcul dans vie-publique.** Un Flow de vie-publique recalcule les `obs_agg_*` concernés, purge son cache, puis notifie l'Observatoire par webhook pour qu'il purge le sien.
8. **Diffusion.** Le front Observatoire lit le détail dans l'API de vie-publique ; vie-publique affiche ses agrégats.

Une correction après envoi suit le même chemin : la ligne est corrigée et revalidée dans l'atelier, puis renvoyée avec un numéro de `version` supérieur. Vie-publique ne garde que la dernière version.

**Ce que vie-publique affiche, et où il renvoie**

| Page vie-publique | Bloc Observatoire | Lien vers l'Observatoire |
| --- | --- | --- |
| Accueil Collectivités territoriales | 3 à 4 chiffres nationaux (budget total réalisé, taux d'exécution moyen, part des CT ayant voté leur budget à temps) | Tableau de bord national |
| Fiche région | Carte choroplèthe simple sur un indicateur + classement des départements | Analyse régionale |
| Fiche commune | Carte « Chiffres clés » : 4 indicateurs de la dernière année publiée, avec évolution | Fiche détaillée de la CT |
| Fiche maire | Lien vers la fiche de sa collectivité | Fiche détaillée de la CT |

Convention de liens profonds : l'Observatoire reprend les slugs de vie-publique (`/collectivites/{slug}`), si bien qu'un lien se construit sans table de correspondance.

Les blocs sont fournis par un **layer Nuxt partagé** (`obs-widgets`) que vie-publique importe : même code, même style, une seule maintenance. Ils lisent uniquement `obs_agg_*` avec le jeton dédié.

## Cartographie

Hypothèse à confirmer par le banc d'essai : des cartes SVG pré-générées, coloriées côté client, couvrent les choroplèthes des deux sites ; MapLibre et des tuiles vectorielles ne servent que si une vue d'exploration zoomable est demandée.

**Options comparées**

| Option | Principe | Points forts | Limites |
| --- | --- | --- | --- |
| A. SVG pré-généré | Un fichier SVG par maille (national, région), produit au build ; chaque `<path>` porte le `code_officiel` et la couleur est appliquée par le composant | Aucune librairie carto, affichage immédiat, réutilisable partout (web, app mobile, export PDF), accessible au clavier | Projection figée, zoom limité à un déplacement de viewBox |
| B. SVG calculé dans le navigateur | TopoJSON + d3-geo dessinés côté client | Une seule géométrie pour toutes les mailles, projection libre | +40 à 60 Ko de JS, rendu plus lent sur mobile d'entrée de gamme |
| C. Canvas | Même données que B, dessinées sur un canvas | Tient des milliers d'objets | Survol et accessibilité à reconstruire, export moins net |
| D. Tuiles vectorielles | MapLibre GL + fichier PMTiles statique | Zoom continu, fond de carte, géométries fines | Librairie lourde, WebGL requis, surdimensionné pour une choroplèthe |

**Banc d'essai (2 semaines)**

Les quatre options sont montées sur la même page de test, avec la carte nationale des communes et un indicateur réel du POC. On mesure :

| Critère | Seuil proposé |
| --- | --- |
| Poids transféré (géométrie + JS, compressé) | < 200 Ko |
| Premier affichage sur Android d'entrée de gamme, 4G lente simulée | < 1,5 s |
| Fluidité du survol | Sans saccade sur ordinateur et mobile |
| Accessibilité | Navigation clavier, nom de la CT lu par un lecteur d'écran |
| Réutilisation | Fonctionne dans Nuxt, dans une page tierce (iframe), et en export PNG/PDF |

**Composant livré**

Quelle que soit l'option retenue, la carte est livrée une fois, sous forme de composant Vue exporté aussi en Web Component (`<obs-carte>`). Il accepte la maille, l'indicateur, l'année, la palette et une région de focus, et reçoit les valeurs sous la forme `{ code_officiel: valeur }`. Le même composant sert l'Observatoire, les widgets vie-publique, l'application mobile et une page `/embed/carte` intégrable par des partenaires.

**Pipeline géographique**

Un dépôt `onddl-geo` transforme les limites sources avec mapshaper : nettoyage, jointure sur `code_officiel`, simplification par maille, export TopoJSON et SVG. Les fichiers sont versionnés (`geo/2026.1/…`) et servis en statique avec un cache long. Les limites communales officielles manquent toujours : en attendant, les limites administratives OCHA (HDX) servent de base, et la carte s'arrête au département là où la commune n'est pas disponible.

## Infrastructure et déploiement mutualisés

L'Observatoire ajoute sur le Coolify mutualisé une instance complète, avec ses services, sa base et son domaine. Le seul lien avec vie-publique passe par son API, au moyen de deux comptes dédiés.

| Service | Instance | Statut | Point d'attention |
| --- | --- | --- | --- |
| Directus vie-publique | Vie-publique | Existant | Ajouter les collections `obs_*`, le compte de service, le Flow de recalcul et le webhook vers l'Observatoire ; activer le cache Redis s'il ne l'est pas |
| PostgreSQL vie-publique | Vie-publique | Existant | Sauvegarde avant chaque mise à jour du schéma `obs_*` |
| Front vie-publique (Nuxt) | Vie-publique | Existant | Importe le layer `obs-widgets` |
| Directus Observatoire (atelier) | Observatoire | Nouveau | Import, validation, envois, contenus, comptes |
| PostgreSQL + Redis Observatoire | Observatoire | Nouveau | Base de l'atelier, distincte de celle de vie-publique |
| Service d'import (Python) | Observatoire | Nouveau | Réseau interne, appelé par un Flow de l'atelier |
| Front Observatoire (Nuxt) | Observatoire | Nouveau | Lit l'API de vie-publique côté serveur, cache par page d'1 h purgé par webhook |
| Fichiers géographiques | Partagé | Nouveau | TopoJSON et SVG versionnés, servis en statique derrière le CDN |

**Sécurité**

- Deux comptes Observatoire dans vie-publique : un compte de service qui écrit dans `obs_*` (hors agrégats) et un jeton qui lit `obs_*` et les référentiels. Les deux sont utilisés côté serveur uniquement et n'arrivent jamais dans le navigateur.
- L'appel de vie-publique vers l'Observatoire (webhook) est signé par un secret partagé.
- Les comptes de l'atelier ont la double authentification obligatoire. L'équipe Observatoire n'a pas de compte dans l'admin de vie-publique.

**Environnements et migrations**

- Trois environnements par instance : développement, recette, production. L'atelier de recette envoie vers le vie-publique de recette, jamais vers la production.
- Les schémas `obs_*` (vie-publique) et de l'atelier sont versionnés dans Git (`directus schema snapshot` puis `schema apply`) : aucune modification à la main en production.
- Sentry, déjà utilisé par vie-publique, couvre aussi l'instance Observatoire ; le journal des envois sert de tableau de bord de la synchronisation.

## Plan de mise en œuvre

&#91;embedded content: planning · 6 phases, 4 jalons\]

Le socle de données et le banc d'essai carto avancent en parallèle dès la fin du cadrage ; le front démarre en janvier, une fois l'import pilote validé et l'option carto choisie. La période des fêtes est absorbée par la phase 2b.

| Phase | Contenu | Livrable de sortie |
| --- | --- | --- |
| 0 · Cadrage et audit | Audit du schéma Directus vie-publique, contrat d'API, réconciliation des 601 CT avec les 558 fiches, ajout de `code_officiel`, environnements de recette | Note d'audit, contrat d'API, table de correspondance complète, décisions signées |
| 1 · Socle de données | Dans vie-publique : collections `obs_*`, compte de service, Flow de recalcul. Dans l'atelier : miroirs, gabarits Excel, service d'import, validation, Flow d'envoi | Import des 20 communes pilotes (Kolda, Sédhiou, Ziguinchor) validé dans l'atelier et visible dans vie-publique |
| 2a · Banc d'essai carto | Quatre options mesurées sur les mêmes données | Rapport de mesures et option retenue |
| 2b · Composant carte | Pipeline `onddl-geo`, composant `obs-carte` en Vue et en Web Component, page `/embed/carte` | Composant publié et documenté |
| 3 · Front Observatoire | Accueil, fiches CT, comparateur, tableaux de bord thématiques, exports CSV et PDF, recherche, tous lus dans l'API vie-publique ; reprise des maquettes validées | Site complet en recette |
| 4 · Widgets vie-publique | Layer `obs-widgets` intégré aux pages Collectivités, régions, communes et maires | Blocs en recette sur vie-publique |
| 5 · Recette et pilote | Recette fonctionnelle, tests de charge et de reprise sur incident d'envoi, pilote utilisateurs, envoi des 283 CT ayant des données financières | Mise en ligne |

## Risques et décisions à prendre

Le risque principal devient la synchronisation entre les deux instances : une donnée validée dans l'atelier doit arriver dans vie-publique, une fois, dans sa dernière version. Les parades sont l'envoi idempotent, le journal des envois et un contrôle de concordance quotidien.

| Risque | Effet | Parade |
| --- | --- | --- |
| Envoi échoué ou partiel | Données validées absentes de vie-publique | Réessai automatique, journal des envois, contrôle de concordance quotidien (nombre de lignes et version par lot) |
| Indisponibilité de l'API vie-publique | Pages Observatoire vides | Cache par page côté Observatoire servi tant que l'API ne répond pas ; les envois attendent en file |
| Évolution du schéma vie-publique | Envois ou lectures cassés | Contrat d'API écrit pour `obs_*` et les référentiels, tests automatiques sur la recette avant toute mise en production |
| Charge supplémentaire sur l'API vie-publique | Ralentissement des deux sites | Agrégats pré-calculés, cache Redis et cache par page, envois par lots hors heures de pointe |
| Écart 601 CT (POC) contre 558 (vie-publique) | Données orphelines ou mal rattachées | Réconciliation complète en phase 0, aucune ligne envoyée sans collectivité rattachée |
| Limites communales officielles absentes | Carte arrêtée au département | Limites OCHA en attendant ; demande formelle à l'ANSD ou à la DGCL |
| Qualité hétérogène des fichiers régionaux | Indicateurs faux publiés | Gabarits standard, contrôles automatiques, validation humaine |

**Décisions attendues avant le démarrage (13 novembre 2026)**

- [ ] Nom de domaine de l'Observatoire
- [ ] Confirmation du front en Nuxt (alignement sur vie-publique)
- [ ] Accord de l'équipe vie-publique sur les collections `obs_*`, le compte de service, le webhook et l'ajout du champ `code_officiel`
- [ ] Contrat d'API entre les deux instances (collections, champs, fréquence, volumes)
- [ ] Référentiel de codes officiels retenu (ANSD ou DGCL)
- [ ] Licence Directus pour les deux instances (v11 BSL ou v12)
- [ ] Statut de la décision d'hébergement SENUM, qui devient sans objet si l'infrastructure vie-publique est conservée
- [ ] Référent protection des données
