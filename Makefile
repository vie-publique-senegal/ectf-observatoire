# Raccourcis pour l'environnement local OrbStack
# Scripts atelier/ et vie-publique/ sur la production : make schema ENVFILE=.env.prod
ENVFILE ?= .env.local
COMPOSE = docker compose -f docker-compose.yml -f docker-compose.orbstack.yml --env-file .env.local
NODE    = node --env-file=$(ENVFILE)
DEMO    = docker compose -f docker-compose.yml -f docker-compose.demo.yml --env-file demo/demo.env
VP_TABLES = documents geo_events geo_entities geo_entity_versions geo_event_entities geo_entity_names geo_demographic_observations public_position_categories public_persons public_person_appointments

.PHONY: demo demo-down demo-reset demo-logs front charger documents init up down logs ps seed instantanes bascule reprise reset diag verif \
        vp-schema vp-referentiel vp-sequences vp-obs vp-local vp-comptes vp-document-demo schema miroir correspondances catalogue envoi

# --- démonstration : données fictives, sans accès privé (Docker sous macOS, Windows ou Linux) ---
demo:            ## Construit, démarre et remplit la démonstration : http://localhost:3000
	$(DEMO) up -d --build
	$(DEMO) run --rm demo

demo-down:       ## Arrête la démonstration (les données sont conservées)
	$(DEMO) down

demo-reset:      ## Supprime la démonstration et ses données
	$(DEMO) down -v

demo-logs:       ## Journaux de la démonstration (make demo-logs s=donnees pour un service)
	$(DEMO) logs --tail 100 $(s)

# --- environnement de l'équipe (OrbStack, accès vie-publique) ------------------
init:            ## Crée .env.local à partir du modèle
	@test -f .env.local || cp .env.local.example .env.local
	@echo ".env.local prêt"

up: init         ## Construit et démarre la pile
	$(COMPOSE) up -d --build
	@echo ""
	@echo "Site      https://observatoire.orb.local"
	@echo "Atelier   https://admin.observatoire.orb.local"
	@echo "Données   https://data.observatoire.orb.local/instantanes/manifest.json"
	@echo "VP local  https://vp.observatoire.orb.local"

front:           ## Reconstruit et relance le seul front (après une modification du site ou de l'espace gestion)
	$(COMPOSE) up -d --build front

down:            ## Arrête la pile (les données sont conservées)
	$(COMPOSE) down

logs:            ## Journaux en continu (make logs s=front pour un service)
	$(COMPOSE) logs -f $(s)

ps:
	$(COMPOSE) ps

# --- faux vie-publique : réplique fidèle de l'instance de test ----------------
vp-schema:       ## Réplique en local le schéma geo_*, documents, maires (depuis example-vp-script/schema-api.json)
	$(NODE) vie-publique/10-repliquer-schema-local.mjs --update

vp-referentiel:  ## Copie le référentiel de l'instance de TEST vers le local (CMS_API_URL / CMS_API_KEY)
	$(NODE) vie-publique/11-copier-referentiel-local.mjs --update
	$(MAKE) vp-sequences

vp-sequences:    ## Recale les compteurs d'id PostgreSQL après une copie avec identifiants
	@for t in $(VP_TABLES); do \
	  $(COMPOSE) exec -T postgres sh -c "psql -q -U \$$POSTGRES_USER -d vp_local -c \"SELECT setval(pg_get_serial_sequence('$$t','id'), COALESCE((SELECT MAX(id) FROM $$t), 0) + 1, false);\"" >/dev/null && echo "  $$t ok"; \
	done

vp-obs:          ## Crée les collections obs_* dans le faux vie-publique local
	$(NODE) vie-publique/01-obs-collections.mjs --update

vp-comptes:      ## Crée les comptes Observatoire (envoi, lecture) dans le faux vie-publique ; affiche les jetons
	$(NODE) vie-publique/02-compte-service.mjs --update

vp-document-demo: ## Crée un document source de démonstration dans le faux vie-publique (affiche son id)
	$(NODE) vie-publique/12-document-demo-local.mjs --update

vp-local: vp-schema vp-referentiel vp-obs seed   ## Tout le faux vie-publique, de zéro

schema:          ## Crée ou complète le schéma et les rôles de l'atelier (affiche les jetons techniques à la création)
	$(NODE) atelier/01-schema-atelier.mjs --update
	$(NODE) atelier/02-roles-atelier.mjs --update
	$(NODE) atelier/03-flows-atelier.mjs --update

correspondances: ## Reprend les alias arbitrés pendant le POC (après make miroir)
	$(NODE) atelier/04-correspondances-poc.mjs --update

catalogue:       ## Crée ou met à jour le catalogue des 12 indicateurs du premier lot dans l'atelier
	$(NODE) atelier/05-catalogue-indicateurs.mjs --update

documents:       ## Catalogue des documents (../Tonux ONDDL) dans l'atelier, et rattachement des imports existants
	$(NODE) atelier/07-documents.mjs --update

charger:         ## Charge les synthèses régionales (../Tonux ONDDL) dans l'atelier ; make charger demo=1 valide et publie (local), relancer=1 relit les fichiers déjà importés
	$(NODE) atelier/06-charger-regions.mjs --update $(if $(demo),--demo-valider,) $(if $(regions),--regions=$(regions),) $(if $(relancer),--relancer,)

miroir:          ## Synchronise le miroir du référentiel (vie-publique -> atelier)
	$(COMPOSE) exec donnees python -c "from app.main import synchroniser_miroir; synchroniser_miroir()"

envoi:           ## Envoie à vie-publique les lignes validées d'un import, sans contrôle de rôle (make envoi i=12)
	@test -n "$(i)" || (echo "Préciser l'import : make envoi i=<id>" && exit 1)
	$(COMPOSE) exec donnees python -c "import json; from app.main import envoyer_import; print(json.dumps(envoyer_import($(i)), ensure_ascii=False, indent=1))"

seed:            ## Vérifie les jetons et le référentiel, puis génère les instantanés
	$(COMPOSE) exec donnees python /scripts/seed_vp_local.py

instantanes:     ## Régénère tous les instantanés
	$(COMPOSE) exec donnees python -c "from app.main import generer_instantanes; generer_instantanes(None)"

bascule:         ## Simule une panne de vie-publique
	$(COMPOSE) stop vp
	@echo "vie-publique arrêté : vérifier https://observatoire.orb.local/api/etat"

reprise:         ## Relance vie-publique après le test de bascule
	$(COMPOSE) start vp

reset:           ## Supprime conteneurs ET volumes (repart de zéro)
	$(COMPOSE) down -v

diag:            ## Diagnostic : état des conteneurs, santé et derniers journaux de Directus
	$(COMPOSE) ps -a
	@echo "--- santé atelier"
	@docker inspect --format '{{json .State.Health}}' onddl-observatoire-directus-1 | tail -c 1500 || true
	@echo ""
	@echo "--- journaux atelier"
	$(COMPOSE) logs --tail 60 directus
	@echo "--- journaux postgres"
	$(COMPOSE) logs --tail 20 postgres

verif:           ## Teste la chaîne de données de bout en bout
	@echo "--- 1. fichiers produits par le service de données"
	-$(COMPOSE) exec donnees ls -la /data/instantanes
	@echo "--- 2. manifeste vu par le front (http://fichiers)"
	-$(COMPOSE) exec front wget -qO- http://fichiers/instantanes/manifest.json
	@echo ""
	@echo "--- 3. diagnostic du front"
	-$(COMPOSE) exec front wget -qO- http://127.0.0.1:3000/api/etat
	@echo ""
	@echo "--- 4. journaux du service de données"
	$(COMPOSE) logs --tail 30 donnees
