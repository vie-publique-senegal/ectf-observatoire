#!/usr/bin/env node
/**
 * Crée dans vie-publique les collections obs_* où l'Observatoire dépose ses données
 * validées (modèle : lib/modele-obs.mjs), rangées dans le dossier « observatoire ».
 *
 * Ne touche à aucune collection existante de vie-publique : création de collections,
 * ajout de champs manquants et de relations, rien d'autre. Un champ existant dont le
 * type diffère du modèle est signalé, jamais modifié.
 *
 * Prérequis : geo_entities et documents présents dans la cible.
 *
 * Usage :
 *   node --env-file=.env.local vie-publique/01-obs-collections.mjs                 # local, simulation
 *   node --env-file=.env.local vie-publique/01-obs-collections.mjs --update        # local, écriture
 *   node --env-file=.env.local vie-publique/01-obs-collections.mjs --cible=test    # instance de test, simulation
 *   node --env-file=.env.local vie-publique/01-obs-collections.mjs --cible=test --update
 */
import { Directus, options, pluriel } from './lib/directus.mjs'
import { cible } from './lib/env.mjs'
import { COLLECTIONS, DOSSIER } from './lib/modele-obs.mjs'

// SQLite rapporte certains types sous un autre nom : pas un écart réel.
const typesEquivalents = (a, b) =>
  a === b || [['uuid', 'string'], ['decimal', 'float']].some(([x, y]) => (a === x && b === y) || (a === y && b === x))

async function main() {
  const o = options()
  const config = cible(o)
  const client = new Directus(config, config.nom)

  const existantes = new Map((await client.collections()).map((c) => [c.collection, c]))
  for (const requise of ['geo_entities', 'documents']) {
    if (!existantes.has(requise)) {
      throw new Error(`Collection « ${requise} » absente de ${config.url} : prérequis non rempli.`)
    }
  }
  const relations = new Set((await client.relations()).map((r) => `${r.collection}.${r.field}`))

  const plan = { dossier: !existantes.has(DOSSIER), collections: [], champs: [], relations: [], ecarts: [] }
  for (const c of COLLECTIONS) {
    if (!existantes.has(c.collection)) {
      plan.collections.push(c)
    } else {
      const presents = new Map((await client.champs(c.collection)).map((f) => [f.field, f]))
      for (const f of c.fields) {
        const p = presents.get(f.field)
        if (!p) plan.champs.push({ collection: c.collection, champ: f })
        else if (!typesEquivalents(p.type, f.type)) plan.ecarts.push(`${c.collection}.${f.field} : ${p.type} en base, ${f.type} au modèle`)
      }
    }
    for (const r of c.relations) if (!relations.has(`${r.collection}.${r.field}`)) plan.relations.push(r)
  }

  console.log(`Cible : ${config.nom} – ${config.url} (${o.update ? 'ÉCRITURE' : 'simulation'})`)
  console.log(`  dossier « ${DOSSIER} » : ${plan.dossier ? 'à créer' : 'présent'}`)
  for (const c of COLLECTIONS) {
    const nouvelle = plan.collections.includes(c)
    const ajouts = plan.champs.filter((x) => x.collection === c.collection).length
    console.log(`  ${c.collection.padEnd(24)} ${nouvelle ? `à créer (${pluriel(c.fields.length, 'champ')})` : ajouts ? `${pluriel(ajouts, 'champ')} à ajouter` : 'à jour'}`)
  }
  console.log(`  relations à créer : ${plan.relations.length}`)
  for (const e of plan.ecarts) console.log(`  ⚠ écart de type (non modifié) – ${e}`)

  if (!o.update) {
    console.log("\nSimulation : rien n'a été écrit. Relancer avec --update.")
    return
  }

  if (plan.dossier) {
    await client.creerCollection({ collection: DOSSIER, meta: { icon: 'monitoring', note: "Données déposées par l'Observatoire de la décentralisation" }, schema: null })
  }
  for (const c of plan.collections) {
    await client.creerCollection({ collection: c.collection, meta: { ...c.meta, group: DOSSIER }, schema: {}, fields: c.fields })
  }
  for (const { collection, champ } of plan.champs) await client.creerChamp(collection, champ)
  for (const r of plan.relations) await client.creerRelation(r)
  console.log('\nCollections obs_* à jour.')
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
