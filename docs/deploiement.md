# Déploiement et exploitation

Ce guide décrit le déploiement de l'Observatoire sur un serveur, quel que soit
l'outillage utilisé. Pour la procédure pas à pas avec Coolify, utilisée par Vie Publique,
voir [DEPLOIEMENT-COOLIFY.md](../DEPLOIEMENT-COOLIFY.md).

## 1. Fichiers

| Fichier | Usage |
| --- | --- |
| [`docker-compose.yml`](../docker-compose.yml) | Pile commune. Monte des fichiers du dépôt (Caddyfile, `geo/`, `directus/extensions`) |
| [`docker-compose.coolify.yml`](../docker-compose.coolify.yml) | Même pile, **sans aucun montage du dépôt** (le Caddyfile est intégré à l'image `fichiers`). Pour les plateformes qui ne conservent pas le dépôt sur le serveur |
| [`.env.example`](../.env.example) | Variables du serveur. Les secrets sont **vides** et doivent être générés |
| [`fichiers/Caddyfile`](../fichiers/Caddyfile) | En-têtes de cache et CORS des instantanés |

## 2. Prérequis

- **Serveur** : 4 vCPU, 8 Go de RAM, 80 Go de disque. Pour qu'une panne de vie-publique
  n'arrête pas l'Observatoire, il est recommandé de ne pas utiliser le même serveur.
- **Proxy HTTPS** devant les services exposés : Traefik, Caddy, nginx…
- **Trois noms de domaine**, pour le site, l'atelier (`admin.`) et les données (`data.`).
- **Côté vie-publique**, ou toute instance Directus qui en reproduit le modèle (voir
  [méthodologie § 10](methodologie.md#10-installation-indépendante-et-adaptation)) :
  - l'URL de l'API ;
  - un jeton de **lecture** (`obs_*` publiées et référentiels) → `VP_READ_TOKEN` ;
  - un jeton de **compte de service**, en écriture `obs_*` uniquement, → `VP_WRITE_TOKEN`.

  Les droits de ces deux comptes sont créés par
  [`vie-publique/02-compte-service.mjs`](../vie-publique/02-compte-service.mjs).

## 3. Services

| Service | Exposé | Rôle |
| --- | --- | --- |
| `front` | `https://<domaine>` → port 3000 | Site public et espace de gestion |
| `directus` | `https://admin.<domaine>` → port 8055 | Atelier |
| `fichiers` | `https://data.<domaine>` → port 80 | Instantanés JSON (origine du CDN) |
| `donnees` | non (réseau interne) | Service de données, appelé par les Flows de l'atelier |
| `postgres`, `redis` | non | Base et cache de l'atelier |
| `backup` | non | Export PostgreSQL quotidien (7 jours, 4 semaines, 6 mois) |

Le réseau `interne` est déclaré `internal: true` : la base et le cache ne sont jamais
joignables de l'extérieur. Aucun port n'est publié sur l'hôte.

## 4. Variables

1. Copier `.env.example`.
2. Renseigner les URL publiques.
3. Générer chaque secret :

```bash
openssl rand -hex 32     # DB_PASSWORD, DIRECTUS_KEY, DIRECTUS_SECRET, VP_WEBHOOK_SECRET,
                         # DONNEES_TOKEN, FRONT_REVALIDATE_SECRET
openssl rand -base64 18  # DIRECTUS_ADMIN_PASSWORD
```

`DIRECTUS_SERVICE_TOKEN` et `FRONT_ATELIER_TOKEN` reçoivent une valeur provisoire jusqu'à
l'étape 5. Le fichier `.env` rempli ne doit **jamais** être commité : `.gitignore`
l'exclut.

Variables propres au front, facultatives :

| Variable | Rôle |
| --- | --- |
| `ENVIRONNEMENT` | `production`, `recette` ou `developpement`. Hors `production`, le site affiche un bandeau « BÊTA » indiquant que les valeurs ne sont pas publiées officiellement. **Une instance de démonstration ou de qualification ne doit pas utiliser `production`.** |
| `ADL_ADRESSE`, `ADL_COURRIEL`, `ADL_TELEPHONE`, `ADL_SITE` | Coordonnées affichées dans « À propos » |
| `ATELIER_PUBLIC_URL` | Lien « Atelier Directus » de l'espace de gestion |

## 5. Premier démarrage

```bash
docker compose up -d --build
docker compose ps        # tous les services « healthy »
```

Ensuite, depuis un poste qui dispose de Node.js 20 et d'un fichier d'environnement
contenant `ATELIER_API_URL` et `ATELIER_API_KEY` (jeton administrateur de l'atelier) :

```bash
make schema    ENVFILE=.env.prod   # collections, rôles, comptes techniques, Flows
make catalogue ENVFILE=.env.prod   # catalogue des indicateurs
```

`make schema` affiche **une seule fois** `DIRECTUS_SERVICE_TOKEN` et
`FRONT_ATELIER_TOKEN`. Il faut les reporter dans les variables du serveur, puis
redémarrer la pile.

Le script crée les rôles et les Flows suivants :

| Rôle | Droits |
| --- | --- |
| Atelier – Analyste | Déposer, corriger, proposer à la validation |
| Atelier – Validateur | Valider, rejeter (motif obligatoire), publier |
| Atelier – Administrateur | Tous droits sur les collections de l'atelier |

| Flow | Déclencheur | Appel au service de données |
| --- | --- | --- |
| Traiter un import | Création dans `atelier_imports` | `POST /imports` |
| Relancer le traitement | Manuel | `POST /imports` |
| Envoyer à vie-publique | Manuel | `POST /envois` |
| Calculer les indicateurs | Manuel, par région | `POST /indicateurs/calculer` |
| Envoyer le catalogue à vie-publique | Manuel | `POST /indicateurs/catalogue` |
| Copier un document (nouveau ou modifié) dans vie-publique, Publier dans vie-publique | Événement ou manuel | `POST /documents/publier` |
| Synchroniser le référentiel | Manuel | `POST /miroir/synchroniser` |

Le Flow de réception des webhooks de vie-publique n'est **pas encore créé** (voir
[webhooks-vie-publique.md](webhooks-vie-publique.md)).

Enfin, dans le conteneur `donnees` :

```bash
python -c "from app.main import synchroniser_miroir; synchroniser_miroir()"
python -c "from app.main import generer_instantanes; generer_instantanes(None)"
```

## 6. Tâches planifiées

En l'absence de webhook, deux tâches de nuit maintiennent le site à jour. Elles
s'exécutent dans le conteneur `donnees`, via cron ou l'ordonnanceur de la plateforme :

| Heure (UTC) | Commande |
| --- | --- |
| `0 2 * * *` | `python -c "from app.main import synchroniser_miroir; synchroniser_miroir()"` |
| `30 2 * * *` | `python -c "from app.main import generer_instantanes; generer_instantanes(None)"` |

## 7. CDN

Placer le CDN devant `data.<domaine>` uniquement. Les en-têtes sont posés par Caddy :

| Fichier | Durée de cache | Comportement en cas de panne de l'origine |
| --- | --- | --- |
| `manifest.json` | 60 s | Servi périmé pendant 7 jours (`stale-if-error`) |
| Instantanés | 5 min (revalidation en arrière-plan pendant 1 h) | Servis périmés pendant 7 jours (`stale-if-error`) |
| `geo/` | 1 an, `immutable` | — |

## 8. Vérifications

- [ ] `https://<domaine>/api/health` renvoie `{"statut":"ok"}`.
- [ ] `https://admin.<domaine>/server/health` répond `ok`.
- [ ] `https://data.<domaine>/health` répond `ok`.
- [ ] `https://data.<domaine>/instantanes/manifest.json` affiche une date `genere_le`
      récente.
- [ ] `docker compose exec backup ls /backups/daily` liste un fichier après la première
      nuit.
- [ ] **Test de bascule** : rendre `VP_API_URL` injoignable, puis redémarrer `front`. Les
      pages doivent rester servies.

## 9. Exploitation

- **Comptes** : activer la double authentification sur l'atelier. Après l'installation,
  supprimer le jeton statique de l'administrateur.
- **Sauvegardes** : le volume `backups` reste sur le serveur. Ajouter une copie
  quotidienne hors serveur (stockage compatible S3, rclone…).
- **Rotation des jetons techniques** :
  `node --env-file=.env.prod atelier/02-roles-atelier.mjs --update --rotation`, puis
  reporter les nouvelles valeurs dans les variables du serveur.
- **Mise à jour de Directus** : modifier `DIRECTUS_VERSION` en restant aligné sur
  vie-publique. Tester d'abord en recette, puis sauvegarder avant de déployer.
- **Recette** : une instance distincte (`ENVIRONNEMENT=recette`), reliée uniquement à une
  instance de **test** de vie-publique.
