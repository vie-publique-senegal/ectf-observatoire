#!/usr/bin/env node
/**
 * Copie le référentiel de l'instance de TEST vie-publique vers le faux vie-publique LOCAL,
 * en conservant les identifiants (les relations restent exactes).
 *
 * Lecture seule sur l'instance de test. Écriture uniquement en local, et seulement avec --update.
 *
 * Copié :
 *   - geo_events, geo_entities, geo_entity_versions, geo_event_entities, geo_entity_names,
 *     geo_demographic_observations : en entier ;
 *   - public_position_categories : en entier ;
 *   - public_person_appointments : les nominations rattachées à une commune (municipality
 *     renseigné), c'est-à-dire les maires ;
 *   - public_persons : les personnes citées par ces nominations ;
 *   - documents : uniquement ceux référencés par les lignes copiées.
 *
 * Idempotent : une ligne dont l'id existe déjà en local n'est pas recopiée.
 * Prérequis : 10-repliquer-schema-local.mjs --update.
 *
 * Usage :
 *   node --env-file=.env.local vie-publique/11-copier-referentiel-local.mjs
 *   node --env-file=.env.local vie-publique/11-copier-referentiel-local.mjs --update
 * Puis, une fois en local : make vp-sequences (recale les compteurs d'id PostgreSQL).
 */
import { Directus, duree, options, pluriel } from './lib/directus.mjs'
import { configDirectus } from './lib/env.mjs'

const ENTIERES = [
  'geo_events',
  'geo_entities',
  'geo_entity_versions',
  'geo_event_entities',
  'geo_entity_names',
  'geo_demographic_observations',
  'public_position_categories',
]

const lot = (ids, n = 100) => {
  const r = []
  for (let i = 0; i < ids.length; i += n) r.push(ids.slice(i, i + n))
  return r
}
const idDe = (v) => (v && typeof v === 'object' ? v.id : v)

async function lireParIds(client, collection, ids) {
  const lignes = []
  for (const l of lot([...ids])) {
    lignes.push(...(await client.lireTout(collection, ['*'], `&filter[id][_in]=${l.join(',')}`)))
  }
  return lignes
}

async function main() {
  const o = options()
  const debut = Date.now()
  const source = new Directus(configDirectus({ cible: 'CMS' }), 'test')
  const local = new Directus(configDirectus({ cible: 'LOCAL' }), 'local')
  if (source.url === local.url) throw new Error('CMS_API_URL et LOCAL_API_URL désignent la même instance.')

  // --- lecture de l'instance de test ---
  console.log(`Source : ${source.url}\nCible  : ${local.url} (${o.update ? 'ÉCRITURE' : 'simulation'})\n`)
  const donnees = {}
  for (const c of ENTIERES) donnees[c] = await source.lireTout(c)

  donnees.public_person_appointments = await source.lireTout(
    'public_person_appointments', ['*'], '&filter[municipality][_nnull]=true',
  )
  const idsPersonnes = new Set()
  for (const a of donnees.public_person_appointments) {
    for (const k of ['person', 'predecessor', 'successor']) if (a[k]) idsPersonnes.add(idDe(a[k]))
  }
  donnees.public_persons = await lireParIds(source, 'public_persons', idsPersonnes)

  const idsDocuments = new Set()
  const refsDocuments = [
    ['geo_events', 'source_document'],
    ['geo_demographic_observations', 'source_document'],
    ['public_person_appointments', 'source_document'],
    ['public_person_appointments', 'end_source_document'],
  ]
  for (const [c, champ] of refsDocuments) for (const l of donnees[c]) if (l[champ]) idsDocuments.add(idDe(l[champ]))
  donnees.documents = await lireParIds(source, 'documents', idsDocuments)

  // --- plan : uniquement les champs connus en local, uniquement les ids absents ---
  const ordre = ['documents', ...ENTIERES.slice(0, 6), 'public_position_categories', 'public_persons', 'public_person_appointments']
  const plan = {}
  for (const c of ordre) {
    const champsLocaux = new Set(
      (await local.champs(c)).filter((f) => f.schema).map((f) => f.field),
    )
    if (!champsLocaux.size) throw new Error(`Collection « ${c} » absente en local : lancer 10-repliquer-schema-local.mjs --update.`)
    const presents = new Set((await local.lireTout(c, ['id'])).map((l) => l.id))
    const aCreer = donnees[c]
      .filter((l) => !presents.has(l.id))
      .map((l) => Object.fromEntries(Object.entries(l).filter(([k]) => champsLocaux.has(k)).map(([k, v]) => [k, idDe(v)])))
    plan[c] = { source: donnees[c].length, presents: donnees[c].length - aCreer.length, aCreer }
  }

  console.log('collection                      source   déjà en local   à copier')
  for (const c of ordre) {
    const p = plan[c]
    console.log(`  ${c.padEnd(30)}${String(p.source).padStart(6)}${String(p.presents).padStart(16)}${String(p.aCreer.length).padStart(11)}`)
  }

  if (!o.update) {
    console.log(`\nSimulation (${duree(debut)}) : rien n'a été écrit. Relancer avec --update.`)
    return
  }

  // public_persons.current_appointment pointe vers une nomination pas encore copiée :
  // la personne est créée sans, puis complétée une fois les nominations en place.
  const differes = []
  for (const p of plan.public_persons.aCreer) {
    if (p.current_appointment) differes.push([p.id, p.current_appointment])
    p.current_appointment = null
  }
  for (const c of ordre) await local.creer(c, plan[c].aCreer)
  const nominations = new Set((await local.lireTout('public_person_appointments', ['id'])).map((l) => l.id))
  let completees = 0
  for (const [id, nomination] of differes) {
    if (nominations.has(nomination)) {
      await local.modifier('public_persons', id, { current_appointment: nomination })
      completees++
    }
  }
  const total = ordre.reduce((n, c) => n + plan[c].aCreer.length, 0)
  console.log(`\n${pluriel(total, 'ligne copiée', 'lignes copiées')}, ${completees} nomination(s) courante(s) rattachée(s) (${duree(debut)}).`)
  console.log('En local sur PostgreSQL : lancer « make vp-sequences » pour recaler les compteurs d\'id.')
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
