# Observatoire numérique de la décentralisation (ONDDL)

Plateforme ouverte pour collecter, vérifier et publier les données des collectivités
territoriales du Sénégal : finances locales, gouvernance, équipements et services.
Elle outille l'Observatoire national de la décentralisation et du développement local
(ONDDL), porté par l'Agence de Développement Local (ADL).

Ce dépôt est un livrable de **Vie Publique Sénégal** dans le cadre de l'**Election Civic
Tech Fund (ECTF)** d'AfricTivistes.

> **Statut : environnement de qualification.** Une instance de démonstration tourne sur
> <https://demo.territoires.sn>. La mise en production attend la validation du partenariat
> avec l'ADL. Les données affichées sur la démonstration ne sont **pas** des publications
> officielles de l'ONDDL. Voir [Statut du projet](#statut-du-projet).

---

## Sommaire

- [Contexte et objectifs](#contexte-et-objectifs)
- [Publics](#publics)
- [Fonctionnalités](#fonctionnalités)
- [Indicateurs et données](#indicateurs-et-données)
- [Cartographie](#cartographie)
- [Sources de données](#sources-de-données)
- [Architecture](#architecture)
- [Démonstration](#démonstration)
- [Statut du projet](#statut-du-projet)
- [Installation locale](#installation-locale)
- [Déploiement](#déploiement)
- [Documentation](#documentation)
- [Contribuer](#contribuer)
- [Licences](#licences)
- [Soutien](#soutien)

## Contexte et objectifs

Les données sur les collectivités territoriales sénégalaises (budgets, comptes
administratifs, fonctionnement des conseils, équipements) existent surtout dans des
classeurs Excel régionaux, produits par les Agences régionales de développement (ARD).
Leurs formats varient, et ils restent difficiles à comparer et à réutiliser.

L'Observatoire vise à :

- **rassembler** ces données dans un circuit unique, avec un dépôt de fichiers et une
  saisie en ligne ;
- **contrôler** chaque valeur : rattachement à une collectivité du référentiel officiel,
  détection des anomalies, puis validation humaine par une seconde personne ;
- **publier** uniquement les données validées, avec leur source et leur version, dans
  un dépôt réutilisable (l'API de [vie-publique.sn](https://vie-publique.sn)) ;
- **rendre lisibles** ces données au public : fiches par collectivité, carte,
  comparaisons et documents sources.

## Publics

| Public | Usage |
| --- | --- |
| Citoyens, société civile, médias, partenaires | Consulter les fiches, la carte, les comparaisons et les documents ; signaler une erreur |
| Équipes de l'ONDDL et des ARD (analystes, validateurs) | Déposer les fichiers régionaux, saisir les indicateurs, corriger les anomalies, valider et publier |
| Réutilisateurs de données | Lire les données publiées dans l'API vie-publique ou dans les instantanés JSON |

## Fonctionnalités

Cette section ne décrit que ce qui est implémenté dans le code de ce dépôt.

### Site public

| Page | Contenu |
| --- | --- |
| `/` Accueil | Recherche d'une collectivité, chiffres clés, publications à la une, dernières mises à jour |
| `/territoires` | Liste filtrable des collectivités (région, type, présence de données) |
| `/territoires/<id>` | Fiche d'une collectivité, en cinq onglets : synthèse, finances (prévu et réalisé, ratios, export CSV), gouvernance et services, transparence, documents. Impression et export PDF par le navigateur |
| `/carte` | Carte choroplèthe par département, région ou pôle territorial ; choix de l'indicateur et de l'année ; plein écran avec animation dans le temps ; export CSV |
| `/finances` | Agrégats régionaux et ratios de structure pour une année |
| `/comparer` | Comparaison de 2 à 4 collectivités sur un indicateur, sans classement |
| `/indicateurs` | Catalogue des 21 indicateurs, avec leur définition et leur couverture |
| `/annuaire` | Annuaire des maires, issu du référentiel vie-publique |
| `/documents`, `/publications` | Catalogue des documents sources, rapports thématiques et synthèses régionales, avec une proposition de citation |
| `/a-propos` | Présentation de l'ONDDL et de la démarche |

N'importe quel visiteur peut **signaler une erreur** sur une donnée. Le signalement est
traité dans l'espace de gestion.

### Espace de gestion (`/gestion`, accès authentifié)

- **Dépôt de fichiers** Excel régionaux (finances, gouvernance, indicateurs), traités
  automatiquement. Le traitement produit un rapport et liste les anomalies.
- **Saisie en ligne** des indicateurs non financiers (publication du budget,
  équipements…).
- **Alertes** : justification ou correction des anomalies, rapprochement d'un nom de
  collectivité inconnu.
- **Circuit de validation** en quatre étapes : soumis, contrôlé, vérifié, publié. Le
  validateur doit être une autre personne que le déposant.
- **Calcul des indicateurs** financiers, qui suivent ensuite le même circuit de
  validation.
- **Signalements** du public, gestion des **documents** sources, **journal** des
  actions et des envois.

L'administration avancée (comptes, rôles, contenus) se fait dans l'atelier Directus.

## Indicateurs et données

Le catalogue compte **21 indicateurs** (`IND-01` à `IND-21`). Il est défini dans
[`atelier/05-catalogue-indicateurs.mjs`](atelier/05-catalogue-indicateurs.mjs).

| Famille | Indicateurs | Mode |
| --- | --- | --- |
| Population | IND-01 population de référence (ANSD) | Référentiel |
| Finances locales | IND-02 à IND-08, IND-13 à IND-17 : recettes réalisées, ressources propres, transferts, taux de réalisation et d'exécution, investissement par habitant, ratios de structure | Calculés à partir des lignes financières validées |
| Transparence et participation | IND-09 publication du budget, IND-10 publication des comptes, IND-11 concertations documentées | Saisis |
| Équipements et services | IND-12, IND-18 à IND-21 : écoles, établissements, postes de santé | Saisis |

Les règles de calcul, les contrôles et le modèle de données sont détaillés dans
[docs/methodologie.md](docs/methodologie.md).

## Cartographie

Les cartes sont dessinées en **SVG** directement dans la page, sans bibliothèque
cartographique ni fond de tuiles. Elles couvrent les 14 régions et 45 départements. Les
contours, simplifiés et pré-projetés, sont dérivés de
[geoBoundaries](https://www.geoboundaries.org/) (gbOpen SEN ADM1/ADM2, CC BY 4.0) et
stockés dans [`front/server/assets/geo.json`](front/server/assets/geo.json).

Ces limites ne sont **pas officielles**. Les limites communales ne sont pas encore
disponibles : la carte s'arrête donc au département, et les valeurs départementales
sont agrégées à partir des communes.

## Sources de données

| Donnée | Producteur | Entrée dans la plateforme |
| --- | --- | --- |
| Finances locales (prévu et réalisé, par chapitre) | Synthèses régionales des ARD | Dépôt de fichiers Excel |
| Gouvernance (sessions, délibérations, personnel…) | Synthèses régionales des ARD | Dépôt de fichiers Excel |
| Indicateurs saisis | ONDDL / ADL | Gabarit Excel ou saisie en ligne |
| Référentiel territorial (régions, départements, communes, noms, maires) | vie-publique (décrets publiés au Journal officiel) | Lecture de l'API vie-publique |
| Population | ANSD (RGPH) | Lecture de l'API vie-publique |
| Contours cartographiques | geoBoundaries (CC BY 4.0) | Fichier statique |

Chaque valeur publiée porte son **document source** et son **édition**.

## Architecture

```
            ┌──────────────── Instance Observatoire (ce dépôt) ────────────────┐
Équipes ──▶ │  front /gestion ──▶ Directus « atelier » ──▶ service de données   │
ONDDL/ARD   │  (Nuxt)             (import, validation)    (Python : contrôles,  │
            │                     PostgreSQL + Redis       calculs, envois)      │
            └───────────────────────────────────────────────────┬──────────────┘
                                         données validées (API) │  ▲ référentiels
                                                                 ▼  │
                                               vie-publique (Directus, dépôt de référence)
                                                                 │
                         instantanés JSON ◀── service de données ┘
                                │
Public ──▶ site Nuxt ──▶ 1. instantanés JSON (fichiers statiques derrière un CDN)
                         2. API vie-publique (lecture directe)
                         3. atelier (secours : lignes validées)
```

| Service | Rôle | Technologie |
| --- | --- | --- |
| `front` | Site public et espace de gestion (application monopage avec routes serveur) | Nuxt 3, Node 20 |
| `directus` | Atelier : imports, validation, contenus, comptes, Flows | Directus 11 |
| `donnees` | Lecture des fichiers, contrôles, calcul des indicateurs, envois, génération des instantanés | Python 3.12, FastAPI |
| `fichiers` | Service des instantanés JSON, en-têtes de cache | Caddy 2 |
| `postgres`, `redis` | Base et cache de l'atelier | PostgreSQL 16, Redis 7 |
| `backup` | Sauvegardes quotidiennes de la base | postgres-backup-local |

Principes retenus :

1. Seules les données validées sortent de l'atelier.
2. vie-publique est le dépôt de référence des données publiées.
3. Le public lit des données pré-calculées ou mises en cache.
4. Le site reste servi si vie-publique est indisponible.

Pour le détail, voir [docs/methodologie.md § Résilience](docs/methodologie.md#8-architecture-de-résilience).

## Démonstration

- Site : <https://demo.territoires.sn>

L'environnement de qualification lit l'**instance de test** de vie-publique. Les
données sont chargées partiellement, à partir de fichiers régionaux de l'ONDDL, et
n'ont pas valeur de publication officielle. L'espace de gestion est réservé aux comptes
de l'équipe.

Pour essayer la plateforme complète, espace de gestion compris, sur son propre poste et
avec des données fictives, voir [Installation locale](#installation-locale).

## Statut du projet

| Élément | État |
| --- | --- |
| Circuit import → contrôles → validation → envoi vers vie-publique | Implémenté |
| Site public (fiches, carte, finances, comparaison, annuaire, documents, publications) | Implémenté, en qualification |
| Espace de gestion | Implémenté, en qualification |
| Calcul des indicateurs financiers (IND-02 à IND-08, IND-13 à IND-17) | Implémenté |
| Indicateurs de transparence (IND-09 à IND-11) | Saisie disponible, collecte en cours |
| Mise à jour automatique sur signal de vie-publique (webhook) | Spécifiée ([docs/webhooks-vie-publique.md](docs/webhooks-vie-publique.md)), **pas encore implémentée** : régénération planifiée chaque nuit à la place |
| Agrégats départementaux, régionaux et nationaux pré-calculés dans les instantanés | Non implémentés : calculés à la volée par le site |
| Limites communales officielles | Non disponibles |
| Démonstration autonome avec données fictives (`make demo`) | Disponible (voir [méthodologie § 11](docs/methodologie.md#11-jeux-de-données-de-démonstration)) |
| Tests automatisés | **Absents** : `make demo` sert de test de bout en bout manuel |
| Production | En attente de la validation du partenariat avec l'ADL |

## Installation locale

### Démonstration avec des données fictives

Seul prérequis : Docker avec Compose v2 (Docker Desktop, OrbStack ou Docker Engine), sous
macOS, Windows ou Linux. Aucun compte ni fichier privé n'est nécessaire.

```bash
make demo
```

Sans `make` :

```bash
docker compose -f docker-compose.yml -f docker-compose.demo.yml --env-file demo/demo.env up -d --build
docker compose -f docker-compose.yml -f docker-compose.demo.yml --env-file demo/demo.env run --rm demo
```

La commande construit la pile, crée les territoires de quatre régions de démonstration,
puis importe les classeurs de trois d'entre elles (Kolda, Sédhiou, Ziguinchor, dans
`demo/synthese/`). Ces classeurs passent par les contrôles habituels, puis sont validés et
publiés **automatiquement** : l'option `--demo-valider` est réservée aux instances locales.

| Adresse | Contenu | Connexion (démonstration uniquement) |
| --- | --- | --- |
| http://localhost:3000 | Site public | — |
| http://localhost:3000/gestion | Espace de gestion | `analyste@example.com` ou `validateur@example.com`, mot de passe `demo-local` |
| http://localhost:8055 | Atelier Directus | `admin@example.com` / `admin-local` |

Les régions et départements portent leur vrai nom, pour s'afficher sur la carte. Les
communes, les personnes, la population et les montants sont **fictifs**.

Pour essayer un import, déposer `demo/a-importer/SYNTHESE KAFFRINE FL.xlsx` dans l'espace
de gestion (thème Finances, région Kaffrine). Ce fichier contient volontairement des
erreurs à corriger.

### Environnement de l'équipe

Cet environnement utilise le référentiel réel, copié de l'instance de test de
vie-publique. Il demande un accès à vie-publique et les fichiers régionaux de l'ONDDL.

Les deux parcours sont décrits dans [docs/installation-locale.md](docs/installation-locale.md).

## Déploiement

La pile se déploie avec Docker Compose sur un serveur unique : 4 vCPU, 8 Go de RAM et
80 Go de disque suffisent pour démarrer.

- [docs/deploiement.md](docs/deploiement.md) : principes, variables, CDN, vérifications
  et exploitation.
- [DEPLOIEMENT-COOLIFY.md](DEPLOIEMENT-COOLIFY.md) : procédure pas à pas avec
  Coolify, utilisée par Vie Publique.

## Documentation

| Document | Contenu |
| --- | --- |
| [docs/methodologie.md](docs/methodologie.md) | Données, contrôles, modèle, indicateurs, instantanés, résilience, réplication, limites |
| [docs/installation-locale.md](docs/installation-locale.md) | Installation sur un poste de développement |
| [docs/deploiement.md](docs/deploiement.md) | Déploiement et exploitation |
| [DEPLOIEMENT-COOLIFY.md](DEPLOIEMENT-COOLIFY.md) | Procédure Coolify pas à pas |
| [docs/indicateurs-gouvernance.md](docs/indicateurs-gouvernance.md) | Lecture des synthèses de gouvernance |
| [docs/Gabarits de dépôt des données – Observatoire ONDDL.md](<docs/Gabarits de dépôt des données – Observatoire ONDDL.md>) | Gabarits de dépôt des fichiers |
| [docs/webhooks-vie-publique.md](docs/webhooks-vie-publique.md) | Spécification des webhooks attendus de vie-publique |
| [docs/diagrammes/](docs/diagrammes/) | Diagrammes d'architecture, de flux et d'infrastructure (Excalidraw) |
| [LICENCES-TIERS.md](LICENCES-TIERS.md) | Composants et données de tiers |

## Contribuer

Les contributions sont bienvenues : voir [CONTRIBUTING.md](CONTRIBUTING.md). Pour
signaler une vulnérabilité, ne pas ouvrir de ticket public : voir
[SECURITY.md](SECURITY.md).

## Licences

Copyright (C) 2026 Vie Publique Sénégal

Le code de ce dépôt est distribué sous licence GNU Affero General Public License, version 3
uniquement (`AGPL-3.0-only`). Le texte complet est dans [LICENSE](LICENSE). Toute version
modifiée mise à disposition sur un réseau doit proposer son code source à ses utilisateurs.

Cette licence ne couvre pas les éléments suivants :

| Élément | Licence |
| --- | --- |
| Contours cartographiques (`front/server/assets/geo.json`) | Dérivés de geoBoundaries, CC BY 4.0 : attribution obligatoire |
| Données fictives de démonstration (`demo/`) | Générées pour ce dépôt par `demo/generer-classeurs.py` |
| Données publiées (finances, gouvernance, indicateurs, documents) | Définies par leurs producteurs (ADL/ONDDL, ARD, ANSD) : **à préciser** |
| Polices (Public Sans, IBM Plex Mono) | SIL Open Font License, chargées depuis Google Fonts |
| Directus (image Docker, non incluse dans ce dépôt) | BSL 1.1 : ce n'est pas un logiciel open source au sens de l'OSI. Vérifier ses conditions d'usage avant tout déploiement |

Liste complète : [LICENCES-TIERS.md](LICENCES-TIERS.md). Détails dans
[docs/methodologie.md § 14](docs/methodologie.md#14-licences).

## Soutien

Ce projet est réalisé par Vie Publique Sénégal avec le soutien de l'**Election Civic
Tech Fund** d'**AfricTivistes**.
