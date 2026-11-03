# Déployer l'Observatoire ONDDL sur Coolify – pas à pas

Procédure complète, dans l'ordre, avec les commandes à exécuter. Chaque étape indique **où**
taper la commande :

- 💻 **Mac** : Terminal du Mac, dans le dossier du dépôt
  (`cd ~/Documents/projects/"Platform Observabilité"/onddl-observatoire-infra`) ;
- ☁️ **Coolify** : interface web de Coolify ;
- 🐳 **Terminal `donnees`** : Coolify → ressource → **Terminal** → conteneur `donnees` ;
- 🌐 **Navigateur**.

Instance actuelle (domaines provisoires) : serveur `46.202.173.84`, adresses
`https://observatoire.46.202.173.84.sslip.io`, `https://admin.…`, `https://data.…`.
Remplacer par le domaine définitif quand il existe (étape 15).

---

## Vue d'ensemble

| # | Étape | Où | Fait une seule fois |
| --- | --- | --- | --- |
| 0 | Prérequis | Mac, Coolify | ✓ |
| 1 | Préparer les variables | 💻 | ✓ |
| 2 | Pousser le code sur GitHub | 💻 | à chaque mise à jour |
| 3 | Créer la ressource Coolify | ☁️ | ✓ |
| 4 | Vérifier le proxy | ☁️ | ✓ |
| 5 | Domaines | ☁️ | ✓ |
| 6 | Variables d'environnement | ☁️ | ✓ |
| 7 | Premier déploiement et contrôles | ☁️ 🌐 | ✓ |
| 8 | Schéma, rôles et Flows de l'atelier | 💻 ☁️ | ✓ |
| 9 | Collections et comptes dans vie-publique | 💻 ☁️ | ✓ |
| 10 | Référentiel et premiers instantanés | 🐳 | ✓ |
| 11 | Chargement des données | 💻 | à chaque nouveau lot |
| 12 | Comptes des utilisateurs | ☁️ | ✓ |
| 13 | Validation et publication | 🌐 | en continu |
| 14 | Automatisations (tâche de nuit, webhooks) | ☁️ | ✓ |
| 15 | Passage au domaine définitif | ☁️ 💻 | ✓ |
| 16 | Exploitation | | |

---

## 0. Prérequis

- **Mac** : `git`, Node.js 20 ou plus (`node -v`), le dossier `Tonux ONDDL` à côté du dépôt
  (`Platform Observabilité/Tonux ONDDL`).
- **Coolify** : accès administrateur à `https://coolify.vpsn.cloud`, la GitHub App (ou une clé
  de déploiement) ayant accès au dépôt `vie-publique-senegal/ectf-observatoire`.
- **vie-publique (instance de test)** : `https://cms.vpsn.cloud` et un jeton **administrateur**
  (`CMS_API_KEY` dans `.env.local`). Prévenir l'équipe vie-publique avant l'étape 9.

## 1. Préparer les variables 💻

Deux fichiers, **jamais commités** (ignorés par `.gitignore`) :

| Fichier | Sert à |
| --- | --- |
| `.env.coolify` | tout coller dans Coolify (étape 6). Secrets déjà générés. |
| `.env.prod` | lancer les scripts `atelier/` et `vie-publique/` depuis le Mac sur la production |

Pour une **nouvelle** instance (recette, autre serveur), régénérer chaque secret :

```bash
openssl rand -hex 32        # DB_PASSWORD, DIRECTUS_KEY, DIRECTUS_SECRET, DIRECTUS_ADMIN_TOKEN,
                            # VP_WEBHOOK_SECRET, DONNEES_TOKEN, FRONT_REVALIDATE_SECRET
openssl rand -base64 18     # DIRECTUS_ADMIN_PASSWORD
```

Dans `.env.prod`, `ATELIER_API_KEY` = la même valeur que `DIRECTUS_ADMIN_TOKEN`.

À compléter dans `.env.coolify` : `DIRECTUS_ADMIN_EMAIL`, le SMTP (`EMAIL_SMTP_*`), et plus
tard les jetons vie-publique (étape 9).

## 2. Pousser le code sur GitHub 💻

Première fois :

```bash
git init -b main
git add .
git status          # AUCUN .env.local, .env.local.bak, .env.coolify, .env.prod dans la liste
git commit -m "Instance Observatoire ONDDL : pile Coolify"
git remote add origin https://github.com/vie-publique-senegal/ectf-observatoire.git
git push -u origin main
```

Si le dépôt contient déjà un commit (README créé par GitHub) :

```bash
git pull origin main --allow-unrelated-histories --no-rebase
git push -u origin main
```

Mises à jour suivantes :

```bash
git add .
git commit -m "<description>"
git push
```

puis **Deploy** dans Coolify (ou *Auto Deploy* si activé).

## 3. Créer la ressource Coolify ☁️

1. Projet → **+ New** → **Private Repository (with GitHub App)** → dépôt
   `vie-publique-senegal/ectf-observatoire`, branche `main`.
   *Le dépôt n'apparaît pas ?* La GitHub App n'est pas installée sur l'organisation
   `vie-publique-senegal` : GitHub → organisation → Settings → GitHub Apps → **Configure** →
   ajouter le dépôt. Autre solution : **Private Repository (with Deploy Key)**.
2. **Build Pack** : `Docker Compose`.
3. **General → Build & deploy** :
   - Base directory : `/`
   - Docker compose location : **`/docker-compose.coolify.yml`**
4. Cliquer **Load Compose** (en haut à droite). Le champ *Docker compose content* se remplit
   et le bouton **Deploy** apparaît.

> `docker-compose.coolify.yml` ne monte **aucun fichier du dépôt** : Coolify ne conserve pas
> le dépôt sur le serveur et créerait des dossiers vides à la place (erreur
> « not a directory » sur le Caddyfile). Le Caddyfile et `geo/` sont intégrés à l'image
> `fichiers` (`fichiers/Dockerfile`).

## 4. Vérifier le proxy ☁️

**Servers** → `localhost` → **Proxy**. Aucun ⚠️ ne doit rester : le proxy (Traefik) reçoit
tout le trafic sur les ports 80/443 du serveur et le distribue aux conteneurs selon le domaine.
Sinon : **Restart Proxy** et lire le message. Aucun autre logiciel ne doit occuper les ports
80 et 443 du serveur.

Les ports des services (3000, 8055, 80) sont internes aux conteneurs : pas de conflit avec
d'autres applications du serveur. Ne jamais ajouter de `ports:` au compose.

## 5. Domaines ☁️

IP du serveur : 💻 `dig +short coolify.vpsn.cloud` → `46.202.173.84`.
Sans domaine définitif, utiliser sslip.io (résout automatiquement vers l'IP contenue dans le nom).

Menu **Domains** → **Add Domain**, trois fois :

| Service | Domaine | Port |
| --- | --- | --- |
| `front` | `https://observatoire.46.202.173.84.sslip.io` | 3000 |
| `directus` | `https://admin.46.202.173.84.sslip.io` | 8055 |
| `fichiers` | `https://data.46.202.173.84.sslip.io` | 80 |

Rien pour `postgres`, `redis`, `donnees`, `backup`. S'il n'y a pas de champ « port », l'ajouter
à la fin du domaine (`…sslip.io:3000`).

> Toujours **`https://`** : Coolify redirige `http` vers `https`, et une redirection fait perdre
> le jeton aux scripts (erreur 403 à l'étape 8) et casse les contrôles CORS de l'atelier.

## 6. Variables d'environnement ☁️

**Environment Variables** → *Developer view* → coller tout `.env.coolify` → **Save**.

Vérifier en particulier :

| Variable | Valeur |
| --- | --- |
| `FRONT_PUBLIC_URL` / `DIRECTUS_PUBLIC_URL` / `DATA_PUBLIC_URL` | exactement les domaines de l'étape 5, **sans le port** |
| `DIRECTUS_ADMIN_TOKEN` | présent **avant le premier déploiement** (il n'est appliqué qu'au tout premier démarrage de Directus) |
| `VP_API_URL` | `https://cms.vpsn.cloud` |
| `VP_PUBLIC_URL` | `https://cms.vpsn.cloud` (adresse publique des fichiers vie-publique : liens des documents publiés ; vide, les liens deviennent `/assets/…` sur le portail) |
| `VP_READ_TOKEN`, `VP_WRITE_TOKEN` | provisoires (`en-attente-vie-publique`) jusqu'à l'étape 9 |
| `DIRECTUS_SERVICE_TOKEN`, `FRONT_ATELIER_TOKEN` | provisoires jusqu'à l'étape 8 |
| `EMAIL_VERIFY_SETUP` | `false` tant que le SMTP n'est pas configuré |

## 7. Premier déploiement et contrôles ☁️ 🌐

**Deploy**, puis suivre **Deployment Logs** (3 à 6 min la première fois). Tous les services
doivent passer *Running (healthy)*.

🌐 Contrôles :

| Adresse | Attendu |
| --- | --- |
| `https://observatoire.46.202.173.84.sslip.io/api/health` | `{"statut":"ok"}` |
| `https://admin.46.202.173.84.sslip.io/server/health` | `{"status":"ok"}` |
| `https://data.46.202.173.84.sslip.io/health` | `ok` |

Si `/server/health` répond `{"status":"error"}`, voir le détail avec le jeton admin :
`https://admin.46.202.173.84.sslip.io/server/health?access_token=<DIRECTUS_ADMIN_TOKEN>`
(cas habituel : `email` → `EMAIL_VERIFY_SETUP=false`, puis redéployer).

🌐 Se connecter à l'atelier `https://admin.46.202.173.84.sslip.io` avec `DIRECTUS_ADMIN_EMAIL`
/ `DIRECTUS_ADMIN_PASSWORD`. **Activer la double authentification** (profil → 2FA).
L'atelier est vide à ce stade : c'est normal.

## 8. Schéma, rôles et Flows de l'atelier 💻 ☁️

💻 Vérifier d'abord que le jeton passe (attendu : `200`) :

```bash
source .env.prod
curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" "$ATELIER_API_URL/users/me" -H "Authorization: Bearer $ATELIER_API_KEY"
```

| Résultat | Correction |
| --- | --- |
| `200` | continuer |
| `301`/`302` vers `https://…` | mettre `https://` dans `ATELIER_API_URL` de `.env.prod` |
| `401` | jeton inconnu : atelier → profil admin → **Token** → générer, copier, **enregistrer** → le coller dans `ATELIER_API_KEY` |

💻 Créer le schéma (collections `atelier_*`, `miroir_*`, `contenus_*`), les rôles et les Flows,
puis le catalogue des indicateurs :

```bash
make schema    ENVFILE=.env.prod
make catalogue ENVFILE=.env.prod
```

`make schema` affiche **une seule fois** deux jetons : `DIRECTUS_SERVICE_TOKEN=…` et
`FRONT_ATELIER_TOKEN=…`. Les copier immédiatement.

☁️ **Environment Variables** : remplacer les deux valeurs provisoires → **Redeploy**.
Ne pas lancer de script pendant un redéploiement (Directus redémarre).

Vérifier l'état des rôles à tout moment (simulation, n'écrit rien) :

```bash
node --env-file=.env.prod atelier/02-roles-atelier.mjs
```

## 9. Collections et comptes dans vie-publique 💻 ☁️

Les collections `obs_*` (où l'Observatoire dépose ses données) et les deux comptes techniques
doivent exister sur `cms.vpsn.cloud`. **Prévenir l'équipe vie-publique** et lui montrer le
résultat des simulations. Les scripts visent `CMS_API_URL` / `CMS_API_KEY` de `.env.local`.

💻 Collections `obs_indicators`, `obs_indicator_values`, `obs_finances`, `obs_governance`
(ne modifie aucune collection existante) :

```bash
node --env-file=.env.local vie-publique/01-obs-collections.mjs --cible=test            # simulation
node --env-file=.env.local vie-publique/01-obs-collections.mjs --cible=test --update   # création
```

💻 Comptes « Observatoire – lecture » et « Observatoire – envoi » (droits détaillés dans
`vie-publique/02-compte-service.mjs`) :

```bash
node --env-file=.env.local vie-publique/02-compte-service.mjs --cible=test             # simulation
node --env-file=.env.local vie-publique/02-compte-service.mjs --cible=test --update    # affiche 2 jetons, une fois
```

☁️ **Environment Variables** : `VP_READ_TOKEN`, `VP_WRITE_TOKEN` = jetons affichés,
`VP_API_URL=https://cms.vpsn.cloud` → **Redeploy**.

💻 Dans `.env.prod`, renseigner aussi :

```
CMS_API_URL=https://cms.vpsn.cloud
CMS_API_KEY=<même valeur que dans .env.local>
```

## 10. Référentiel et premiers instantanés 🐳

🐳 Copier le référentiel de vie-publique (régions, départements, communes, noms) dans
l'atelier (`miroir_entites`, `miroir_noms`) ; lecture seule côté vie-publique :

```bash
python -c "from app.main import synchroniser_miroir; synchroniser_miroir()"
```

🐳 Générer les instantanés (fichiers JSON servis par `data.…` et lus par le site) :

```bash
python -c "from app.main import generer_instantanes; generer_instantanes(None)"
```

Attendu : `instantanés régénérés : 604 collectivités en …s`.

🌐 Vérifier :
- `https://data.46.202.173.84.sslip.io/instantanes/manifest.json` → `genere_le` récent ;
- `https://observatoire.46.202.173.84.sslip.io/api/etat` → `origine: instantane` ;
- `https://observatoire.46.202.173.84.sslip.io` → carte et fiches territoires.

## 11. Chargement des données 💻

Ordre impératif (chaque commande s'appuie sur la précédente) :

```bash
make correspondances ENVFILE=.env.prod   # rapprochements de noms arbitrés pendant le POC (besoin du miroir)
make documents       ENVFILE=.env.prod   # catalogue des documents de « Tonux ONDDL » (besoin de CMS_API_*)
make charger         ENVFILE=.env.prod   # synthèses finances et gouvernance des 7 régions
```

Options de `make charger` : `regions=Fatick,Kaffrine` (quelques régions),
`relancer=1` (relit les fichiers déjà importés après correction des contrôles).

`make charger` dépose chaque fichier comme un import ; le service de données le traite
automatiquement (Flow « Traiter un import »). Les lignes arrivent **en brouillon**, avec
leurs anomalies.

> ⛔ Jamais `make charger demo=1` en production : il valide et publie tout en contournant la
> règle des quatre yeux.

## 12. Comptes des utilisateurs ☁️

Atelier → **Utilisateurs** → créer chaque personne avec **exactement** un de ces rôles
(créés à l'étape 8 ; un rôle créé à la main n'a aucun droit) :

| Rôle | Peut |
| --- | --- |
| **Atelier – Analyste** | déposer des fichiers, corriger lignes et anomalies, proposer à la validation |
| **Atelier – Validateur** | tout ce que fait l'analyste ; valider, rejeter (motif obligatoire), publier |
| **Atelier – Administrateur** | tous droits sur les collections de l'atelier, suppression comprise |

L'utilisateur se déconnecte / reconnecte après un changement de rôle. Il se connecte à
l'espace de gestion : `https://observatoire.46.202.173.84.sslip.io/gestion`.

## 13. Validation et publication 🌐

Espace de gestion → **Circuit de validation** (`/gestion/validation`). Un lot = un import.

| Étape | Bouton | Qui |
| --- | --- | --- |
| Soumis (brouillon) | **Valider le contrôle** → lignes « à valider » | analyste ou validateur |
| Contrôlé | **Vérifier** → lignes « validées » | validateur **autre que le déposant** |
| Vérifié métier | **Publier** → envoi à vie-publique | validateur |
| Publié | — | — |

- Un lot avec des **anomalies bloquantes** reste bloqué : ouvrir l'import (**Imports** →
  fichier), corriger ou traiter l'anomalie (statut + note).
- **À compléter** : renvoie le lot à l'analyste avec un motif.
- Après **Publier**, les instantanés des collectivités concernées sont **régénérés
  automatiquement** ; le résultat est dans **Envois** (`instantanes: <nombre>` ou `échec`).
- Indicateurs calculés : page **Indicateurs** → **Valider** chacun, puis
  **Envoyer le catalogue**.

## 14. Automatisations ☁️

**Régénération complète chaque nuit** (rattrape les changements faits dans vie-publique) :
ressource → **Scheduled Tasks** → **Add** :

| Champ | Valeur |
| --- | --- |
| Name | `Instantanés (nuit)` |
| Command | `python -c "from app.main import generer_instantanes; generer_instantanes(None)"` |
| Frequency | `30 2 * * *` (2 h 30 UTC) |
| Container | `donnees` |

**Synchronisation nocturne du référentiel** (même écran) :

| Champ | Valeur |
| --- | --- |
| Name | `Référentiel (nuit)` |
| Command | `python -c "from app.main import synchroniser_miroir; synchroniser_miroir()"` |
| Frequency | `0 2 * * *` |
| Container | `donnees` |

**Webhooks vie-publique** (mise à jour immédiate) : spécification à transmettre à l'équipe
vie-publique dans [`docs/webhooks-vie-publique.md`](docs/webhooks-vie-publique.md). Le Flow
« Retour vie-publique » de l'atelier reste à créer dans `atelier/03-flows-atelier.mjs`.

## 15. Passage au domaine définitif ☁️ 💻

1. DNS : trois enregistrements **A** vers `46.202.173.84` : `observatoire.<domaine>`,
   `admin.observatoire.<domaine>`, `data.observatoire.<domaine>`.
2. ☁️ **Domains** : remplacer les trois domaines sslip.io (mêmes ports).
3. ☁️ **Environment Variables** : `FRONT_PUBLIC_URL`, `DIRECTUS_PUBLIC_URL`,
   `DATA_PUBLIC_URL` → **Redeploy**. Les données sont conservées.
4. 💻 `.env.prod` : `ATELIER_API_URL`.
5. Transmettre la nouvelle URL du webhook à l'équipe vie-publique.

## 16. Exploitation

- **Sécurité** : une fois l'installation finie, vider le jeton de l'administrateur
  (atelier → profil admin → Token → vider → enregistrer) et effacer `ATELIER_API_KEY` de
  `.env.prod`. Le recréer seulement pour relancer des scripts.
- **SMTP** : renseigner `EMAIL_SMTP_*`, passer `EMAIL_VERIFY_SETUP=true` → Redeploy.
- **Sauvegardes** : le service `backup` fait un export PostgreSQL chaque nuit
  (🐳 Terminal `backup` : `ls /backups/daily`). Ajouter une copie hors serveur
  (Coolify → Settings → S3 Storages, ou rclone).
- **Mise à jour du code** : étape 2 (git push) puis **Deploy**.
- **Retour arrière** : Coolify → **Deployments** → redéployer la version précédente.
- **Mise à jour de Directus** : changer `DIRECTUS_VERSION` (alignée sur vie-publique),
  tester en recette, sauvegarder, redéployer.
- **Rotation des jetons techniques** : `node --env-file=.env.prod atelier/02-roles-atelier.mjs --update --rotation`
  puis reporter les nouveaux jetons dans Coolify.

---

## Dépannage

| Symptôme | Cause | Correction |
| --- | --- | --- |
| Pas de services dans Domains | compose pas encore lu | **Load Compose** (étape 3) |
| « variable … is required » au déploiement | variable vide dans Coolify | compléter (étape 6) |
| `not a directory` sur `/etc/caddy/Caddyfile` | ancien compose avec montage de fichier | utiliser `docker-compose.coolify.yml` à jour (`fichiers/Dockerfile`) |
| 404 / « no available server » | domaine sans port, ou proxy arrêté | étapes 4 et 5 |
| `/server/health` → `{"status":"error"}` | SMTP non configuré | `EMAIL_VERIFY_SETUP=false` |
| `make schema` → 403 sur `/collections` | `http://` redirigé : jeton perdu | `https://` dans `.env.prod` (étape 8) |
| `make …` → 401 | jeton admin non posé au 1er démarrage | générer un jeton dans le profil admin (étape 8) |
| `make correspondances` → 403 sur `miroir_entites` | schéma pas créé | `make schema` (étape 8) |
| « You don't have permission … atelier_imports » pour un utilisateur | mauvais rôle | rôle **« Atelier – … »** créé par le script ; se reconnecter |
| Imports sans aucune collectivité rattachée | miroir vide | `synchroniser_miroir` (étape 10) puis `make charger relancer=1` |
| « Publier » en échec dans **Envois** | jetons vie-publique provisoires, ou `obs_*` absentes | étape 9 |
| Le site n'affiche pas un changement fait dans vie-publique | pas de webhook | régénération manuelle (étape 10) ; tâche de nuit (étape 14) |
