#!/usr/bin/env node
/**
 * Exporte le schéma Directus de vie-publique (lecture seule) pour l'analyse et
 * la réplication locale.
 *
 * Écrit dans vie-publique/schema/ :
 *   - vp-snapshot-complet.json  : snapshot complet (GET /schema/snapshot)
 *   - vp-snapshot-geo.json      : collections geo_*, documents et celles passées en --inclure
 *   - vp-collections.md         : liste de toutes les collections, avec leurs champs et relations
 *
 * Aucune donnée n'est lue, seulement la structure. Aucune écriture côté Directus.
 *
 * Usage :
 *   node --env-file=.env.local vie-publique/00-exporter-schema.mjs
 *   node --env-file=.env.local vie-publique/00-exporter-schema.mjs --inclure=personnalites,collectivites
 */
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { configDirectus } from './lib/env.mjs'

const ICI = path.dirname(fileURLToPath(import.meta.url))
const SORTIE = path.join(ICI, 'schema')

const arg = (nom) =>
  process.argv.find((a) => a.startsWith(`--${nom}=`))?.split('=')[1]
const inclure = (arg('inclure') ?? '').split(',').filter(Boolean)
const retenue = (c) =>
  c.startsWith('geo_') || c === 'documents' || inclure.includes(c)

async function main() {
  const { url, token } = configDirectus()
  console.log(`Lecture du schéma : ${url}`)
  const r = await fetch(`${url}/schema/snapshot`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!r.ok) throw new Error(`GET /schema/snapshot → ${r.status} ${(await r.text()).slice(0, 300)}`)
  const snap = (await r.json()).data

  const geo = {
    ...snap,
    collections: snap.collections.filter((c) => retenue(c.collection)),
    fields: snap.fields.filter((f) => retenue(f.collection)),
    relations: snap.relations.filter((x) => retenue(x.collection)),
  }

  // Liste lisible : collection -> champs (type, interface, obligatoire) et relations
  const lignes = [`# Collections vie-publique (${snap.directus}, ${new Date().toISOString().slice(0, 10)})`, '']
  const parCollection = new Map()
  for (const f of snap.fields) {
    if (!parCollection.has(f.collection)) parCollection.set(f.collection, [])
    parCollection.get(f.collection).push(f)
  }
  for (const c of [...snap.collections].sort((a, b) => a.collection.localeCompare(b.collection))) {
    const champs = parCollection.get(c.collection) ?? []
    const groupe = c.meta?.group ? ` (groupe ${c.meta.group})` : ''
    lignes.push(`## ${c.collection}${groupe}`, '')
    if (c.meta?.note) lignes.push(`> ${c.meta.note}`, '')
    if (!champs.length) { lignes.push('_dossier, sans champ_', ''); continue }
    lignes.push('| champ | type | obligatoire | unique | interface | note |', '| --- | --- | --- | --- | --- | --- |')
    for (const f of champs) {
      const rel = snap.relations.find((x) => x.collection === c.collection && x.field === f.field)
      const type = rel?.related_collection ? `${f.type} → ${rel.related_collection}` : f.type
      lignes.push(
        `| ${f.field} | ${type} | ${f.meta?.required || f.schema?.is_nullable === false ? 'oui' : ''} | ` +
          `${f.schema?.is_unique ? 'oui' : ''} | ${f.meta?.interface ?? ''} | ${(f.meta?.note ?? '').replace(/\|/g, '/').replace(/\n/g, ' ')} |`,
      )
    }
    lignes.push('')
  }

  await mkdir(SORTIE, { recursive: true })
  await writeFile(path.join(SORTIE, 'vp-snapshot-complet.json'), JSON.stringify(snap, null, 2))
  await writeFile(path.join(SORTIE, 'vp-snapshot-geo.json'), JSON.stringify(geo, null, 2))
  await writeFile(path.join(SORTIE, 'vp-collections.md'), lignes.join('\n'))

  console.log(
    `${snap.collections.length} collections, dont ${geo.collections.length} retenues ` +
      `(${geo.collections.map((c) => c.collection).join(', ')}).`,
  )
  console.log(`Écrit dans ${path.relative(process.cwd(), SORTIE)}/`)
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
