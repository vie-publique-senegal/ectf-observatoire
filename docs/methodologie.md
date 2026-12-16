# Méthodologie et réplication

Ce document décrit comment l'Observatoire collecte, contrôle, publie et sert les
données, et comment reproduire la plateforme ailleurs. Il décrit le code tel qu'il est
dans ce dépôt. Les éléments non implémentés sont signalés comme tels.

## Sommaire

1. [Collecte et provenance](#1-collecte-et-provenance)
2. [Lecture et nettoyage](#2-lecture-et-nettoyage)
3. [Rattachement au référentiel](#3-rattachement-au-référentiel)
4. [Contrôles et validation](#4-contrôles-et-validation)
5. [Modèle de données](#5-modèle-de-données)
6. [Référentiel géographique](#6-référentiel-géographique)
7. [Calcul des indicateurs](#7-calcul-des-indicateurs)
8. [Architecture de résilience](#8-architecture-de-résilience)
9. [Génération des instantanés](#9-génération-des-instantanés)
10. [Installation indépendante et adaptation](#10-installation-indépendante-et-adaptation)
11. [Jeux de données de démonstration](#11-jeux-de-données-de-démonstration)
12. [Ressources nécessaires](#12-ressources-nécessaires)
13. [Limites et dépendances externes](#13-limites-et-dépendances-externes)
14. [Licences](#14-licences)

---

## 1. Collecte et provenance

### Données importées

Trois thèmes d'import passent par le service de données
([`services/donnees`](../services/donnees)). Les formats acceptés sont `.xlsx` et
`.xlsb`. Un fichier `.xls` est refusé, avec une demande de réenregistrement.

| Thème | Fichier attendu | Producteur | Code de lecture |
| --- | --- | --- | --- |
| `finances` | Synthèse régionale des finances locales (« SYNTHESE <RÉGION> FL ») : prévu et réalisé, par section (fonctionnement ou investissement), sens (recette ou dépense) et chapitre | Agences régionales de développement (ARD) | [`importeurs/finances.py`](../services/donnees/app/importeurs/finances.py) |
| `gouvernance` | Synthèse régionale de gouvernance locale (« Synthese_Reg_<Région> ») : sessions, délibérations, personnel, état civil… | ARD | [`importeurs/gouvernance.py`](../services/donnees/app/importeurs/gouvernance.py), voir aussi [indicateurs-gouvernance.md](indicateurs-gouvernance.md) |
| `indicateurs` | Gabarit [`gabarit-indicateurs.xlsx`](gabarit-indicateurs.xlsx), feuille « Valeurs » (région, collectivité, identifiant, code indicateur, année, valeur, modalité, preuve) | ONDDL, saisie en ligne, calcul automatique | [`importeurs/indicateurs.py`](../services/donnees/app/importeurs/indicateurs.py) |

Les gabarits de dépôt sont décrits dans
[Gabarits de dépôt des données](<Gabarits de dépôt des données – Observatoire ONDDL.md>).

### Provenance obligatoire

Tout import doit être rattaché à trois informations :

- une **région** ;
- un **document source**, décrit dans le catalogue `contenus_documents` puis copié dans
  vie-publique ;
- une **édition** (`source_edition`).

Sans ces éléments, le traitement est refusé. Chaque ligne publiée conserve son document
source, son édition, sa version et sa date d'envoi.

### Données lues dans vie-publique

| Donnée | Collection vie-publique | Origine indiquée dans les scripts de référence |
| --- | --- | --- |
| Découpage administratif et historique | `geo_entities`, `geo_entity_versions`, `geo_events` | Décrets 2021-689 et 2021-855 (Journal officiel) |
| Graphies des noms | `geo_entity_names` | Journal officiel, RGPH-5 |
| Population | `geo_demographic_observations` | ANSD, RGPH-5 (2023), répertoire des localités |
| Maires en fonction | `public_person_appointments`, `public_persons` | vie-publique |
| Documents sources | `documents` | Catalogue de l'Observatoire, copié dans vie-publique |

Les scripts d'import de ce référentiel dans vie-publique sont fournis **à titre de
référence** dans [`example-vp-script/`](../example-vp-script). Ils proviennent d'un autre
projet et ne s'exécutent pas depuis ce dépôt : leurs fichiers `data/` et `lib/env.mjs` sont
absents.

## 2. Lecture et nettoyage

Fonctions communes : [`importeurs/commun.py`](../services/donnees/app/importeurs/commun.py).

- **Valeurs calculées** : les classeurs sont lus en valeurs calculées, pas en formules.
  Un zéro issu d'une formule qui recopie une case vide d'une autre feuille est lu comme
  « non renseigné », et non comme zéro.
- **Deux mises en page** sont acceptées : une feuille par collectivité, ou une feuille par
  année. La première est prioritaire ; la seconde ne fait que compléter.
- **Montants** :
  - les mentions ND, NI, NC, « néant », « en cours » deviennent des valeurs nulles ;
  - la lettre « O » saisie à la place d'un zéro est lue comme 0 ;
  - les erreurs de formule (`#…`) sont signalées ;
  - la virgule décimale, les séparateurs de milliers, le suffixe FCFA et les nombres
    formatés comme des dates sont pris en charge.
- **Lignes ignorées** : les totaux généraux et récapitulatifs, ainsi que les pourcentages
  et taux dérivés, sont recalculés plutôt que repris.
- **Données personnelles** : les feuilles « liste des conseillers », « liste personnel »,
  « information générale » et « sommaire » des synthèses de gouvernance sont
  **ignorées**.
- **Normalisation des noms** :
  - passage en minuscules et suppression des accents ;
  - « œ » devient « oe » ;
  - apostrophes et tirets deviennent des espaces ;
  - les suffixes de feuille sont retirés ;
  - une forme phonétique simplifiée est ajoutée (y → i, ph → f, lettres doublées).

## 3. Rattachement au référentiel

Chaque ligne doit être rattachée à une collectivité du référentiel, à l'intérieur de la
région de l'import. L'atelier **ne crée jamais** de collectivité.

Les étapes sont appliquées dans cet ordre :

1. **Correspondance enregistrée** dans `atelier_correspondances` : alias arbitré par un
   analyste. Les 46 alias arbitrés pendant le POC sont chargés par
   [`atelier/04-correspondances-poc.mjs`](../atelier/04-correspondances-poc.mjs).
2. **Nom exact**, actuel ou ancien. Un préfixe « CD » désigne un conseil départemental.
3. **Rapprochement approché** : forme phonétique, puis similarité RapidFuzz (WRatio) d'au
   moins 90. Le rattachement est accepté, mais il **génère une alerte**. Des
   suggestions sont proposées à partir de 70.
4. **Nom ambigu ou introuvable** : la ligne n'est pas rattachée et une anomalie
   bloquante est créée. L'analyste peut alors enregistrer une correspondance et relancer
   le traitement.

## 4. Contrôles et validation

### Anomalies

Chaque import produit un rapport et des anomalies, de deux gravités :

- **Bloquante** : la ligne ne peut pas être envoyée tant que l'anomalie est ouverte.
- **Alerte** : à examiner ; la ligne peut être envoyée.

| Thème | Anomalies bloquantes | Alertes (exemples) |
| --- | --- | --- |
| Commun | Valeur illisible, erreur de formule, collectivité inconnue ou ambiguë | Montant saisi en texte, rapprochement approché |
| Finances | Montant négatif, fichier sans montant | Réalisé supérieur au prévu (dépenses) ; total incohérent ; écart anormal (au-delà de ×5 en fonctionnement ou ×20 en investissement par rapport à la médiane des autres années, sur au moins 3 années et 1 million de FCFA) ; divergence entre feuilles |
| Gouvernance | Valeur négative, fichier sans valeur | Valeur non entière, effectifs incohérents, numérateur supérieur au dénominateur, libellé non reconnu |
| Indicateurs | Indicateur inconnu, identifiant inconnu, collectivité hors région, année invalide, modalité inconnue, valeur manquante ou sous la borne minimale | Doublon, preuve manquante, valeur au-dessus du seuil d'alerte |

### États d'une ligne

Une ligne passe par les états `brouillon`, `a_valider`, puis `valide` ou `rejete` (un
rejet exige un motif).

Quand un fichier est retraité :

- les lignes en brouillon ou à valider sont mises à jour ;
- les lignes **validées** ou **rejetées** ne sont jamais modifiées : une différence
  produit une alerte.

### Circuit de validation

| Étape | Action | Qui |
| --- | --- | --- |
| Soumis | Contrôle des anomalies, proposition à la validation | Analyste ou validateur |
| Contrôlé | Vérification métier | Validateur **différent du déposant** |
| Vérifié | Publication (envoi vers vie-publique) | Validateur |
| Publié | — | — |

Les droits sont portés par trois rôles Directus (Analyste, Validateur, Administrateur),
créés par [`atelier/02-roles-atelier.mjs`](../atelier/02-roles-atelier.mjs). Le service
de données vérifie le rôle avant tout envoi.

> **Limite connue.** La règle « validateur différent du déposant » est appliquée par
> l'interface de gestion ([`front/pages/gestion/validation.vue`](../front/pages/gestion/validation.vue)),
> pas par les permissions Directus. Un validateur qui passe directement par l'atelier
> Directus peut donc la contourner.

### Envoi

L'envoi vers vie-publique respecte les règles suivantes :

- **Idempotence** : il repose sur une clé unique (`uk`), par exemple
  collectivité|année|section|sens|chapitre pour les finances. Une création reçoit la
  version 1, et chaque modification incrémente la version.
- **Exclusions** : une ligne qui porte une anomalie bloquante ouverte n'est pas envoyée.
- **Retrait** : une ligne rejetée après envoi est archivée dans vie-publique.
- **Traçabilité** : chaque envoi est journalisé dans `atelier_envois`.

## 5. Modèle de données

### Atelier (Directus de l'Observatoire)

Le modèle est défini dans [`atelier/lib/modele-atelier.mjs`](../atelier/lib/modele-atelier.mjs).

| Collection | Contenu |
| --- | --- |
| `miroir_entites`, `miroir_noms` | Copie en lecture seule du référentiel vie-publique (identifiant vie-publique, niveau, parent, code officiel, graphies) |
| `atelier_imports` | Fichier déposé, thème, région, document source, édition, statut, rapport |
| `atelier_lignes_finances` | Collectivité, année, section, sens, chapitre, montants prévu et réalisé |
| `atelier_lignes_gouvernance` | Sessions tenues et requises, date de vote du budget, compte administratif, indicateurs complémentaires |
| `atelier_lignes_valeurs` | Collectivité, indicateur, année, valeur ou modalité, preuve |
| `atelier_anomalies`, `atelier_correspondances`, `atelier_envois` | Contrôles, alias de noms, journal des envois |
| `atelier_indicateurs` | Catalogue des indicateurs (définition, unité, mode, bornes, fiche publique) |
| `atelier_signalements` | Signalements du public. L'adresse électronique, facultative, n'est lisible que par les validateurs et administrateurs |
| `contenus_documents`, `contenus_pages`, `contenus_publications` | Contenus éditoriaux et catalogue des documents sources |

Les trois tables de lignes partagent des champs de circuit : `import`, `etat`,
`motif_rejet`, `version`, `uk`, `source_document`, `source_edition`, `user_created`.

### Dépôt de référence (vie-publique)

Le modèle est défini dans [`vie-publique/lib/modele-obs.mjs`](../vie-publique/lib/modele-obs.mjs).

| Collection | Contenu |
| --- | --- |
| `obs_indicators` | Catalogue publié |
| `obs_indicator_values` | Valeurs d'indicateurs |
| `obs_finances` | Lignes financières |
| `obs_governance` | Lignes de gouvernance |

Toutes portent `source_document` (obligatoire), `source_edition`, `version`, `date_sent`
et une clé unique `uk`. Aucun agrégat n'est stocké : la population reste dans
`geo_demographic_observations`.

## 6. Référentiel géographique

- **Source de vérité** : le référentiel `geo_*` de vie-publique, avec les niveaux région,
  département, arrondissement, commune et ville, et des périodes de validité.
- **Collectivités traitées** : communes, villes et départements (conseils
  départementaux), soit environ 600 entités selon le référentiel courant.
- **Miroir** : l'atelier en garde une copie, mise à jour par
  `synchroniser_miroir` (manuellement ou chaque nuit).
- **Cartographie** : [`front/server/assets/geo.json`](../front/server/assets/geo.json)
  contient les contours SVG pré-projetés des 14 régions et 45 départements, dérivés de
  geoBoundaries (gbOpen SEN ADM1/ADM2, CC BY 4.0). Ces contours ne sont pas officiels.
- **Pôles territoriaux** :
  - les regroupements de régions sont définis dans
    [`front/server/assets/poles.json`](../front/server/assets/poles.json) ;
  - seul le pôle Casamance est actif, les autres sont des propositions à valider ;
  - les 20 communes pilotes sont listées dans `pilotes.json`.
- **Prévu mais absent du dépôt** :
  - le dossier [`geo/`](../geo) est servi par le service `fichiers`, mais il est vide ;
  - le pipeline `onddl-geo` (TopoJSON versionnés) n'existe pas dans ce dépôt ;
  - les limites communales officielles manquent.

## 7. Calcul des indicateurs

Le catalogue complet, avec définitions, unités, bornes et fiches de lecture, est dans
[`atelier/05-catalogue-indicateurs.mjs`](../atelier/05-catalogue-indicateurs.mjs).

Les indicateurs financiers sont calculés par
[`importeurs/calcul.py`](../services/donnees/app/importeurs/calcul.py) à partir des
seules **lignes validées**.

| Code | Indicateur | Règle |
| --- | --- | --- |
| IND-01 | Population de référence | Référentiel (ANSD) |
| IND-02 | Recettes réalisées | Recettes réalisées de fonctionnement + investissement, hors reports (chapitre 12) |
| IND-03 | Ressources propres | Σ chapitres 70 à 74, recettes de fonctionnement réalisées. Nomenclature retenue **provisoirement** |
| IND-04 | Transferts reçus | Chapitre 75 en fonctionnement (FDD) + chapitre 10 en investissement (FECT) |
| IND-05 | Part des transferts | IND-04 / IND-02 × 100 |
| IND-06 | Taux de réalisation des recettes | Réalisé / prévu, hors reports |
| IND-07 | Taux d'exécution des dépenses | Réalisé / prévu (fonctionnement + investissement) |
| IND-08 | Investissement par habitant | Dépenses d'investissement réalisées / population |
| IND-09 à IND-11 | Publication du budget, publication des comptes, concertations | Saisis (modalités ou décompte) |
| IND-12 | Équipements de proximité fonctionnels | Saisi (IND-18 + IND-19 + IND-20) |
| IND-13 | Taux d'équipement | Investissement réalisé / (recettes de fonctionnement − chapitre 12) × 100 |
| IND-14, IND-15 | Part de l'investissement, du fonctionnement | Dans les dépenses réalisées totales |
| IND-16, IND-17 | Part du FDD, des ressources propres | Dans IND-02 |
| IND-18 à IND-20 | Écoles élémentaires, établissements moyen-secondaire, postes de santé | Saisis (inventaires ARD) |
| IND-21 | Habitants par poste de santé | Saisi (IND-01 / IND-20) |

Les ratios IND-13 à IND-17 reprennent l'étude de faisabilité de l'ONDDL (ADL, 2014,
annexe 7).

Règles du calcul :

- une année n'est calculée que si **toutes** ses lignes financières sont validées ;
- le total d'une section est la ligne TOTAL du fichier, à défaut la somme des chapitres ;
- une année sans exécution est ignorée ;
- la population retenue est l'observation la plus récente jusqu'à l'année considérée, à
  défaut la plus proche après.

Le résultat est un classeur au format du gabarit indicateurs, avec une feuille
« Calcul » qui détaille les grandeurs utilisées. Ce classeur est **redéposé comme un
import** : les valeurs calculées suivent donc le même circuit de contrôle et de
validation que les autres.

## 8. Architecture de résilience

Le site public lit ses données dans cet ordre
([`front/server/utils/donnees.ts`](../front/server/utils/donnees.ts)) :

1. **Instantanés JSON**, servis par le service `fichiers` (Caddy) derrière un CDN, avec
   un délai de 2 s.
2. **API vie-publique** en lecture directe, avec le jeton de lecture et un délai de 3 s
   par défaut.
3. **Atelier**, en secours : lignes au statut `valide`, pour les valeurs, les finances et
   la gouvernance uniquement.

Autres protections :

- Le CDN continue de servir les instantanés pendant **7 jours** en cas de panne de
  l'origine (`stale-if-error`, voir [`fichiers/Caddyfile`](../fichiers/Caddyfile)).
- Le front garde en mémoire les données du portail 10 minutes, tant que la version du
  manifeste ne change pas.
- Les écritures d'instantanés sont **atomiques** (fichier temporaire puis
  renommage) : un lecteur ne voit jamais un fichier à moitié écrit.
- La base et le cache sont sur un réseau Docker interne. Les sauvegardes PostgreSQL sont
  quotidiennes.
- Diagnostic : `/api/etat` indique l'origine effective des données ; `make bascule`
  simule une panne de vie-publique en local.

Limite : la fiche détaillée d'une collectivité (`ct/<slug>.json`) n'est lue que dans les
instantanés. Si ceux-ci ne sont pas générés, la page reste vide.

## 9. Génération des instantanés

Code : `generer_instantanes` dans
[`services/donnees/app/main.py`](../services/donnees/app/main.py). Les instantanés sont
lus **uniquement** dans vie-publique (données publiées) ; rien n'est lu dans l'atelier.

| Fichier | Contenu |
| --- | --- |
| `referentiel/entites.json` | Collectivités publiées, avec parent et ville (génération complète uniquement) |
| `ct/<slug>.json` | Par collectivité : entité, valeurs d'indicateurs, finances, gouvernance, population, maire en fonction, date de génération |
| `indicateurs/<code>.json`, `indicateurs/index.json` | Valeurs par indicateur et catalogue |
| `manifest.json` | Version (horodatage), date de génération, portée (`complete` ou `partielle`), nombre de collectivités mises à jour |

| Déclencheur | Portée |
| --- | --- |
| Après chaque envoi réussi vers vie-publique | Collectivités concernées |
| Tâche de nuit, `make instantanes` ou `POST /instantanes/regenerer` | Complète |
| Webhook vie-publique ([spécification](webhooks-vie-publique.md)) | **Non implémenté** |

Les agrégats départementaux, régionaux et nationaux ne sont pas pré-calculés : le site
les recalcule à partir des valeurs communales.

## 10. Installation indépendante et adaptation

### Sans l'infrastructure de Vie Publique

L'Observatoire a besoin d'une instance Directus qui joue le rôle de dépôt de référence
et qui expose le modèle `geo_*`, `documents` et `obs_*`. Pour s'en passer :

1. **Faux vie-publique** :
   - démarrer le service `vp` du profil `vp-local`
     ([installation locale](installation-locale.md)), ou une instance Directus 11
     équivalente sur un serveur ;
   - créer son schéma avec `make vp-schema`, qui réplique la structure à partir de la
     l'extrait de schéma OpenAPI [`example-vp-script/schema-api.json`](../example-vp-script/schema-api.json),
     puis `make vp-obs` et `make vp-comptes`.
2. **Référentiel** : charger son propre référentiel territorial dans `geo_entities`,
   `geo_entity_versions`, `geo_entity_names` et, si disponible,
   `geo_demographic_observations`. Pour cela, utiliser l'interface Directus, l'API, ou
   des scripts inspirés de [`example-vp-script/`](../example-vp-script).
3. Pointer `VP_API_URL`, `VP_READ_TOKEN` et `VP_WRITE_TOKEN` vers cette instance, puis
   suivre [deploiement.md](deploiement.md).

### Pour un autre pays ou un autre découpage

| Élément | Où l'adapter |
| --- | --- |
| Niveaux de collectivités traités | `NIVEAUX_REFERENTIEL`, `NIVEAUX_COLLECTIVITES` et lecture du référentiel dans [`services/donnees/app/main.py`](../services/donnees/app/main.py) |
| Lecture des fichiers sources (mise en page, libellés, chapitres budgétaires) | [`importeurs/finances.py`](../services/donnees/app/importeurs/finances.py), [`importeurs/gouvernance.py`](../services/donnees/app/importeurs/gouvernance.py) |
| Nomenclature budgétaire (ressources propres 70–74, transferts 75 et 10, reports 12) | [`importeurs/calcul.py`](../services/donnees/app/importeurs/calcul.py) et le calcul miroir du site ([`front/server/utils/portail.ts`](../front/server/utils/portail.ts)) |
| Catalogue d'indicateurs | [`atelier/05-catalogue-indicateurs.mjs`](../atelier/05-catalogue-indicateurs.mjs) et table `IND` de [`front/utils/portail.js`](../front/utils/portail.js) |
| Contours cartographiques | [`front/server/assets/geo.json`](../front/server/assets/geo.json) : chemins SVG pré-projetés (`geoReg`, `geoDep`, `mapH`) |
| Pôles et communes pilotes | [`front/server/assets/poles.json`](../front/server/assets/poles.json), [`pilotes.json`](../front/server/assets/pilotes.json) |
| Textes, institution porteuse, coordonnées | [`front/utils/portail.js`](../front/utils/portail.js), [`front/components/PiedDePage.vue`](../front/components/PiedDePage.vue), variables `ADL_*` |
| Monnaie et formats | [`front/utils/format.ts`](../front/utils/format.ts) |

L'interface et le code sont en français. Les textes du site sont aujourd'hui écrits en
dur dans [`front/utils/portail.js`](../front/utils/portail.js), sans mécanisme de
traduction.

## 11. Jeux de données de démonstration

Le dépôt contient une **démonstration autonome**, avec des données fictives : elle se lance
avec `make demo` (voir [installation locale, parcours A](installation-locale.md#a-démonstration-make-demo)).
Elle ne demande aucun accès à vie-publique ni aucun fichier privé.

| Élément | Emplacement | Contenu |
| --- | --- | --- |
| Territoires | [`demo/territoires.json`](../demo/territoires.json) | 4 régions et leurs départements, sous leur vrai nom pour la carte ; 21 communes fictives (« Démo Baobab »…) |
| Population et maires | Générés par [`demo/charger.mjs`](../demo/charger.mjs) | Fictifs, avec un tirage stable d'une exécution à l'autre |
| Synthèses régionales | [`demo/synthese/`](../demo/synthese) | Finances et gouvernance de Kolda, Sédhiou et Ziguinchor, au format des fichiers ARD (2020 à 2024) |
| Fichier d'essai | [`demo/a-importer/`](../demo/a-importer) | Finances de Kaffrine, volontairement imparfaites (montants en texte, commune introuvable…), à déposer dans l'espace de gestion |
| Générateur | [`demo/generer-classeurs.py`](../demo/generer-classeurs.py) | Recrée les classeurs, avec un tirage fixe |
| Gabarit de saisie | [`gabarit-indicateurs.xlsx`](gabarit-indicateurs.xlsx) | Gabarit vide des indicateurs saisis |

Les classeurs de démonstration suivent les mêmes contrôles que les vrais fichiers. Ils
sont ensuite validés et publiés automatiquement (`--demo-valider`), sans la règle des
quatre yeux. Le script refuse de s'exécuter sur une adresse non locale.

Le référentiel **réel** n'est pas dans le dépôt. Il en va de même des fichiers régionaux
**réels**, des fichiers `data/` des scripts de référence (découpage, population) et du
dossier `../Tonux ONDDL`. Le parcours de l'équipe les obtient de l'instance de test
vie-publique et des fichiers de l'ONDDL.

## 12. Ressources nécessaires

| Ressource | Minimum indicatif |
| --- | --- |
| Serveur | 4 vCPU, 8 Go de RAM, 80 Go de disque (Docker) |
| Poste de développement | Docker, 4 Go de RAM disponibles, Node.js 20, `make` |
| Logiciels | Directus 11 (image officielle), PostgreSQL 16, Redis 7, Python 3.12, Node.js 20, Caddy 2 |
| Services externes | Une instance Directus de référence (vie-publique ou équivalent) ; SMTP pour les invitations ; un CDN (recommandé) ; Sentry (facultatif) |
| Compétences | Administration Docker et Directus ; Python pour adapter les importeurs ; Vue/Nuxt pour le site ; connaissance des finances locales pour valider les données |
| Équipe métier | Au moins deux validateurs, puisque la règle des quatre yeux en exige deux |

## 13. Limites et dépendances externes

- **vie-publique** :
  - c'est le dépôt de référence, avec son schéma `geo_*`, `documents` et `obs_*` ;
  - une évolution de son schéma peut casser les lectures et les envois ;
  - il n'existe pas encore de contrat d'API versionné ni de tests automatiques contre
    une instance de recette.
- **Directus** : la version doit rester alignée sur celle de vie-publique (11.5.1 par
  défaut). La licence de Directus est distincte de celle de ce dépôt (voir § 14).
- **Qualité des sources** : les synthèses régionales ont des formats hétérogènes. Les
  contrôles réduisent le risque d'erreur sans le supprimer, d'où la validation humaine.
- **Couverture** : les régions disponibles dépendent des fichiers transmis par les ARD,
  et les indicateurs de transparence sont en cours de collecte.
- **Cartographie** : les contours sont non officiels et il n'y a pas de limites
  communales.
- **Non implémenté** :
  - webhook de vie-publique ;
  - agrégats pré-calculés ;
  - pipeline `onddl-geo` ;
  - composant carte réutilisable `<obs-carte>` et intégration `/embed/carte` ;
  - widgets sur vie-publique.

  Tous ces éléments étaient prévus dans les documents de conception d'octobre 2026.
- **Tests** : aucun test automatisé. `make demo` sert de test de bout en bout, à
  lancer manuellement ; `make verif` et `make diag` servent au diagnostic.
- **Polices** : elles sont chargées depuis Google Fonts. Chaque visiteur émet donc une
  requête vers un tiers.

## 14. Licences

| Élément | Licence | Remarque |
| --- | --- | --- |
| Code source de ce dépôt | GNU AGPL v3 uniquement, `AGPL-3.0-only` ([LICENSE](../LICENSE)) | Copyright (C) 2026 Vie Publique Sénégal. Une version modifiée offerte en ligne doit publier son code source |
| Dépendances du site (Nuxt, Vue, SheetJS…) | MIT, ISC, Apache-2.0, BSD… | Compatibles avec l'AGPL v3 |
| Dépendances Python (FastAPI, httpx, openpyxl, pandas, RapidFuzz, pyxlsb…) | MIT, BSD, Apache-2.0, LGPL v3+ (pyxlsb) | Compatibles avec l'AGPL v3 |
| Directus | BSL 1.1 (non open source au sens de l'OSI) | Utilisé comme service via son image officielle ; ni modifié ni distribué par ce dépôt. Les conditions d'usage en production sont à vérifier par chaque organisation qui déploie |
| Contours `geo.json` | CC BY 4.0 (geoBoundaries) | Attribution affichée sur la carte |
| Polices Public Sans, IBM Plex Mono | SIL Open Font License 1.1 | |
| Données publiées (finances, gouvernance, indicateurs, documents) | **À préciser** par leurs producteurs (ADL/ONDDL, ARD, ANSD) | Le site affiche « Licence ouverte à confirmer » |
| Textes éditoriaux du site | **À préciser** | |
