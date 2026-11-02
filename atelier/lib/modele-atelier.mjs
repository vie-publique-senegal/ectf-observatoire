/**
 * Modèle de l'atelier Directus de l'Observatoire.
 *
 * Principes :
 *   - les champs de DONNÉES des lignes reprennent exactement les noms des collections obs_*
 *     de vie-publique (entity, year, section, amount_executed…) : l'envoi est une copie, pas
 *     une traduction ;
 *   - les champs de CIRCUIT (état, import, anomalies, envoi) sont propres à l'atelier, en français ;
 *   - entity = identifiant geo_entities de vie-publique, via le miroir local (miroir_entites,
 *     même identifiant) : l'atelier ne crée jamais de collectivité ;
 *   - uk = la clé d'unicité de la collection obs_* cible : un renvoi met à jour, sans doublon.
 */

export const DOSSIERS = [
  { collection: 'atelier', meta: { icon: 'construction', note: 'Circuit import → contrôle → validation → envoi', sort: 1 } },
  { collection: 'referentiel', meta: { icon: 'public', note: 'Miroir en lecture seule du référentiel vie-publique', sort: 2 } },
  { collection: 'contenus', meta: { icon: 'article', note: 'Contenus éditoriaux du site', sort: 3 } },
]

// --------------------------------------------------------------------------- briques
const pk = { field: 'id', type: 'integer', meta: { hidden: true, readonly: true }, schema: { is_primary_key: true, has_auto_increment: true } }
const pkVp = { field: 'id', type: 'integer', meta: { readonly: true, note: 'Identifiant vie-publique (geo_entities.id), recopié tel quel.' },
  schema: { is_primary_key: true, has_auto_increment: false } }

const choix = (...valeurs) => ({ choices: valeurs.map(([value, text]) => ({ value, text })) })

const champ = (field, type, note, o = {}) => ({
  field, type,
  meta: { note, interface: o.interface ?? null, options: o.options ?? null, display: o.display ?? null,
          required: !!o.requis, readonly: !!o.lectureSeule, hidden: !!o.cache, width: o.largeur ?? 'half',
          special: o.special ?? null, conditions: o.conditions ?? null },
  schema: { is_nullable: !o.requis, ...(o.schema ?? {}) },
})
const liste = (field, note, valeurs, o = {}) =>
  champ(field, 'string', note, { ...o, interface: 'select-dropdown', display: 'labels', options: choix(...valeurs) })
const m2o = (field, note, o = {}) =>
  champ(field, 'integer', note, { ...o, interface: 'select-dropdown-m2o', special: ['m2o'], schema: { is_indexed: true } })
const fichier = (field, note, o = {}) =>
  champ(field, 'uuid', note, { ...o, interface: 'file', display: 'file', special: ['file'] })
const json = (field, note, o = {}) =>
  champ(field, 'json', note, { ...o, interface: 'input-code', options: { language: 'json' }, special: ['cast-json'], largeur: 'full' })
const date_creation = { field: 'date_created', type: 'timestamp', meta: { special: ['date-created'], readonly: true, width: 'half', interface: 'datetime' }, schema: {} }
const auteur = { field: 'user_created', type: 'uuid', meta: { special: ['user-created'], readonly: true, width: 'half', interface: 'select-dropdown-m2o', display: 'user' }, schema: {} }
const montant = (field, note) => champ(field, 'decimal', note, { schema: { numeric_precision: 20, numeric_scale: 2 } })

const ETATS_LIGNE = [['brouillon', 'Brouillon'], ['a_valider', 'À valider'], ['valide', 'Validé'], ['rejete', 'Rejeté']]

/** Champs de circuit communs aux lignes de données. */
const circuit = (cleUk) => [
  m2o('import', 'Import d’origine.', { requis: true }),
  m2o('document', 'Document source (catalogue de l’Observatoire, Contenus › Documents).'),
  champ('ligne_source', 'integer', 'Numéro de ligne dans le fichier importé.', { lectureSeule: true }),
  liste('etat', 'Étape du circuit. Seul un validateur peut passer une ligne en « Validé ».', ETATS_LIGNE,
    { requis: true, schema: { default_value: 'brouillon', is_indexed: true } }),
  champ('motif_rejet', 'text', 'Motif obligatoire en cas de rejet.', { interface: 'input-multiline', largeur: 'full',
    conditions: [{ name: 'Obligatoire si rejet', rule: { _and: [{ etat: { _eq: 'rejete' } }] }, required: true }] }),
  champ('version', 'integer', 'Incrémentée à chaque correction après envoi.', { requis: true, schema: { default_value: 1 } }),
  m2o('envoi', 'Dernier envoi vers vie-publique.', { lectureSeule: true }),
  champ('envoye_le', 'timestamp', 'Date du dernier envoi réussi.', { lectureSeule: true }),
  champ('uk', 'string', `Clé d'unicité, identique à celle de vie-publique : ${cleUk}.`, { requis: true, lectureSeule: true, schema: { is_unique: true } }),
  champ('source_document', 'integer', 'Copie du document source dans vie-publique (documents.id), renseignée à l’envoi.', { lectureSeule: true }),
  champ('source_edition', 'string', 'Libellé de la source.', { requis: true }),
  date_creation, auteur,
]

const rel = (collection, field, related_collection, on_delete = 'NO ACTION') =>
  ({ collection, field, related_collection, schema: { on_delete } })

// --------------------------------------------------------------------------- collections
export const COLLECTIONS = [
  // --- référentiel (miroir) ---
  {
    collection: 'miroir_entites', groupe: 'referentiel',
    meta: { icon: 'location_city', note: 'Copie de geo_entities + version en vigueur. Alimentée par la synchronisation, jamais saisie.', display_template: '{{name_current}} ({{level}})', archive_field: null },
    fields: [
      pkVp,
      champ('slug', 'string', null, { requis: true, schema: { is_unique: true } }),
      liste('level', 'Niveau.', [['region', 'Région'], ['departement', 'Département'], ['arrondissement', 'Arrondissement'], ['commune', 'Commune'], ['ville', 'Ville']], { requis: true }),
      champ('name_current', 'string', 'Nom en vigueur.', { requis: true }),
      m2o('parent', 'Rattachement en vigueur.'),
      m2o('ville', 'Ville de rattachement (communes de Dakar, Pikine, Guédiawaye, Rufisque, Thiès).'),
      champ('official_code', 'string', 'Code officiel, s’il existe.'),
      champ('synchronise_le', 'timestamp', 'Date d’entrée dans le miroir.', { lectureSeule: true }),
    ],
    relations: [rel('miroir_entites', 'parent', 'miroir_entites'), rel('miroir_entites', 'ville', 'miroir_entites')],
  },
  {
    collection: 'miroir_noms', groupe: 'referentiel',
    meta: { icon: 'label', note: 'Copie de geo_entity_names : toutes les graphies connues, pour rapprocher les libellés des fichiers.', display_template: '{{name}} → {{entity.name_current}}' },
    fields: [
      pkVp,
      m2o('entity', 'Entité.', { requis: true }),
      champ('name', 'string', 'Graphie.', { requis: true }),
      champ('name_normalized', 'string', 'Forme normalisée.', { requis: true, schema: { is_indexed: true } }),
      champ('source', 'string', 'Provenance (jo, rgph5…).'),
    ],
    relations: [rel('miroir_noms', 'entity', 'miroir_entites', 'CASCADE')],
  },

  // --- circuit ---
  {
    collection: 'atelier_indicateurs', groupe: 'atelier',
    meta: { icon: 'query_stats', note: 'Catalogue des indicateurs, envoyé à obs_indicators.', display_template: '{{code}} · {{label}}' },
    fields: [
      pk,
      champ('code', 'string', 'Code stable (ex. IND-01).', { requis: true, schema: { is_unique: true } }),
      champ('label', 'string', 'Libellé.', { requis: true, largeur: 'full' }),
      liste('theme', 'Thème.', [['finances', 'Finances locales'], ['gouvernance', 'Gouvernance'], ['demographie', 'Démographie'], ['services', 'Services sociaux de base'], ['competences', 'Compétences transférées']]),
      champ('unit', 'string', 'Unité.'),
      champ('definition', 'text', 'Définition et mode de calcul.', { interface: 'input-multiline', largeur: 'full' }),
      champ('periodicity', 'string', 'Périodicité.'),
      liste('aggregation', 'Agrégation au département, à la région, au pays.', [['sum', 'Somme'], ['weighted_mean', 'Moyenne pondérée par la population'], ['ratio', 'Ratio recalculé'], ['none', 'Non agrégeable']], { requis: true, schema: { default_value: 'none' } }),
      liste('etat', 'Publication.', [['brouillon', 'Brouillon'], ['valide', 'Validé']], { requis: true, schema: { default_value: 'brouillon' } }),
      liste('mode', 'Production des valeurs.', [['calcule', 'Calculé à partir des données validées'], ['saisi', 'Saisi ou importé (gabarit indicateurs)'], ['reference', 'Lu dans vie-publique (pas de valeur ici)']],
        { requis: true, schema: { default_value: 'saisi' } }),
      liste('value_type', 'Nature de la valeur.', [['number', 'Nombre'], ['category', 'Modalité (liste fermée)']], { requis: true, schema: { default_value: 'number' } }),
      json('categories', 'Modalités si « Modalité » : [{ "value": "oui", "label": "Accessible" }, …].'),
      champ('formule', 'text', 'Formule ou règle de calcul / de publication.', { interface: 'input-multiline', largeur: 'full' }),
      champ('limites', 'text', 'Limites d’interprétation.', { interface: 'input-multiline', largeur: 'full' }),
      champ('source_visee', 'string', 'Source visée (ANSD, comptes locaux…).'),
      // Fiche descriptive publique (étude de faisabilité ONDDL 2014, ch. II § 2) : lue par le site
      liste('axe', 'Axe d’observation.', [['decentralisation', 'Décentralisation'], ['developpement_local', 'Développement local']]),
      liste('type_indicateur', 'Type d’indicateur.', [['contexte', 'Contexte (diagnostic du territoire)'], ['suivi', 'Suivi (réalisation des actions)'], ['impact', 'Impact (effets des politiques)']]),
      champ('question', 'text', 'Question à laquelle l’indicateur répond, en une phrase.', { interface: 'input-multiline', largeur: 'full' }),
      champ('enjeux', 'text', 'Objectifs et enjeux : pourquoi l’Observatoire le suit.', { interface: 'input-multiline', largeur: 'full' }),
      champ('facteurs_influence', 'text', 'Facteurs qui font évoluer la valeur dans un sens ou dans l’autre.', { interface: 'input-multiline', largeur: 'full' }),
      champ('grille_lecture', 'text', 'Grille de lecture des plages de valeurs (sans jugement de classement).', { interface: 'input-multiline', largeur: 'full' }),
      champ('borne_min', 'float', 'Contrôle : valeur minimale admise (bloquante en dessous).'),
      champ('seuil_alerte', 'float', 'Contrôle : au-delà, la valeur est signalée (alerte).'),
      m2o('envoi', 'Dernier envoi.', { lectureSeule: true }),
      champ('envoye_le', 'timestamp', 'Date du dernier envoi du catalogue.', { lectureSeule: true }),
    ],
    relations: [rel('atelier_indicateurs', 'envoi', 'atelier_envois')],
  },
  {
    collection: 'atelier_imports', groupe: 'atelier',
    meta: { icon: 'upload_file', note: 'Un fichier déposé = un import. Son traitement est lancé à la création.', display_template: '{{theme}} · {{region.name_current}} · {{date_created}}', sort_field: null },
    fields: [
      pk,
      fichier('fichier', 'Fichier Excel au gabarit du thème.', { requis: true }),
      liste('theme', 'Thème du fichier.', [['finances', 'Finances'], ['gouvernance', 'Gouvernance'], ['indicateurs', 'Indicateurs (gabarit de valeurs)']], { requis: true }),
      m2o('region', 'Région couverte par le fichier.'),
      m2o('document', 'Document source, choisi dans le catalogue de l’Observatoire (Contenus › Documents).'),
      champ('source_document', 'integer', 'Copie du document dans vie-publique (documents.id), renseignée à l’envoi. Imports antérieurs : saisie directe.', { lectureSeule: true }),
      champ('source_edition', 'string', 'Libellé de la source (ex. « Comptes administratifs 2023 – ARD Kolda »).', { requis: true, largeur: 'full' }),
      liste('statut', 'Avancement du traitement.', [['depose', 'Déposé'], ['en_traitement', 'En traitement'], ['controle', 'Contrôlé'], ['erreur', 'Erreur de lecture'], ['envoye', 'Envoyé à vie-publique']], { lectureSeule: true, schema: { default_value: 'depose' } }),
      champ('lignes_lues', 'integer', null, { lectureSeule: true }),
      champ('lignes_ecrites', 'integer', null, { lectureSeule: true }),
      champ('lignes_rejetees', 'integer', null, { lectureSeule: true }),
      champ('motif_retour', 'text', 'Dernier renvoi « À compléter » du circuit de validation : motif saisi par le validateur.', { interface: 'input-multiline', largeur: 'full' }),
      champ('anomalies_bloquantes', 'integer', null, { lectureSeule: true }),
      json('rapport', 'Rapport détaillé du traitement.', { lectureSeule: true }),
      date_creation, auteur,
    ],
    relations: [rel('atelier_imports', 'region', 'miroir_entites'), rel('atelier_imports', 'fichier', 'directus_files'), rel('atelier_imports', 'document', 'contenus_documents')],
  },
  {
    collection: 'atelier_lignes_finances', groupe: 'atelier',
    meta: { icon: 'account_balance', note: 'Lignes budgétaires importées, avant envoi à obs_finances.', display_template: '{{entity.name_current}} · {{year}} · {{section}} {{flow}} {{nature_code}}' },
    fields: [
      pk,
      m2o('entity', 'Collectivité.', { requis: true }),
      champ('year', 'integer', 'Exercice.', { requis: true, schema: { is_indexed: true } }),
      liste('section', 'Section.', [['fonctionnement', 'Fonctionnement'], ['investissement', 'Investissement']], { requis: true }),
      liste('flow', 'Sens.', [['recettes', 'Recettes'], ['depenses', 'Dépenses']], { requis: true }),
      champ('nature_code', 'string', 'Code de nature.', { requis: true }),
      champ('nature_label', 'string', 'Libellé de nature.', { largeur: 'full' }),
      montant('amount_planned', 'Prévu, FCFA.'),
      montant('amount_executed', 'Réalisé, FCFA.'),
      ...circuit('<entity>|<year>|<section>|<flow>|<nature_code>'),
    ],
    relations: [rel('atelier_lignes_finances', 'entity', 'miroir_entites'), rel('atelier_lignes_finances', 'import', 'atelier_imports', 'CASCADE'), rel('atelier_lignes_finances', 'document', 'contenus_documents'), rel('atelier_lignes_finances', 'envoi', 'atelier_envois')],
  },
  {
    collection: 'atelier_lignes_gouvernance', groupe: 'atelier',
    meta: { icon: 'gavel', note: 'Fonctionnement des organes, avant envoi à obs_governance.', display_template: '{{entity.name_current}} · {{year}}' },
    fields: [
      pk,
      m2o('entity', 'Collectivité.', { requis: true }),
      champ('year', 'integer', 'Année.', { requis: true, schema: { is_indexed: true } }),
      champ('council_sessions_held', 'integer', 'Sessions tenues.'),
      champ('council_sessions_required', 'integer', 'Sessions requises.'),
      champ('budget_vote_date', 'date', 'Date du vote du budget.'),
      champ('administrative_account_adopted', 'boolean', 'Compte administratif adopté.', { interface: 'boolean' }),
      json('extra_indicators', 'Indicateurs complémentaires.'),
      ...circuit('<entity>|<year>|<source_edition sluggifiée>'),
    ],
    relations: [rel('atelier_lignes_gouvernance', 'entity', 'miroir_entites'), rel('atelier_lignes_gouvernance', 'import', 'atelier_imports', 'CASCADE'), rel('atelier_lignes_gouvernance', 'document', 'contenus_documents'), rel('atelier_lignes_gouvernance', 'envoi', 'atelier_envois')],
  },
  {
    collection: 'atelier_lignes_valeurs', groupe: 'atelier',
    meta: { icon: 'insights', note: 'Valeurs d’indicateurs, avant envoi à obs_indicator_values.', display_template: '{{indicator.code}} · {{entity.name_current}} · {{year}}' },
    fields: [
      pk,
      m2o('entity', 'Collectivité.', { requis: true }),
      m2o('indicator', 'Indicateur.', { requis: true }),
      champ('year', 'integer', 'Année.', { requis: true, schema: { is_indexed: true } }),
      champ('value', 'decimal', 'Valeur numérique.', { schema: { numeric_precision: 20, numeric_scale: 4 } }),
      champ('value_code', 'string', 'Modalité, pour un indicateur de type « Modalité ».'),
      champ('evidence_url', 'string', 'Preuve publique (lien).', { largeur: 'full' }),
      champ('evidence_date', 'date', 'Date de la preuve ou de la vérification.'),
      champ('note', 'text', 'Précision (détail du calcul, réserve…).', { interface: 'input-multiline', largeur: 'full' }),
      ...circuit('<entity>|<code de l’indicateur>|<year>|<source_edition sluggifiée>'),
    ],
    relations: [rel('atelier_lignes_valeurs', 'entity', 'miroir_entites'), rel('atelier_lignes_valeurs', 'indicator', 'atelier_indicateurs'), rel('atelier_lignes_valeurs', 'import', 'atelier_imports', 'CASCADE'), rel('atelier_lignes_valeurs', 'document', 'contenus_documents'), rel('atelier_lignes_valeurs', 'envoi', 'atelier_envois')],
  },
  {
    collection: 'atelier_anomalies', groupe: 'atelier',
    meta: { icon: 'report', note: 'Écarts relevés par les contrôles automatiques.', display_template: '{{gravite}} · {{code}} · ligne {{ligne_source}}' },
    fields: [
      pk,
      m2o('import', 'Import concerné.', { requis: true }),
      champ('ligne_source', 'integer', 'Ligne du fichier.'),
      champ('collection_cible', 'string', 'Collection de la ligne concernée.', { lectureSeule: true }),
      champ('ligne_id', 'integer', 'Ligne concernée dans l’atelier, si elle a été écrite.', { lectureSeule: true }),
      liste('gravite', 'Une anomalie bloquante empêche la validation de la ligne.', [['bloquante', 'Bloquante'], ['alerte', 'Alerte']], { requis: true }),
      champ('code', 'string', 'Code du contrôle (CT_INCONNUE, REALISE_SUP_PREVU…).', { requis: true }),
      champ('message', 'text', 'Description.', { requis: true, largeur: 'full' }),
      liste('statut', 'Traitement.', [['ouverte', 'Ouverte'], ['corrigee', 'Corrigée'], ['ignoree', 'Ignorée (justifiée)']], { requis: true, schema: { default_value: 'ouverte' } }),
      champ('note', 'text', 'Justification ou correction apportée.', { interface: 'input-multiline', largeur: 'full' }),
      date_creation,
    ],
    relations: [rel('atelier_anomalies', 'import', 'atelier_imports', 'CASCADE')],
  },
  {
    collection: 'atelier_correspondances', groupe: 'atelier',
    meta: { icon: 'compare_arrows', note: 'Libellés des fichiers que les graphies vie-publique ne suffisent pas à rapprocher.', display_template: '{{libelle_source}} → {{entity.name_current}}' },
    fields: [
      pk,
      champ('libelle_source', 'string', 'Libellé tel qu’il figure dans le fichier.', { requis: true }),
      champ('libelle_normalise', 'string', 'Forme normalisée.', { requis: true, lectureSeule: true }),
      champ('perimetre', 'string', 'Département (normalisé) dans lequel le libellé est lu.', { requis: true }),
      liste('niveau', 'Niveau.', [['commune', 'Commune'], ['ville', 'Ville'], ['departement', 'Département']], { requis: true }),
      m2o('entity', 'Collectivité retenue.', { requis: true }),
      champ('note', 'text', 'Justification.', { interface: 'input-multiline', largeur: 'full' }),
      champ('uk', 'string', '<perimetre>|<libelle_source>', { requis: true, lectureSeule: true, schema: { is_unique: true } }),
      date_creation, auteur,
    ],
    relations: [rel('atelier_correspondances', 'entity', 'miroir_entites')],
  },
  {
    collection: 'atelier_envois', groupe: 'atelier',
    meta: { icon: 'send', note: 'Journal des envois vers vie-publique (un envoi = un clic sur « Envoyer à vie-publique »).', display_template: '{{collection_cible}} · {{statut}} · {{date_created}}', sort_field: null },
    fields: [
      pk,
      m2o('import', 'Import envoyé.', { lectureSeule: true }),
      champ('collection_cible', 'string', 'Collection obs_* visée.', { requis: true }),
      liste('statut', 'Résultat.', [['en_cours', 'En cours'], ['ok', 'Réussi'], ['partiel', 'Partiel'], ['echec', 'Échec']], { requis: true, schema: { default_value: 'en_cours' } }),
      champ('lignes', 'integer', 'Lignes validées prises en compte (hors lignes bloquées par une anomalie).'),
      champ('creees', 'integer', 'Créées dans vie-publique.'),
      champ('mises_a_jour', 'integer', 'Mises à jour dans vie-publique (version + 1).'),
      champ('inchangees', 'integer', 'Déjà identiques dans vie-publique : non réécrites.'),
      champ('archivees', 'integer', 'Lignes rejetées après un envoi : archivées dans vie-publique.'),
      champ('tentatives', 'integer', null, { schema: { default_value: 1 } }),
      champ('demande_par', 'uuid', 'Utilisateur qui a lancé l’envoi.', { lectureSeule: true, interface: 'select-dropdown-m2o', display: 'user', special: ['m2o'] }),
      json('erreurs', 'Erreurs renvoyées par vie-publique.'),
      json('rapport', 'Détail : lignes validées, bloquées, créées, mises à jour, collectivités, durée.'),
      date_creation, auteur,
    ],
    relations: [rel('atelier_envois', 'import', 'atelier_imports', 'SET NULL'), rel('atelier_envois', 'demande_par', 'directus_users', 'SET NULL')],
  },
  {
    collection: 'atelier_signalements', groupe: 'atelier',
    meta: { icon: 'flag', note: 'Signalements d’erreur et propositions de mise à jour (maires) déposés sur le site public.', display_template: '{{objet}} · {{statut}}', sort_field: null },
    fields: [
      pk,
      liste('type', 'Nature du signalement.', [['erreur', 'Erreur sur une donnée'], ['maire', 'Mise à jour de l’annuaire des maires']], { requis: true }),
      m2o('entity', 'Collectivité concernée.'),
      champ('objet', 'string', 'Donnée concernée (collectivité · indicateur).', { requis: true, largeur: 'full' }),
      champ('indicateur', 'string', 'Code de l’indicateur concerné (IND-02…).'),
      champ('message', 'text', 'Message du signalant.', { requis: true, interface: 'input-multiline', largeur: 'full' }),
      json('proposition', 'Proposition structurée (annuaire : nom, situation, pièce).'),
      champ('courriel', 'string', 'Courriel du signalant (facultatif). Visible des seuls validateurs et administrateurs.'),
      liste('statut', 'Reçu → Pris en charge (≤ 5 jours ouvrés) → En vérification producteur → Corrigé ou Non retenu (réponse motivée ≤ 15 jours ouvrés).',
        [['recu', 'Reçu'], ['pris_en_charge', 'Pris en charge'], ['verification', 'En vérification producteur'], ['corrige', 'Corrigé'], ['non_retenu', 'Non retenu']],
        { requis: true, schema: { default_value: 'recu', is_indexed: true } }),
      champ('reponse', 'text', 'Réponse motivée (obligatoire pour « Non retenu »).', { interface: 'input-multiline', largeur: 'full' }),
      date_creation,
      { field: 'date_updated', type: 'timestamp', meta: { special: ['date-updated'], readonly: true, width: 'half', interface: 'datetime' }, schema: {} },
      { field: 'user_updated', type: 'uuid', meta: { special: ['user-updated'], readonly: true, width: 'half', interface: 'select-dropdown-m2o', display: 'user' }, schema: {} },
    ],
    relations: [rel('atelier_signalements', 'entity', 'miroir_entites', 'SET NULL')],
  },

  // --- contenus ---
  {
    collection: 'contenus_documents', groupe: 'contenus',
    meta: { icon: 'folder_open', note: 'Catalogue des documents et jeux de données de l’Observatoire : sources des imports, rapports, études. Géré ici ; dès sa publication, une copie (fiche et fichier) est créée dans vie-publique, dont le lien est celui affiché sur le site.',
            display_template: '{{titre}} ({{annee}})', archive_field: 'etat', archive_value: 'archive', unarchive_value: 'brouillon', sort_field: null },
    fields: [
      pk,
      champ('titre', 'string', null, { requis: true, largeur: 'full' }),
      champ('slug', 'string', 'Identifiant stable (adresse), sans accent ni espace.', { requis: true, schema: { is_unique: true } }),
      champ('type', 'string', 'Nature du document.', { requis: true, interface: 'select-dropdown', display: 'labels', options: { allowOther: true, ...choix(
        ['Synthèse régionale', 'Synthèse régionale'], ['Jeu de données', 'Jeu de données'], ['Compte administratif', 'Compte administratif'], ['Budget', 'Budget'],
        ['Rapport', 'Rapport'], ['Étude', 'Étude'], ['Enquête', 'Enquête'], ['Présentation', 'Présentation'], ['Texte officiel', 'Texte officiel'],
        ['Contribution', 'Contribution'], ['Article', 'Article'], ['Répertoire', 'Répertoire'], ['Analyse', 'Analyse'], ['Méthode', 'Méthode']) } }),
      champ('theme', 'string', 'Thème principal.', { interface: 'select-dropdown', display: 'labels', options: { allowOther: true, ...choix(
        ['Finances locales', 'Finances locales'], ['Gouvernance', 'Gouvernance'], ['Référentiel', 'Référentiel'], ['Démographie', 'Démographie'],
        ['Compétences transférées', 'Compétences transférées'], ['Services sociaux de base', 'Services sociaux de base'], ['Décentralisation', 'Décentralisation'],
        ['Économie', 'Économie'], ['Transparence', 'Transparence'], ['Développement local', 'Développement local']) } }),
      champ('producteur', 'string', 'Organisme producteur (ARD de Kolda, ANSD, ONDDL / ADL…).', { largeur: 'full' }),
      champ('annee', 'integer', 'Année de publication ou de référence.'),
      champ('zone', 'string', 'Territoire couvert : « National », une région, ou plusieurs (« Kolda, Matam »).', { schema: { default_value: 'National' } }),
      m2o('region', 'Région principale, si le document est régional (sert au rattachement des fiches).'),
      champ('description', 'text', null, { interface: 'input-multiline', largeur: 'full' }),
      fichier('fichier', 'Fichier (PDF, Excel…). Téléchargeable sur le site une fois le document publié.'),
      champ('pages', 'integer', 'Nombre de pages.'),
      champ('url_externe', 'string', 'Adresse d’origine sur le web, le cas échéant.', { largeur: 'full' }),
      champ('conditions', 'string', 'Conditions de réutilisation (licence).', { largeur: 'full' }),
      liste('etat', 'Publication : seul un document publié peut être cité par une donnée envoyée à vie-publique et apparaît sur le site.',
        [['brouillon', 'Brouillon'], ['publie', 'Publié'], ['archive', 'Archivé']], { requis: true, schema: { default_value: 'brouillon', is_indexed: true } }),
      champ('vp_document', 'integer', 'Copie dans vie-publique (documents.id).', { lectureSeule: true }),
      champ('vp_publie_le', 'timestamp', 'Dernière mise à jour de la copie dans vie-publique.', { lectureSeule: true }),
      champ('vp_lien', 'string', 'Lien public du document dans vie-publique (utilisé par le site).', { lectureSeule: true, largeur: 'full' }),
      champ('vp_fichier', 'string', 'Fichier de la copie dans vie-publique (directus_files.id).', { lectureSeule: true }),
      champ('vp_fichier_source', 'string', 'Fichier de l’atelier recopié dans vie-publique (pour ne le renvoyer qu’en cas de changement).', { lectureSeule: true, cache: true }),
      date_creation, auteur,
    ],
    relations: [rel('contenus_documents', 'fichier', 'directus_files'), rel('contenus_documents', 'region', 'miroir_entites')],
  },
  {
    collection: 'contenus_pages', groupe: 'contenus',
    meta: { icon: 'description', note: 'Pages fixes du site (à propos, méthodologie…).', display_template: '{{titre}}', archive_field: 'etat', archive_value: 'archive', unarchive_value: 'brouillon' },
    fields: [
      pk,
      champ('titre', 'string', null, { requis: true, largeur: 'full' }),
      champ('slug', 'string', 'Adresse de la page.', { requis: true, schema: { is_unique: true } }),
      champ('contenu', 'text', null, { interface: 'input-rich-text-md', largeur: 'full' }),
      liste('etat', 'Publication.', [['brouillon', 'Brouillon'], ['publie', 'Publié'], ['archive', 'Archivé']], { requis: true, schema: { default_value: 'brouillon' } }),
      date_creation, auteur,
    ],
    relations: [],
  },
  {
    collection: 'contenus_publications', groupe: 'contenus',
    meta: { icon: 'menu_book', note: 'Rapports thématiques, notes d’analyse, fiches.', display_template: '{{titre}}', archive_field: 'etat', archive_value: 'archive', unarchive_value: 'brouillon' },
    fields: [
      pk,
      champ('titre', 'string', null, { requis: true, largeur: 'full' }),
      champ('slug', 'string', null, { requis: true, schema: { is_unique: true } }),
      liste('type', 'Type.', [['rapport', 'Rapport thématique'], ['note', 'Note d’analyse'], ['fiche', 'Fiche']], { requis: true }),
      liste('theme', 'Thème.', [['finances', 'Finances locales'], ['gouvernance', 'Gouvernance'], ['demographie', 'Démographie'], ['services', 'Services sociaux de base'], ['competences', 'Compétences transférées']]),
      m2o('region', 'Région concernée, le cas échéant.'),
      champ('resume', 'text', 'Résumé.', { interface: 'input-multiline', largeur: 'full' }),
      champ('contenu', 'text', null, { interface: 'input-rich-text-md', largeur: 'full' }),
      fichier('fichier', 'Version PDF.'),
      champ('date_publication', 'date', null),
      liste('etat', 'Publication.', [['brouillon', 'Brouillon'], ['publie', 'Publié'], ['archive', 'Archivé']], { requis: true, schema: { default_value: 'brouillon' } }),
      date_creation, auteur,
    ],
    relations: [rel('contenus_publications', 'region', 'miroir_entites'), rel('contenus_publications', 'fichier', 'directus_files')],
  },
]
