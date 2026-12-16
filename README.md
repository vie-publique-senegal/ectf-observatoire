# Observatoire ONDDL

Plateforme de l'Observatoire national de la décentralisation et du développement local (Sénégal) :
un site public pour consulter les données des collectivités territoriales (fiches, carte, finances,
gouvernance, comparateur) et un espace de gestion pour importer, contrôler, valider et publier ces données.

- Essayer en local, avec des données fictives : `make demo` ([section 0](#0-essayer-en-local))
- Déployer : [DEPLOIEMENT-COOLIFY.md](DEPLOIEMENT-COOLIFY.md)
- Contribuer : [CONTRIBUTING.md](CONTRIBUTING.md)
- Signaler une faille : [SECURITY.md](SECURITY.md)
- Licence : [AGPL-3.0](#licence)

## Architecture et déploiement

Pile Docker Compose de l'instance Observatoire, conforme au plan de mise en place :
l'atelier valide les données, vie-publique les conserve et les sert, l'Observatoire
lit d'abord des instantanés statiques, puis l'API vie-publique, puis l'atelier en secours.

| Service | Rôle | Exposé | Image |
| --- | --- | --- | --- |
| `front` | Site public Nuxt (rendu serveur, cache 1 h) | `https://<domaine>` → port 3000 | build `./front` |
| `directus` | Atelier : import, validation, envois, contenus, comptes | `https://admin.<domaine>` → port 8055 | `directus/directus` |
| `fichiers` | Origine du CDN : instantanés JSON + géographie | `https://data.<domaine>` → port 80 | `caddy:2-alpine` |
| `donnees` | Import, contrôles, génération des instantanés | non (interne) | build `./services/donnees` |
| `postgres` | Base de l'atelier (sans PostGIS) | non | `postgres:16-alpine` |
| `redis` | Cache et limiteur de débit Directus | non | `redis:7-alpine` |
| `backup` | Sauvegardes PostgreSQL quotidiennes | non | `prodrigestivill/postgres-backup-local:16` |

```
onddl-observatoire-infra/
├── docker-compose.yml           pile commune (pré-production, production)
├── docker-compose.demo.yml      démonstration locale (make demo)
├── demo/                        données fictives et script de chargement
├── docker-compose.orbstack.yml  surcharge locale de l'équipe (OrbStack)
├── .env.example                 variables pré-production / production
├── .env.local.example           variables locales prêtes à l'emploi
├── Makefile                     raccourcis locaux (make demo, make up…)
├── local/                       init de la base vp_local, génération des instantanés
├── fichiers/Caddyfile            en-têtes de cache (stale-if-error 7 jours) et CORS
├── geo/                          fichiers du pipeline onddl-geo (geo/2026.1/…)
├── directus/extensions/          extensions Directus éventuelles
├── directus/snapshots/           schéma de l'atelier versionné (schema snapshot / apply)
├── services/donnees/             service Python (FastAPI)
└── front/                        site public et espace de gestion (Nuxt)
```

## 0. Essayer en local

### Démonstration, avec des données fictives

Aucun compte ni fichier privé n'est nécessaire. Seul prérequis : Docker avec Compose v2 (Docker Desktop, OrbStack ou Docker Engine), sous macOS, Windows ou Linux.

```bash
make demo
```

Sans `make` (Windows), les deux commandes équivalentes :

```bash
docker compose -f docker-compose.yml -f docker-compose.demo.yml --env-file demo/demo.env up -d --build
docker compose -f docker-compose.yml -f docker-compose.demo.yml --env-file demo/demo.env run --rm demo
```

La première exécution télécharge et construit les images, puis charge les données (une à deux minutes). Relancer la commande conserve ce qui existe.

| Adresse | Contenu | Connexion |
| --- | --- | --- |
| http://localhost:3000 | Site public | — |
| http://localhost:3000/gestion | Espace de gestion | `analyste@example.com` ou `validateur@example.com`, mot de passe `demo-local` |
| http://localhost:8055 | Atelier Directus | `admin@example.com` / `admin-local` |
| http://localhost:8056 | Faux vie-publique | `admin@example.com` / `admin-local` |
| http://localhost:8080/instantanes/manifest.json | Fichiers générés pour le site | — |

Les régions et départements portent leur vrai nom pour s'afficher sur la carte. Les communes, les maires, la population et les montants sont fictifs.

**Essayer un import** : dans l'espace de gestion, page **Imports**, déposer `demo/a-importer/SYNTHESE KAFFRINE FL.xlsx` (thème Finances, région Kaffrine, n'importe quel document source). Le fichier contient des erreurs volontaires, pour voir les contrôles à l'œuvre.

Autres commandes : `make demo-logs`, `make demo-down` (arrête), `make demo-reset` (supprime aussi les données). Un port déjà pris se change dans `demo/demo.env`.

### Environnement de l'équipe, avec le référentiel réel (macOS, OrbStack)

Cet environnement copie les territoires et les maires de l'instance de test de vie-publique. Il exige un jeton administrateur de cette instance et, pour charger les finances et la gouvernance, le dossier privé des synthèses régionales.

**Prérequis** : OrbStack lancé, avec « Allow access to container domains & IPs » activé (Settings → Network) ; Node.js 20 ou plus. Accepter l'installation du certificat OrbStack à la première ouverture d'un domaine `https://…orb.local`.

```bash
make init             # crée .env.local : y renseigner CMS_API_URL et CMS_API_KEY
make up               # construit et démarre la pile
make vp-local         # schéma et référentiel dans le faux vie-publique, puis instantanés
make schema           # schéma, rôles et Flows de l'atelier
make miroir           # copie le référentiel dans l'atelier
make correspondances  # rapprochements de noms déjà arbitrés
make catalogue        # catalogue des indicateurs
make charger          # synthèses régionales (dossier « ../Tonux ONDDL »)
```

| Adresse | Contenu | Connexion |
| --- | --- | --- |
| https://observatoire.orb.local | Site public ; `/api/etat` montre la source des données | — |
| https://admin.observatoire.orb.local | Atelier Directus | admin@example.com / admin-local |
| https://data.observatoire.orb.local/instantanes/manifest.json | Instantanés générés | — |
| https://vp.observatoire.orb.local | Faux vie-publique | admin@example.com / admin-local |
| `postgres.onddl-observatoire.orb.local:5432` | PostgreSQL (bases `observatoire` et `vp_local`) | observatoire / observatoire-local |

Jetons locaux, valides dès le premier démarrage : `atelier-local-token` pour l'atelier, `vp-local-token` pour le faux vie-publique.

Autres commandes : `make logs s=front`, `make seed` (régénère les instantanés et vérifie le résultat), `make bascule` / `make reprise` (test de panne de vie-publique), `make verif`, `make down`, `make reset` (supprime aussi les volumes).

**Pointer vers la recette vie-publique réelle** : dans `.env.local`, vider `COMPOSE_PROFILES`, renseigner `VP_API_URL`, `VP_READ_TOKEN` et `VP_WRITE_TOKEN` fournis par l'équipe vie-publique, puis `make up`.

**Passer en pré-production** : même `docker-compose.yml`, sans surcharge locale, avec les variables de `.env.example` (section 2).

## 1. Prérequis

- Un serveur rattaché à Coolify, **distinct de celui de vie-publique** (recommandé : une panne du serveur vie-publique n'arrête alors pas l'Observatoire). 4 vCPU, 8 Go de RAM, 80 Go de disque suffisent pour démarrer.
- Trois sous-domaines pointant vers ce serveur : le site, `admin.` et `data.`.
- Côté vie-publique (à demander à son équipe, cf. contrat d'API) :
  - l'URL de l'API Directus ;
  - un jeton **lecture** (obs_* + référentiels) → `VP_READ_TOKEN` ;
  - un jeton **compte de service** (écriture obs_*, hors obs_agg_*) → `VP_WRITE_TOKEN` ;
  - un webhook (Flow) qui appelle l'atelier après chaque recalcul, avec l'en-tête `x-obs-secret: <VP_WEBHOOK_SECRET>`.

## 2. Déploiement dans Coolify

> **Procédure complète, étape par étape : [DEPLOIEMENT-COOLIFY.md](DEPLOIEMENT-COOLIFY.md)** — elle remplace les sections 2 à 6 ci-dessous (`docker-compose.coolify.yml`, variables pré-générées de `.env.coolify`).

1. Pousser ce dossier dans un dépôt Git (GitHub/GitLab).
2. Coolify → Projet → **New Resource** → *Public/Private Repository* → build pack **Docker Compose**, fichier `docker-compose.yml`.
3. Onglet **Environment Variables** : coller `.env.example`, puis remplir chaque valeur vide. Secrets : `openssl rand -hex 32`. Laisser `DIRECTUS_SERVICE_TOKEN` et `FRONT_ATELIER_TOKEN` à une valeur provisoire (étape 3).
4. Pour chaque service exposé, renseigner le domaine avec le port :
   `front` → `https://observatoire.example.sn:3000`, `directus` → `https://admin.observatoire.example.sn:8055`, `fichiers` → `https://data.observatoire.example.sn:80`.
   Ne rien attribuer à `donnees`, `postgres`, `redis`, `backup`.
5. **Deploy**. Attendre que tous les services soient *healthy*.

En local, sans Coolify : `cp .env.example .env`, remplir, puis `docker compose up -d --build`
(ajouter temporairement `ports: ["8055:8055"]` et `ports: ["3000:3000"]` pour y accéder).

## 3. Configuration de l'atelier après le premier démarrage

1. Se connecter sur `https://admin.<domaine>` avec `DIRECTUS_ADMIN_EMAIL` ; activer la double authentification.
2. Appliquer le schéma de l'atelier quand il est disponible (phase 1) :
   ```
   docker compose exec directus npx directus schema apply --yes /directus/snapshots/atelier.yaml
   ```
3. Créer les rôles **Administrateur**, **Analyste**, **Validateur** (droits : voir le plan, section Modèle de données).
4. Créer deux utilisateurs techniques et leur jeton statique, puis les reporter dans Coolify et redéployer :
   - `service-donnees` (lecture/écriture `atelier_*`) → `DIRECTUS_SERVICE_TOKEN`
   - `front` (lecture des contenus publiés et des `atelier_lignes_*` au statut `valide`) → `FRONT_ATELIER_TOKEN`
5. Créer les Flows (les variables `{{$env.…}}` sont autorisées par `FLOWS_ENV_ALLOW_LIST`) :

| Flow | Déclencheur | Opérations |
| --- | --- | --- |
| Import | Création dans `atelier_imports` | Requête `POST {{$env.DONNEES_URL}}/imports`, en-tête `Authorization: Bearer {{$env.DONNEES_TOKEN}}`, corps `{"import_id": "{{$trigger.key}}"}` |
| Envoi vers vie-publique | Passage d'une ligne au statut `valide` (ou action manuelle par lot) | Requête `PATCH/POST {{$env.VP_API_URL}}/items/obs_…` avec `Bearer {{$env.VP_WRITE_TOKEN}}`, clé `ref_observatoire` ; journal dans `atelier_envois` ; nouvel essai si échec |
| Retour vie-publique | Webhook (POST), URL fournie à l'équipe vie-publique | Condition `{{$trigger.headers["x-obs-secret"]}}` = `{{$env.VP_WEBHOOK_SECRET}}` → requête `POST {{$env.DONNEES_URL}}/instantanes/regenerer` (corps : `{"collectivites": [...]}`) → requête `POST {{$env.FRONT_REVALIDATE_URL}}` avec l'en-tête `x-revalidate-secret: {{$env.FRONT_REVALIDATE_SECRET}}` |
| Synchronisation des référentiels | Planifié (chaque nuit) + webhook vie-publique | Lecture des référentiels vie-publique → mise à jour des `miroir_*` |

6. Lancer une première génération complète des instantanés :
   ```
   docker compose exec donnees python -c "from app.main import generer_instantanes; generer_instantanes(None)"
   ```
   Vérifier `https://data.<domaine>/instantanes/manifest.json`.

## 4. CDN

Placer le CDN devant `data.<domaine>` uniquement (origine : service `fichiers`). Les en-têtes sont déjà posés par Caddy :
- `manifest.json` : 60 s ;
- instantanés : 5 min, `stale-while-revalidate` 1 h, **`stale-if-error` 7 jours** (le CDN continue de servir si l'origine tombe) ;
- géographie versionnée : 1 an, `immutable`.

## 5. Vérifications après déploiement

- [ ] `https://<domaine>/api/health` → `{"statut":"ok"}`
- [ ] `https://admin.<domaine>/server/health` → `ok`
- [ ] `https://data.<domaine>/health` → `ok`
- [ ] `https://<domaine>/api/etat` → `origine: instantane` après la première génération
- [ ] `docker compose exec backup ls /backups/daily` → un fichier après la première nuit
- [ ] **Test de bascule** (recette) : mettre `VP_API_URL` sur une adresse injoignable, redéployer `front` : les pages restent servies et les requêtes en direct passent par l'atelier.

## 6. Exploitation

- **Sauvegardes hors serveur** : le volume `backups` reste sur le serveur. Ajouter une copie quotidienne vers un stockage externe (S3 compatible, rclone) ou activer les sauvegardes S3 de Coolify.
- **Mise à jour de Directus** : changer `DIRECTUS_VERSION` (en restant alignée sur vie-publique), tester en recette, sauvegarder, redéployer.
- **Recette** : une seconde ressource Coolify avec `ENVIRONNEMENT=recette` et des jetons de la **recette vie-publique** uniquement.
- **Retour arrière** : Coolify → Deployments → redéployer la version précédente ; base : restauration du dernier fichier de `/backups`.

## 7. Reste à faire (selon le planning)

| Élément | Phase |
| --- | --- |
| Schéma `atelier_*` et `miroir_*` (snapshot Directus) | 1 |
| Traitement d'import dans `services/donnees` (reprise de `extract.py` / `transform.py` du POC) | 1 |
| Noms réels des collections vie-publique (`VP_COLLECTION_*`) | 0 (audit) |
| Fichiers `geo/` produits par onddl-geo | 2b |

## Licence

Copyright (C) 2026 AfricTivistes

Le code de ce dépôt est distribué sous licence GNU Affero General Public License, version 3 uniquement
(`AGPL-3.0-only`). Texte complet : [LICENSE](LICENSE). Toute version modifiée mise à disposition sur un
réseau doit proposer son code source à ses utilisateurs.

Cette licence ne couvre pas :

- **les données et documents** publiés par l'Observatoire, dont les conditions dépendent de leurs producteurs ;
- **les composants tiers**, qui gardent leur propre licence : voir [LICENCES-TIERS.md](LICENCES-TIERS.md).
  En particulier, Directus n'est pas un logiciel open source au sens de l'OSI : vérifier ses conditions
  d'usage avant tout déploiement.
