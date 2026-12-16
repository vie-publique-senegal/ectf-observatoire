# Installation locale

Deux parcours sont possibles :

| Parcours | Pour qui | Données |
| --- | --- | --- |
| [A. Démonstration](#a-démonstration-make-demo) (`make demo`) | Toute personne qui veut essayer ou évaluer la plateforme | Fictives, incluses dans le dépôt |
| [B. Environnement de l'équipe](#b-environnement-de-léquipe-orbstack) (OrbStack) | Équipe qui travaille sur les données réelles | Référentiel de l'instance de test vie-publique, fichiers de l'ONDDL |

Les identifiants de [`demo/demo.env`](../demo/demo.env) et de
[`.env.local.example`](../.env.local.example) sont **fictifs et réservés au poste
local**. Ne jamais les réutiliser sur un serveur.

## A. Démonstration (`make demo`)

**Prérequis** : Docker avec Compose v2 (Docker Desktop, OrbStack ou Docker Engine), sous
macOS, Windows ou Linux. `make` est facultatif. Aucun compte vie-publique ni fichier privé
n'est nécessaire.

```bash
make demo
```

Sans `make` :

```bash
docker compose -f docker-compose.yml -f docker-compose.demo.yml --env-file demo/demo.env up -d --build
docker compose -f docker-compose.yml -f docker-compose.demo.yml --env-file demo/demo.env run --rm demo
```

[`docker-compose.demo.yml`](../docker-compose.demo.yml) démarre la pile dans un projet
Docker séparé (`onddl-demo`), avec un faux vie-publique. Les ports ne sont ouverts que sur
`127.0.0.1`. Le conteneur `demo` lance ensuite [`demo/charger.mjs`](../demo/charger.mjs).
Ce script refuse toute adresse non locale, puis enchaîne les étapes suivantes :

1. schéma du faux vie-publique et territoires de [`demo/territoires.json`](../demo/territoires.json) ;
2. schéma, rôles, Flows, catalogue d'indicateurs (validé d'office) et comptes de
   démonstration de l'atelier, puis copie du référentiel dans l'atelier ;
3. import des classeurs de [`demo/synthese/`](../demo/synthese) avec les contrôles
   habituels, puis validation et publication **automatiques**
   (`06-charger-regions.mjs --demo-valider`, sans règle des quatre yeux, refusé hors
   instance locale) ;
4. génération des instantanés.

La commande peut être relancée : ce qui existe déjà est conservé.

| Adresse | Contenu | Connexion |
| --- | --- | --- |
| http://localhost:3000 | Site public | — |
| http://localhost:3000/gestion | Espace de gestion | `analyste@example.com` ou `validateur@example.com`, mot de passe `demo-local` |
| http://localhost:8055 | Atelier Directus | `admin@example.com` / `admin-local` |
| http://localhost:8056 | Faux vie-publique | `admin@example.com` / `admin-local` |
| http://localhost:8080/instantanes/manifest.json | Instantanés générés | — |

Un port déjà pris se change dans `demo/demo.env`.

Pour essayer le circuit complet, déposer
[`demo/a-importer/SYNTHESE KAFFRINE FL.xlsx`](<../demo/a-importer/SYNTHESE KAFFRINE FL.xlsx>)
dans l'espace de gestion, page **Imports** (thème Finances, région Kaffrine). Ce fichier est
volontairement imparfait, pour faire apparaître des anomalies. Le validateur doit ensuite
être un autre compte que celui de l'analyste qui a déposé le fichier.

| Commande | Effet |
| --- | --- |
| `make demo-logs s=donnees` | Journaux d'un service |
| `make demo-down` | Arrête la démonstration (les données sont conservées) |
| `make demo-reset` | Supprime la démonstration et ses données |

Les classeurs fictifs sont produits par
[`demo/generer-classeurs.py`](../demo/generer-classeurs.py). Le tirage est fixe : deux
exécutions donnent les mêmes montants.

## B. Environnement de l'équipe (OrbStack)

Ce parcours installe la pile sur un Mac de l'équipe, avec le référentiel réel.

### 1. Prérequis

| Outil | Usage |
| --- | --- |
| Docker avec Compose v2 | Pile applicative |
| [OrbStack](https://orbstack.dev) (macOS) | Parcours documenté : domaines HTTPS `*.orb.local` sans configuration |
| `make` | Raccourcis du [Makefile](../Makefile) |
| Node.js 20 ou plus | Scripts d'administration `atelier/*.mjs` et `vie-publique/*.mjs` (lancés depuis le poste, avec `node --env-file`) |

Pour un premier démarrage, prévoir environ 4 Go de RAM libre pour Docker.

Dans OrbStack, menu Settings → Network : l'option « Allow access to container domains &
IPs » doit être active (c'est le réglage par défaut). Accepter le certificat OrbStack à la
première ouverture d'une adresse `https://…orb.local`.

### 2. Ce que contient la pile locale

La surcharge [`docker-compose.orbstack.yml`](../docker-compose.orbstack.yml) ajoute à la
pile commune les éléments suivants :

- un **faux vie-publique** : un second Directus (service `vp`, profil `vp-local`) avec sa
  base `vp_local`, pour travailler sans l'instance réelle ;
- des **domaines HTTPS locaux** ;
- des **jetons statiques** posés au premier démarrage, pour ne rien créer à la main ;
- l'**accès direct** à PostgreSQL depuis le poste ;
- la **désactivation des sauvegardes** planifiées.

| Adresse | Contenu | Connexion locale |
| --- | --- | --- |
| https://observatoire.orb.local | Site public et `/gestion` | comptes de l'atelier |
| https://admin.observatoire.orb.local | Atelier Directus | `DIRECTUS_ADMIN_EMAIL` / `DIRECTUS_ADMIN_PASSWORD` de `.env.local` |
| https://data.observatoire.orb.local/instantanes/manifest.json | Instantanés générés | — |
| https://vp.observatoire.orb.local | Faux vie-publique | mêmes identifiants que l'atelier |
| `postgres.onddl-observatoire.orb.local:5432` | PostgreSQL (bases `observatoire` et `vp_local`) | `DB_USER` / `DB_PASSWORD` de `.env.local` |

### 3. Démarrer

```bash
make up      # copie .env.local.example en .env.local s'il n'existe pas, construit et démarre
make ps      # attendre que tous les services soient « healthy » (3 à 5 min la première fois)
```

Les contrôles de santé à faire ensuite :

- https://observatoire.orb.local/api/health doit renvoyer `{"statut":"ok"}` ;
- https://admin.observatoire.orb.local/server/health doit répondre `ok`.

### 4. Créer les schémas

À ce stade, les deux Directus sont vides. Les scripts sont en **simulation par défaut**.
L'option `--update`, déjà passée par les cibles `make`, est celle qui écrit.

```bash
make vp-schema   # faux vie-publique : collections geo_*, documents, maires, d'après
                 # example-vp-script/schema-api.json (extrait du schéma OpenAPI de vie-publique)
make vp-obs      # faux vie-publique : collections obs_* où l'Observatoire dépose ses données
make vp-comptes  # faux vie-publique : comptes « Observatoire – envoi » et « – lecture »
make schema      # atelier : collections atelier_*, miroir_*, contenus_*, rôles, Flows
make catalogue   # atelier : catalogue des 21 indicateurs
```

En local, les jetons techniques sont ceux de `.env.local`. Ceux qu'affichent `make schema`
et `make vp-comptes` ne servent que sur un serveur.

### 5. Charger un référentiel et des données

> Ce parcours a besoin de sources externes : le référentiel réel et les fichiers régionaux
> de l'ONDDL ne sont pas dans ce dépôt. Pour des données fictives, voir la
> [démonstration](#a-démonstration-make-demo).

| Étape | Commande | Source requise |
| --- | --- | --- |
| Référentiel (régions, départements, communes, noms, population, maires) dans le faux vie-publique | `make vp-referentiel` | Accès à l'instance de test vie-publique : `CMS_API_URL`, `CMS_API_KEY` dans `.env.local` |
| Miroir du référentiel dans l'atelier | `make miroir` | Référentiel chargé à l'étape précédente |
| Rapprochements de noms arbitrés pendant le POC | `make correspondances` | Miroir |
| Catalogue des documents sources | `make documents` | Dossier `../Tonux ONDDL` placé à côté du dépôt |
| Synthèses régionales (finances, gouvernance) | `make charger` | Dossier `../Tonux ONDDL` |
| Instantanés | `make seed` (vérifie les jetons puis régénère) ou `make instantanes` | — |

Sans accès à vie-publique, il est possible de remplir soi-même le faux vie-publique
(collections `geo_entities`, `geo_entity_versions`, `geo_entity_names`,
`geo_demographic_observations`) dans son interface d'administration, puis de reprendre à
`make miroir`.

Une fois les données chargées, déposer un fichier se fait de deux façons : par l'espace
de gestion (`/gestion/imports`), ou par l'atelier, en créant un élément dans
`atelier_imports`.

> `make charger demo=1` valide et publie automatiquement, **sans** la règle des quatre
> yeux. Le script refuse cette option si le faux vie-publique local n'est pas configuré.
> Ne jamais l'utiliser hors du poste local.

### 6. Commandes utiles

| Commande | Effet |
| --- | --- |
| `make logs s=front` | Journaux d'un service |
| `make front` | Reconstruit le seul front |
| `make verif` | Teste la chaîne instantanés → front |
| `make diag` | État des conteneurs et derniers journaux |
| `make bascule` / `make reprise` | Arrête puis relance le faux vie-publique (test de résilience) |
| `make down` | Arrête la pile (les données sont conservées) |
| `make reset` | Arrête la pile et **supprime les volumes** |

### 7. Pointer vers une instance vie-publique réelle

Dans `.env.local` :

1. vider `COMPOSE_PROFILES` ;
2. renseigner `VP_API_URL`, `VP_READ_TOKEN` et `VP_WRITE_TOKEN`, fournis par l'équipe
   vie-publique ;
3. relancer `make up`.

Utiliser uniquement une instance de **test**.

### 8. Sans OrbStack

> Parcours **non testé** à ce jour. Pour simplement essayer la plateforme hors macOS,
> utiliser la [démonstration](#a-démonstration-make-demo).

La pile commune ne publie aucun port : en production, c'est le proxy qui route. Hors
OrbStack, il faut donc :

1. ajouter une surcharge Compose qui publie `3000` (front), `8055` (atelier), `80`
   (fichiers) et, si besoin, `8055` du service `vp` sur un autre port de l'hôte ;
2. remplacer les URL `*.orb.local` de `.env.local` par ces adresses (`FRONT_PUBLIC_URL`,
   `DIRECTUS_PUBLIC_URL`, `DATA_PUBLIC_URL`, `LOCAL_API_URL`, `ATELIER_API_URL`) ;
3. lancer `docker compose -f docker-compose.yml -f docker-compose.orbstack.yml -f <surcharge> --env-file .env.local up -d --build`.
