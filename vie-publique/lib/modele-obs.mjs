/**
 * Modèle des collections obs_* déposées par l'Observatoire dans vie-publique.
 *
 * Conventions reprises de ref-geo :
 *   - noms de champs en anglais, notes en français ;
 *   - rattachement à l'entité géographique elle-même (geo_entities), jamais à un nom ;
 *   - `status` (draft / published / archived), les données validées arrivent en `published` ;
 *   - `source_document` -> documents : aucune donnée sans source ;
 *   - clé technique `uk` unique, qui porte l'idempotence des envois ;
 *   - aucun agrégat stocké : un total se calcule à la lecture, selon la hiérarchie
 *     (geo_entity_versions) en vigueur à l'année de la donnée.
 *
 * La population n'a pas de collection obs_* : elle vit dans geo_demographic_observations.
 */

export const DOSSIER = 'observatoire'

const statut = {
  field: 'status', type: 'string',
  meta: {
    width: 'half', interface: 'select-dropdown', display: 'labels', required: true,
    options: { choices: [
      { text: 'Publié', value: 'published' },
      { text: 'Brouillon', value: 'draft' },
      { text: 'Archivé', value: 'archived' },
    ] },
    note: "Les données validées dans l'atelier de l'Observatoire arrivent en « published ».",
  },
  schema: { default_value: 'draft', is_nullable: false },
}

const pk = {
  field: 'id', type: 'integer',
  meta: { hidden: true, readonly: true, interface: 'input' },
  schema: { is_primary_key: true, has_auto_increment: true },
}

const m2o = (field, note, { requis = true } = {}) => ({
  field, type: 'integer',
  meta: { interface: 'select-dropdown-m2o', special: ['m2o'], required: requis, note, width: 'half' },
  schema: { is_nullable: !requis, is_indexed: true },
})

const champ = (field, type, note, extra = {}) => ({
  field, type,
  meta: { interface: extra.interface ?? null, note, required: !!extra.requis, width: extra.width ?? 'half',
          options: extra.options ?? null, special: extra.special ?? null },
  schema: { is_nullable: !extra.requis, ...(extra.schema ?? {}) },
})

/** Traçabilité commune à toutes les lignes envoyées par l'Observatoire. */
const tracabilite = (cleUk) => [
  m2o('source_document', 'Document source (compte administratif, rapport, fichier régional…). Requis : aucune donnée sans source.'),
  champ('source_edition', 'string', 'Libellé de la source tel qu’affiché (ex. « Comptes administratifs 2023 – ARD Kolda »).', { requis: true }),
  champ('observatory_ref', 'string', 'Identifiant de la ligne dans l’atelier de l’Observatoire : remonte jusqu’au fichier importé.', { schema: { is_indexed: true } }),
  champ('version', 'integer', 'Incrémenté à chaque renvoi corrigé ; vie-publique garde la dernière version.', { requis: true, schema: { default_value: 1 } }),
  champ('date_sent', 'timestamp', 'Date du dernier envoi par l’Observatoire.'),
  champ('uk', 'string', `Clé technique d'unicité : ${cleUk}. Porte l'idempotence des envois.`, { requis: true, schema: { is_unique: true } }),
]

const rel = (collection, field, related_collection) => ({
  collection, field, related_collection, schema: { on_delete: 'NO ACTION' },
})

export const COLLECTIONS = [
  {
    collection: 'obs_indicators',
    meta: { icon: 'query_stats', note: 'Catalogue des indicateurs de l’Observatoire.', display_template: '{{code}} · {{label}}', sort_field: 'sort' },
    fields: [
      pk, statut,
      champ('sort', 'integer', null, { schema: {} }),
      champ('code', 'string', 'Code stable (ex. IND-01).', { requis: true, schema: { is_unique: true } }),
      champ('label', 'string', 'Libellé affiché.', { requis: true, width: 'full' }),
      champ('theme', 'string', 'Thème.', { interface: 'select-dropdown', options: { choices: [
        { text: 'Finances locales', value: 'finances' }, { text: 'Gouvernance', value: 'gouvernance' },
        { text: 'Démographie', value: 'demographie' }, { text: 'Services sociaux de base', value: 'services' },
        { text: 'Compétences transférées', value: 'competences' } ] } }),
      champ('unit', 'string', 'Unité (FCFA, %, FCFA/hab, nombre…).'),
      champ('definition', 'text', 'Définition et mode de calcul.', { interface: 'input-multiline', width: 'full' }),
      champ('periodicity', 'string', 'Périodicité (annuelle…).'),
      champ('aggregation', 'string', "Comment l'agréger au département, à la région, au pays.", { requis: true, interface: 'select-dropdown',
        options: { choices: [ { text: 'Somme', value: 'sum' }, { text: 'Moyenne pondérée par la population', value: 'weighted_mean' },
          { text: 'Ratio recalculé (numérateur / dénominateur)', value: 'ratio' }, { text: 'Non agrégeable', value: 'none' } ] },
        schema: { default_value: 'none' } }),
      m2o('source_document', 'Document de référence de la méthode.', { requis: false }),
      champ('value_type', 'string', 'Nature de la valeur.', { interface: 'select-dropdown', options: { choices: [
        { text: 'Nombre', value: 'number' }, { text: 'Modalité (liste fermée)', value: 'category' } ] },
        schema: { default_value: 'number' } }),
      champ('categories', 'json', 'Modalités possibles quand value_type = category : [{ "value": "oui", "label": "Accessible" }, …].', { special: ['cast-json'], interface: 'input-code', width: 'full' }),
      champ('limits', 'text', 'Limites d’interprétation.', { interface: 'input-multiline', width: 'full' }),
      champ('data_source', 'string', 'Source visée (ANSD, comptes locaux…).'),
    ],
    relations: [rel('obs_indicators', 'source_document', 'documents')],
  },
  {
    collection: 'obs_indicator_values',
    meta: { icon: 'insights', note: "Valeur d'un indicateur pour une collectivité et une année.", display_template: '{{indicator.code}} · {{entity.name_current}} · {{year}}' },
    fields: [
      pk, statut,
      m2o('entity', 'Collectivité (commune, ville, département) – geo_entities.'),
      m2o('indicator', 'Indicateur – obs_indicators.'),
      champ('year', 'integer', 'Année de référence.', { requis: true, schema: { is_indexed: true } }),
      champ('value', 'decimal', 'Valeur numérique (indicateur de type « number »).', { schema: { numeric_precision: 20, numeric_scale: 4 } }),
      champ('value_code', 'string', 'Modalité (indicateur de type « category ») : une des valeurs de obs_indicators.categories.'),
      champ('evidence_url', 'string', 'Preuve publique (lien vers le budget publié, le compte rendu…).', { width: 'full' }),
      champ('evidence_date', 'date', 'Date de la preuve ou de la vérification.'),
      champ('note', 'text', 'Précision (détail du calcul, réserve…).', { interface: 'input-multiline', width: 'full' }),
      ...tracabilite('<entity>|<code de l’indicateur>|<year>|<source_edition sluggifiée>'),
    ],
    relations: [
      rel('obs_indicator_values', 'entity', 'geo_entities'),
      rel('obs_indicator_values', 'indicator', 'obs_indicators'),
      rel('obs_indicator_values', 'source_document', 'documents'),
    ],
  },
  {
    collection: 'obs_finances',
    meta: { icon: 'account_balance', note: 'Budget et exécution budgétaire des collectivités, par nature.', display_template: '{{entity.name_current}} · {{year}} · {{section}} {{flow}}' },
    fields: [
      pk, statut,
      m2o('entity', 'Collectivité (commune, ville, département) – geo_entities.'),
      champ('year', 'integer', 'Exercice budgétaire.', { requis: true, schema: { is_indexed: true } }),
      champ('section', 'string', 'Section.', { requis: true, interface: 'select-dropdown', options: { choices: [
        { text: 'Fonctionnement', value: 'fonctionnement' }, { text: 'Investissement', value: 'investissement' } ] } }),
      champ('flow', 'string', 'Sens.', { requis: true, interface: 'select-dropdown', options: { choices: [
        { text: 'Recettes', value: 'recettes' }, { text: 'Dépenses', value: 'depenses' } ] } }),
      champ('nature_code', 'string', 'Code de la nature budgétaire (nomenclature des collectivités locales).', { requis: true }),
      champ('nature_label', 'string', 'Libellé de la nature.', { width: 'full' }),
      champ('amount_planned', 'decimal', 'Montant prévu (budget voté), FCFA.', { schema: { numeric_precision: 20, numeric_scale: 2 } }),
      champ('amount_executed', 'decimal', 'Montant réalisé (compte administratif), FCFA.', { schema: { numeric_precision: 20, numeric_scale: 2 } }),
      ...tracabilite('<entity>|<year>|<section>|<flow>|<nature_code>'),
    ],
    relations: [
      rel('obs_finances', 'entity', 'geo_entities'),
      rel('obs_finances', 'source_document', 'documents'),
    ],
  },
  {
    collection: 'obs_governance',
    meta: { icon: 'gavel', note: 'Fonctionnement des organes des collectivités.', display_template: '{{entity.name_current}} · {{year}}' },
    fields: [
      pk, statut,
      m2o('entity', 'Collectivité (commune, ville, département) – geo_entities.'),
      champ('year', 'integer', 'Année.', { requis: true, schema: { is_indexed: true } }),
      champ('council_sessions_held', 'integer', 'Sessions ordinaires du conseil tenues.'),
      champ('council_sessions_required', 'integer', 'Sessions ordinaires requises.'),
      champ('budget_vote_date', 'date', 'Date du vote du budget.'),
      champ('administrative_account_adopted', 'boolean', 'Compte administratif adopté.', { interface: 'boolean' }),
      champ('extra_indicators', 'json', 'Extensibilité : futurs indicateurs de gouvernance sans migration de schéma.', { special: ['cast-json'], interface: 'input-code', width: 'full' }),
      ...tracabilite('<entity>|<year>|<source_edition sluggifiée>'),
    ],
    relations: [
      rel('obs_governance', 'entity', 'geo_entities'),
      rel('obs_governance', 'source_document', 'documents'),
    ],
  },
]
