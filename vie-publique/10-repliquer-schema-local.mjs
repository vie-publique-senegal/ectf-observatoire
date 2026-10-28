#!/usr/bin/env node
/**
 * Réplique dans le faux vie-publique LOCAL la structure des collections de vie-publique
 * dont l'Observatoire dépend, à partir de la spécification OpenAPI de l'instance
 * (GET /server/specs/oas, enregistrée dans example-vp-script/schema-api.json).
 *
 * Collections répliquées : référentiel géographique (geo_*), documents, et maires
 * (public_persons, public_position_categories, public_person_appointments).
 *
 * Ce que la réplique conserve : noms de collections et de champs, types, champs
 * obligatoires, clés `uk` et `slug` uniques, relations M2O entre collections répliquées.
 * Ce qu'elle laisse de côté : interfaces d'édition, relations vers directus_users /
 * directus_files (champs omis), collections hors périmètre (les M2O vers elles deviennent
 * de simples entiers). Suffisant pour tester les scripts, pas pour remplacer vie-publique.
 *
 * Usage (cible : toujours l'instance LOCALE, jamais l'instance de test) :
 *   node --env-file=.env.local vie-publique/10-repliquer-schema-local.mjs
 *   node --env-file=.env.local vie-publique/10-repliquer-schema-local.mjs --update
 *   ... --oas=chemin/vers/schema-api.json
 */
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { Directus, options, pluriel } from './lib/directus.mjs'
import { configDirectus } from './lib/env.mjs'

const ICI = path.dirname(fileURLToPath(import.meta.url))
const OAS_DEFAUT = path.join(ICI, '..', 'example-vp-script', 'schema-api.json')

/** Ordre = ordre de création (une relation exige que sa cible existe). */
const PERIMETRE = [
  'documents',
  'geo_events',
  'geo_entities',
  'geo_entity_versions',
  'geo_event_entities',
  'geo_entity_names',
  'geo_demographic_observations',
  'public_position_categories',
  'public_persons',
  'public_person_appointments',
]

const GROUPE = 'vie_publique_replique'
const CHAMPS_SYSTEME = new Set(['user_created', 'user_updated'])
// Unicité garantie par vie-publique : les clés `uk`, et le `slug` des collections que les
// scripts ref-geo upsertent sur ce champ. Ailleurs (public_persons, documents…) un slug
// peut être répété : l'imposer unique ferait échouer la copie.
const estUnique = (collection, nom) =>
  nom === 'uk' || (nom === 'slug' && ['geo_entities', 'geo_events'].includes(collection))

const nomSchema = (collection) =>
  'Items' + collection.split('_').map((s) => s[0].toUpperCase() + s.slice(1)).join('')

/** Traduit une propriété OpenAPI en champ Directus ; null = champ ignoré. */
function traduire(collection, nom, p, requis) {
  if (CHAMPS_SYSTEME.has(nom)) return null
  const refs = (p.oneOf ?? []).map((x) => x.$ref).filter(Boolean)
  const base = p.oneOf ? p.oneOf.find((x) => x.type) ?? {} : p
  let relation = null
  if (refs.length) {
    const cible = refs[0].split('/').pop()
    if (cible === 'Files' || cible === 'Users') return null
    const collectionCible = PERIMETRE.find((c) => nomSchema(c) === cible)
    if (collectionCible) relation = collectionCible
  }
  if (p.type === 'array') return null // alias O2M / M2M : sans colonne en base

  let type
  if (nom === 'id') type = 'integer'
  else if (base.type === 'integer') type = 'integer'
  else if (base.type === 'number') type = 'float'
  else if (base.type === 'boolean') type = 'boolean'
  else if (base.type === 'object' || !base.type) type = 'json'
  else if (base.format === 'date') type = 'date'
  else if (base.format === 'timestamp') type = 'timestamp'
  else if (base.format === 'date-time') type = 'dateTime'
  else if (base.format === 'uuid') type = 'uuid'
  else type = estUnique(collection, nom) || nom === 'status' ? 'string' : 'text'

  if (nom === 'id') {
    return {
      champ: { field: 'id', type: 'integer', meta: { hidden: true, readonly: true },
               schema: { is_primary_key: true, has_auto_increment: true } },
      relation: null,
    }
  }
  const obligatoire = requis.includes(nom) || p.nullable === false
  return {
    champ: {
      field: nom,
      type,
      meta: {
        note: p.description ?? null,
        required: obligatoire,
        special: relation ? ['m2o'] : type === 'json' ? ['cast-json'] : null,
        interface: relation ? 'select-dropdown-m2o' : null,
      },
      schema: {
        is_nullable: !obligatoire || nom === 'status',
        is_unique: estUnique(collection, nom),
        ...(nom === 'status' ? { default_value: 'draft' } : {}),
      },
    },
    relation: relation ? { collection, field: nom, related_collection: relation } : null,
  }
}

function modeleDepuisOas(oas) {
  const schemas = oas.components.schemas
  return PERIMETRE.map((collection) => {
    const s = schemas[nomSchema(collection)]
    if (!s) throw new Error(`Collection « ${collection} » absente de la spécification OpenAPI.`)
    const requis = s.required ?? []
    const traduits = Object.entries(s.properties)
      .map(([nom, p]) => traduire(collection, nom, p, requis))
      .filter(Boolean)
    return {
      collection,
      champs: traduits.map((t) => t.champ),
      relations: traduits.map((t) => t.relation).filter(Boolean),
    }
  })
}

async function main() {
  const o = options()
  const config = configDirectus({ cible: 'LOCAL' })
  if (!/localhost|127\.0\.0\.1|\.orb\.local|:\/\/vp[:/]/.test(config.url) && !o.force) {
    throw new Error(`LOCAL_API_URL (${config.url}) ne ressemble pas à une instance locale. Ajouter --force si c'est voulu.`)
  }
  const oas = JSON.parse(await readFile(o.oas ?? OAS_DEFAUT, 'utf8'))
  const modele = modeleDepuisOas(oas)
  const local = new Directus(config, 'local')

  const existantes = new Set((await local.collections()).map((c) => c.collection))
  const relationsExistantes = new Set(
    (await local.relations()).map((r) => `${r.collection}.${r.field}`),
  )

  const plan = { dossier: !existantes.has(GROUPE), collections: [], champs: [], relations: [], unicites: [] }
  for (const m of modele) {
    if (!existantes.has(m.collection)) {
      plan.collections.push(m)
    } else {
      const presents = new Map((await local.champs(m.collection)).map((f) => [f.field, f]))
      for (const c of m.champs) {
        const p = presents.get(c.field)
        if (!p) plan.champs.push({ collection: m.collection, champ: c })
        // Clé primaire exclue : PostgreSQL la déclare unique, on n'y touche jamais.
        else if (p.schema && !p.schema.is_primary_key && !!p.schema.is_unique !== !!c.schema.is_unique) {
          plan.unicites.push({ collection: m.collection, champ: c.field, unique: !!c.schema.is_unique })
        }
      }
    }
    for (const r of m.relations) {
      if (!relationsExistantes.has(`${r.collection}.${r.field}`)) plan.relations.push(r)
    }
  }

  console.log(`Cible : ${config.url} (${o.update ? 'ÉCRITURE' : 'simulation'})`)
  console.log(`  dossier « ${GROUPE} » : ${plan.dossier ? 'à créer' : 'présent'}`)
  for (const m of modele) {
    const nouvelle = plan.collections.includes(m)
    const ajouts = plan.champs.filter((c) => c.collection === m.collection).length
    console.log(
      `  ${m.collection.padEnd(30)} ${nouvelle ? `à créer (${pluriel(m.champs.length, 'champ')})` : ajouts ? `${pluriel(ajouts, 'champ')} à ajouter` : 'à jour'}`,
    )
  }
  console.log(`  relations M2O à créer : ${plan.relations.length}`)
  for (const u of plan.unicites) console.log(`  unicité à corriger : ${u.collection}.${u.champ} → ${u.unique ? 'unique' : 'non unique'}`)

  if (!o.update) {
    console.log('\nSimulation : rien n\'a été écrit. Relancer avec --update.')
    return
  }

  if (plan.dossier) {
    await local.creerCollection({ collection: GROUPE, meta: { icon: 'folder', note: 'Réplique locale de vie-publique' }, schema: null })
  }
  for (const m of plan.collections) {
    await local.creerCollection({
      collection: m.collection,
      meta: { group: GROUPE, note: 'Répliqué depuis la spécification OpenAPI de vie-publique' },
      schema: {},
      fields: m.champs,
    })
  }
  for (const { collection, champ } of plan.champs) await local.creerChamp(collection, champ)
  for (const r of plan.relations) await local.creerRelation(r)
  for (const u of plan.unicites) {
    await local.requete(`/fields/${u.collection}/${u.champ}`, { method: 'PATCH', body: JSON.stringify({ schema: { is_unique: u.unique } }) })
  }
  console.log('\nRéplique à jour.')
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
