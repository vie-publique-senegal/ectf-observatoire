# Déployer l'Observatoire sur Coolify – pas à pas

Fichiers préparés pour ce déploiement :

| Fichier | Rôle | Dans Git ? |
| --- | --- | --- |
| `docker-compose.coolify.yml` | pile adaptée à Coolify (sans réseaux personnalisés ni ancres YAML) | oui |
| `.env.coolify` | variables à coller dans Coolify, **secrets déjà générés** | **non** |
| `.env.prod` | jeton pour lancer les scripts `atelier/` depuis le Mac sur la production | **non** |
| `Makefile` | `ENVFILE=.env.prod` pour viser la production | oui |

Le `docker-compose.yml` d'origine reste celui d'OrbStack / `docker compose` classique.

---

## 1. Pousser le code dans un dépôt Git privé

```bash
cd "Platform Observabilité/onddl-observatoire-infra"
git init -b main
git add .
git status            # vérifier : AUCUN .env.local, .env.local.bak, .env.coolify, .env.prod
git commit -m "Instance Observatoire ONDDL : pile Coolify"
git remote add origin git@github.com:<compte>/onddl-observatoire-infra.git
git push -u origin main
```

## 2. Préparer le serveur et le DNS

- Serveur rattaché à Coolify (idéalement distinct de vie-publique) : 4 vCPU, 8 Go RAM, 80 Go disque.
- Trois enregistrements DNS **A** vers l'IP du serveur : `observatoire.<domaine>`, `admin.observatoire.<domaine>`, `data.observatoire.<domaine>`.
- Dans `.env.coolify`, remplacer `observatoire.example.sn` par le vrai domaine (3 URL), l'e-mail admin et le SMTP. Mettre le même domaine dans `.env.prod` (`ATELIER_API_URL`).

## 3. Créer la ressource dans Coolify

1. Projet → **+ New** → **Private Repository (with GitHub App)** (ou *Deploy Key*) → choisir le dépôt, branche `main`.
2. Build Pack : **Docker Compose**. Base Directory : `/`. Docker Compose Location : **`/docker-compose.coolify.yml`**. → *Continue*.
3. Onglet **Environment Variables** → *Developer view* → coller tout le contenu de `.env.coolify` → *Save*.
4. Onglet **General**, section des services, saisir les domaines **avec le port** :
   - `front` → `https://observatoire.<domaine>:3000`
   - `directus` → `https://admin.observatoire.<domaine>:8055`
   - `fichiers` → `https://data.observatoire.<domaine>:80`
   - laisser vides `postgres`, `redis`, `donnees`, `backup`.
5. **Deploy**. Premier build : 3 à 6 min. Attendre que tous les services soient *Running (healthy)*.

> Le premier déploiement tourne avec des jetons provisoires (`DIRECTUS_SERVICE_TOKEN`, `FRONT_ATELIER_TOKEN`, jetons vie-publique) : c'est normal, on les remplace à l'étape 4.

## 4. Initialiser l'atelier depuis le Mac

L'administrateur Directus a été créé avec le jeton `DIRECTUS_ADMIN_TOKEN`, repris dans `.env.prod`.

```bash
make schema    ENVFILE=.env.prod   # schéma atelier_*, rôles, Flows ; AFFICHE 2 jetons (une seule fois)
make catalogue ENVFILE=.env.prod   # catalogue des 12 indicateurs
```

1. Copier les deux jetons affichés (`DIRECTUS_SERVICE_TOKEN=…`, `FRONT_ATELIER_TOKEN=…`) dans Coolify → Environment Variables.
2. **Redeploy**.
3. Optionnel, une fois `CMS_API_URL` / `CMS_API_KEY` renseignés dans `.env.prod` : `make documents ENVFILE=.env.prod`, puis `make charger ENVFILE=.env.prod`.

Les commandes `make miroir`, `make instantanes`, `make envoi` s'appuient sur `docker compose exec` (local) ; en production, les lancer dans Coolify → service **donnees** → **Terminal** :

```bash
python -c "from app.main import synchroniser_miroir; synchroniser_miroir()"
python -c "from app.main import generer_instantanes; generer_instantanes(None)"
```

## 5. Brancher vie-publique (dès que l'équipe fournit les accès)

- Dans Coolify : `VP_API_URL`, `VP_READ_TOKEN`, `VP_WRITE_TOKEN` → Redeploy.
- Leur transmettre : l'URL du webhook du Flow « Retour vie-publique » (visible dans l'atelier) et `VP_WEBHOOK_SECRET` (en-tête `x-obs-secret`).

## 6. Vérifications

- [ ] `https://observatoire.<domaine>/api/health` → `{"statut":"ok"}`
- [ ] `https://admin.observatoire.<domaine>/server/health` → `ok` ; connexion admin, **activer la double authentification**
- [ ] `https://data.observatoire.<domaine>/health` → `ok`
- [ ] `https://data.observatoire.<domaine>/instantanes/manifest.json` après la première génération
- [ ] `https://observatoire.<domaine>/api/etat` → `origine: instantane`
- [ ] Terminal du service **backup** : `ls /backups/daily` → un fichier après la première nuit

## 7. Après la mise en service

- **Supprimer le jeton de l'administrateur** (Directus → Utilisateur admin → *Token* → vider), puis effacer `ATELIER_API_KEY` de `.env.prod`. Le recréer à la demande pour relancer des scripts.
- **Sauvegardes hors serveur** : Coolify → Settings → S3 Storages, ou rclone du volume `backups`.
- **Mises à jour** : `git push` puis *Redeploy* (ou activer *Auto Deploy* via la GitHub App).
- **Retour arrière** : Coolify → Deployments → redéployer la version précédente.

## Dépannage

| Symptôme | Cause probable |
| --- | --- |
| Déploiement refusé : « variable … is required » | une variable obligatoire est vide dans Coolify |
| 404 / « no available server » | domaine saisi sans le port (`:3000`, `:8055`, `:80`) |
| Certificat invalide | DNS pas encore propagé ; redéployer une fois le DNS en place |
| `directus` reste *starting* | 1er démarrage (migrations) : jusqu'à 2 min ; sinon journaux du service |
| `make schema` → 401 | `ADMIN_TOKEN` n'est appliqué qu'au **premier** démarrage : si la base existait déjà, créer le jeton à la main dans Directus et le mettre dans `.env.prod` |
