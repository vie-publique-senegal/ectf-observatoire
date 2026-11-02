# ONDDL – Index des livrables de conception (mis à jour le 20 octobre 2026)

| Livrable | Format | Lien |
| --- | --- | --- |
| Dossier de cadrage produit (spécifications, backlog, dictionnaire, planning) | Document | https://claude.ai/code/artifact/04c048bf-40b1-4c0a-a648-43bb50cfba51 |
| Personas et parcours utilisateurs | Document | https://claude.ai/code/artifact/1d14ce6b-ea7f-46ee-bc91-6934c47b5e38 |
| Charte graphique et design system | Design system | https://claude.ai/artifact/7iWaXgZAnXfr1kcPYiuEM5 |
| Wireframes (9 écrans) | Canevas de design | https://claude.ai/artifact/8C755e9nE6JSvBWBEBJ8sJ |
| Maquettes et prototype cliquable (6 écrans) | Canevas de design | https://claude.ai/artifact/H2m5GFs79KpXWH3Vg2U2rP |
| Dossier d'architecture technique (Next.js, Directus, PostGIS) | Document | https://claude.ai/code/artifact/dfa94370-c156-4233-aaf3-cc0d6c03d092 |
| Modèle de données (+ script onddl_schema.sql) | Document + SQL | https://claude.ai/code/artifact/2da0ea80-eaca-45a8-b4a7-1803423bb424 |
| Analyse protection des données personnelles | Document | https://claude.ai/code/artifact/76ababf6-2b67-42d8-93ad-f654da753e0c |
| Choix d'hébergement et déploiement (+ onddl-deploiement.zip) | Document + archive | https://claude.ai/code/artifact/d26ef883-795e-4778-b65f-07cc86583d64 |
| POC V1 pour présentation client (F01–F09 sur données réelles, 9 oct. 2026) | Application web | https://claude.ai/artifact/L17pbLvvWUYL6KxD8fiKMj |
| Plan de mise en place et architecture avec vie-publique (mis à jour le 20 oct. 2026 avec l'avancement) | Document | https://claude.ai/code/artifact/c18d02fb-97d4-4b64-a363-11aa30219b0d |
| Infrastructure Observatoire (docker-compose, service de données, scripts .mjs) | Dépôt local onddl-observatoire-infra | Mac de l'équipe : Platform Observabilité/onddl-observatoire-infra |

Décisions bloquantes avant J1 (13 nov. 2026) : licence Directus (v11 BSL / v12 MSCL), offre d'hébergement SENUM, codes territoriaux officiels, référent protection des données ; accord de l'équipe vie-publique sur obs_* et les deux comptes ; qui crée les documents sources dans vie-publique ; moteur des blocs vie-publique ; nomenclature financière (ressources propres 70–74, transferts 75 et 10).

POC V1 (9 oct. 2026) : 601 CT, population ANSD 2013/2023, finances 2019–2024 pour 283 CT (7 régions), gouvernance pour 125 CT ; 2 058 anomalies de lecture et 175 alertes de cohérence relevées dans les fichiers ; pilote proposé de 20 communes (Kolda, Sédhiou, Ziguinchor).

Cadrage post-atelier (19 oct. 2026) : l'Observatoire est une instance externe à vie-publique (son Directus « atelier », sa base, son front Nuxt, domaine distinct) sur l'infra Coolify mutualisée. Saisie, import et validation dans l'atelier ; les données validées sont poussées par API dans les collections obs_* de vie-publique, dépôt de référence réutilisable. Le front Observatoire lit le détail via des instantanés JSON, l'API vie-publique en direct, l'atelier en secours.

Avancement (20 oct. 2026), construit et testé en local (OrbStack, faux vie-publique répliqué de l'instance de test) :
- vie-publique : référentiel geo_* (geo_entities, geo_entity_versions, geo_entity_names, geo_events, geo_demographic_observations), maires (public_person_appointments), documents — lus, jamais modifiés. Nouvelles collections obs_indicators, obs_indicator_values, obs_finances, obs_governance (clé uk, version, source_document obligatoire) ; comptes « Observatoire – envoi » et « Observatoire – lecture ». Plus d'obs_agg_* (totaux calculés à la lecture), ni obs_population, obs_sources, obs_publications.
- atelier : miroir_entites / miroir_noms, atelier_imports, atelier_lignes_finances / _gouvernance / _valeurs, atelier_anomalies, atelier_correspondances, atelier_indicateurs (12 indicateurs du premier lot), atelier_envois, contenus_* ; rôles Analyste, Validateur, Administrateur ; 7 flows (Traiter un import, Relancer le traitement, Calculer les indicateurs, Envoyer à vie-publique, Envoyer le catalogue, Synchroniser le référentiel).
- service de données : importeurs finances, gouvernance (.xlsx/.xlsb), gabarit indicateurs ; calcul IND-02 à IND-08 ; envoi idempotent ; instantanés.
- Reste : passage sur l'instance de test vie-publique, synchronisation automatique du référentiel, front, carte, blocs vie-publique (moteur dashboards VP recommandé à la place du layer obs-widgets).
