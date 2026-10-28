#!/usr/bin/env node
/**
 * Crée ou complète le schéma de l'atelier Directus de l'Observatoire (modèle : lib/modele-atelier.mjs).
 *
 * Crée les dossiers, les collections, les champs manquants et les relations. Ne supprime rien.
 * Sur un champ existant, seules les valeurs d'une liste déroulante sont mises à jour ; un écart
 * de type est signalé, jamais corrigé. Relançable sans risque.
 *
 * Cible : ATELIER_API_URL / ATELIER_API_KEY (.env.local en local, variables Coolify ailleurs).
 *
 * Usage :
 *   node --env-file=.env.local atelier/01-schema-atelier.mjs            # simulation
 *   node --env-file=.env.local atelier/01-schema-atelier.mjs --update   # écriture
 */
import { Directus, options, pluriel } from '../vie-publique/lib/directus.mjs'
import { configDirectus } from '../vie-publique/lib/env.mjs'
import { COLLECTIONS, DOSSIERS } from './lib/modele-atelier.mjs'

// SQLite rapporte certains types sous un autre nom : pas un écart réel.
const typesEquivalents = (a, b) =>
  a === b || [['uuid', 'string'], ['decimal', 'float']].some(([x, y]) => (a === x && b === y) || (a === y && b === x))

async function main() {
  const o = options()
  const config = configDirectus({ cible: 'ATELIER' })
  const client = new Directus(config, 'atelier')

  const existantes = new Set((await client.collections()).map((c) => c.collection))
  const relations = new Set((await client.relations()).map((r) => `${r.collection}.${r.field}`))

  // Toute collection qui porte user_created est reliée aux utilisateurs Directus.
  const toutesRelations = COLLECTIONS.flatMap((c) => [
    ...c.relations,
    ...(c.fields.some((f) => f.field === 'user_created')
      ? [{ collection: c.collection, field: 'user_created', related_collection: 'directus_users', schema: { on_delete: 'SET NULL' } }]
      : []),
  ])

  const plan = { dossiers: DOSSIERS.filter((d) => !existantes.has(d.collection)), collections: [], champs: [], ecarts: [], listes: [], contraintes: [],
                 relations: toutesRelations.filter((r) => !relations.has(`${r.collection}.${r.field}`)) }
  for (const c of COLLECTIONS) {
    if (!existantes.has(c.collection)) { plan.collections.push(c); continue }
    const presents = new Map((await client.champs(c.collection)).map((f) => [f.field, f]))
    for (const f of c.fields) {
      const p = presents.get(f.field)
      if (!p) plan.champs.push({ collection: c.collection, champ: f })
      else if (!typesEquivalents(p.type, f.type)) plan.ecarts.push(`${c.collection}.${f.field} : ${p.type} en base, ${f.type} au modèle`)
      else {
        if (f.meta?.options?.choices && JSON.stringify(p.meta?.options?.choices ?? null) !== JSON.stringify(f.meta.options.choices)) {
          plan.listes.push({ collection: c.collection, field: f.field, options: { ...(p.meta?.options ?? {}), ...f.meta.options } })
        }
        // Champ devenu facultatif, en lecture seule, ou dont la note a changé
        const nullable = f.schema?.is_nullable !== false
        const maj = {}
        if (p.meta && (!!p.meta.required !== !!f.meta?.required || !!p.meta.readonly !== !!f.meta?.readonly || (f.meta?.note ?? null) !== (p.meta.note ?? null))) {
          maj.meta = { required: !!f.meta?.required, readonly: !!f.meta?.readonly, note: f.meta?.note ?? null }
        }
        if (nullable && p.schema && p.schema.is_nullable === false && !p.schema.is_primary_key) maj.schema = { is_nullable: true }
        if (Object.keys(maj).length) plan.contraintes.push({ collection: c.collection, field: f.field, maj })
      }
    }
  }

  console.log(`Cible : ${config.url} (${o.update ? 'ÉCRITURE' : 'simulation'})`)
  for (const d of DOSSIERS) console.log(`  dossier « ${d.collection} » : ${plan.dossiers.includes(d) ? 'à créer' : 'présent'}`)
  for (const c of COLLECTIONS) {
    const nouvelle = plan.collections.includes(c)
    const ajouts = plan.champs.filter((x) => x.collection === c.collection).length
    console.log(`  ${c.collection.padEnd(28)} ${nouvelle ? `à créer (${pluriel(c.fields.length, 'champ')})` : ajouts ? `${pluriel(ajouts, 'champ')} à ajouter` : 'à jour'}`)
  }
  console.log(`  relations à créer : ${plan.relations.length}`)
  for (const l of plan.listes) console.log(`  valeurs de liste à mettre à jour – ${l.collection}.${l.field}`)
  for (const c of plan.contraintes) console.log(`  champ à mettre à jour – ${c.collection}.${c.field}${c.maj.schema ? ' (devient facultatif)' : ''}`)
  for (const e of plan.ecarts) console.log(`  ⚠ écart de type (non modifié) – ${e}`)

  if (!o.update) {
    console.log("\nSimulation : rien n'a été écrit. Relancer avec --update.")
    return
  }

  for (const d of plan.dossiers) await client.creerCollection({ collection: d.collection, meta: d.meta, schema: null })
  for (const c of plan.collections) {
    await client.creerCollection({ collection: c.collection, meta: { ...c.meta, group: c.groupe }, schema: {}, fields: c.fields })
  }
  for (const { collection, champ } of plan.champs) await client.creerChamp(collection, champ)
  for (const r of plan.relations) await client.creerRelation(r)
  for (const l of plan.listes) {
    await client.requete(`/fields/${l.collection}/${l.field}`, { method: 'PATCH', body: JSON.stringify({ meta: { options: l.options } }) })
  }
  for (const c of plan.contraintes) {
    await client.requete(`/fields/${c.collection}/${c.field}`, { method: 'PATCH', body: JSON.stringify(c.maj) })
  }
  console.log('\nSchéma de l’atelier à jour.')
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
