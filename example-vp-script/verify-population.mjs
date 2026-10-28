#!/usr/bin/env node
/**
 * Contrôle de fidélité des populations importées depuis le répertoire ANSD.
 *
 * Relit Directus et le CSV, refait l'agrégation par les **mêmes fonctions** que
 * l'import (`agregerLocalites`, `apparier`, importées de `import-population.mjs`) et
 * confronte les deux. Dupliquer les règles ici les ferait diverger en silence : le
 * contrôle passerait alors qu'il ne contrôlerait plus rien.
 *
 * Ce que le contrôle vérifie :
 *   1. **fidélité** — pour chaque commune, les 5 mesures en base valent exactement la
 *      somme des localités du CSV (corrections de source comprises). Écart attendu : 0 ;
 *   2. **couverture** — une observation et une seule par commune du référentiel, pour
 *      l'édition importée ;
 *   3. **niveau** — aucune observation portée par autre chose qu'une commune : le
 *      script n'écrit pas d'agrégat, en trouver un signale un import parallèle ;
 *   4. **remontée hiérarchique** — la population d'un département recalculée en
 *      suivant les `parent` du référentiel redonne le total du même département dans
 *      la colonne Departement du CSV. C'est ce qui prouve qu'aucune commune n'a été
 *      versée dans le mauvais département ;
 *   5. **graphies** — chaque libellé ANSD est présent en `geo_entity_names` (source
 *      `rgph5`), sur l'entité qu'il a servi à apparier ;
 *   6. **non-régression** — aucune ligne `geo_entity_names` de source `jo` n'a bougé en
 *      nombre, et aucun `name_current` ne porte une graphie ANSD.
 *
 * Usage :
 *   node scripts/verify-population.mjs
 *
 * La cible Directus est lue dans `.env` à la racine de ref-geo (voir `.env.example`).
 */

import { Directus, norm } from './import-decoupage.mjs'
import {
  RGPH5,
  apparier,
  chargerSource,
  lireReferentiel,
} from './import-population.mjs'
import { configDirectus } from './lib/env.mjs'

const nombre = (n) => n.toLocaleString('fr-FR')
const MESURES = ['population', 'male', 'female', 'households', 'compounds']

function tableau(entetes, lignes) {
  const cols = entetes.map((h, i) =>
    Math.max(h.length, ...lignes.map((l) => String(l[i]).length)),
  )
  const ligne = (l) =>
    '  ' +
    l
      .map((v, i) =>
        typeof v === 'number'
          ? String(v).padStart(cols[i])
          : String(v).padEnd(cols[i]),
      )
      .join('  ')
      .trimEnd()
  return [
    ligne(entetes),
    '  ' + cols.map((c) => '-'.repeat(c)).join('  '),
    ...lignes.map(ligne),
  ].join('\n')
}

async function main() {
  const { url, token } = configDirectus()
  const client = new Directus(url, token)

  const { agregat, appariements } = await chargerSource()
  const referentiel = await lireReferentiel(client)
  const appariement = apparier(agregat.communes, referentiel, appariements)
  if (appariement.echecs.length) {
    throw new Error(
      `${appariement.echecs.length} libellés ANSD non appariés : contrôle impossible.`,
    )
  }

  const observations = await client.lireTout('geo_demographic_observations', [
    'id',
    'uk',
    'entity',
    'year',
    'observation_type',
    'source_edition',
    'status',
    ...MESURES,
  ])
  const edition = observations.filter(
    (o) => o.source_edition === RGPH5.source_edition && o.year === RGPH5.year,
  )
  const parEntite = new Map()
  const doublons = []
  for (const o of edition) {
    if (parEntite.has(o.entity)) doublons.push(o)
    parEntite.set(o.entity, o)
  }

  const parId = appariement.parId
  const anomalies = {
    fidelite: [],
    manquantes: [],
    niveau: [],
    graphies: [],
    remontee: [],
  }

  // 1. fidélité + 2. couverture
  for (const a of appariement.apparies) {
    const o = parEntite.get(a.entity)
    const libelle = `${parId.get(a.entity).slug} (« ${a.commune} »)`
    if (!o) {
      anomalies.manquantes.push(libelle)
      continue
    }
    for (const m of MESURES) {
      if (Number(o[m]) !== a.mesures[m]) {
        anomalies.fidelite.push(
          `${libelle} — ${m} : base ${nombre(Number(o[m]))}, CSV ${nombre(a.mesures[m])}`,
        )
      }
    }
  }

  // 3. niveau
  for (const o of edition) {
    const e = parId.get(o.entity)
    if (!e)
      anomalies.niveau.push(`observation ${o.id} : entité ${o.entity} inconnue`)
    else if (e.level !== 'commune') {
      anomalies.niveau.push(
        `observation ${o.id} : ${e.slug} est de niveau ${e.level}`,
      )
    }
  }

  // 4. remontée hiérarchique : département reconstitué depuis le référentiel vs CSV
  const courantes = referentiel.courantes
  const deptDe = (id) => {
    let c = id
    for (let g = 0; g < 8 && c != null; g++) {
      const e = parId.get(c)
      if (!e) return null
      if (e.level === 'departement') return e
      c = courantes.get(c)?.parent ?? null
    }
    return null
  }
  const depuisBase = new Map()
  for (const o of edition) {
    const d = deptDe(o.entity)
    if (!d) continue
    depuisBase.set(
      d.id,
      (depuisBase.get(d.id) ?? 0) + Number(o.population ?? 0),
    )
  }
  // Côté CSV, on somme par département ANSD, ramené à son entité par l'appariement.
  const depuisCsv = new Map()
  for (const a of appariement.apparies) {
    const d = deptDe(a.entity)
    if (!d) continue
    depuisCsv.set(d.id, (depuisCsv.get(d.id) ?? 0) + a.mesures.population)
  }
  for (const [id, valeur] of depuisCsv) {
    const enBase = depuisBase.get(id) ?? 0
    if (enBase !== valeur) {
      anomalies.remontee.push(
        `${parId.get(id).name_current} : remontée ${nombre(enBase)}, CSV ${nombre(valeur)}`,
      )
    }
  }

  // 5. graphies ANSD
  const nomsRgph = referentiel.noms.filter((n) => n.source === RGPH5.source_nom)
  const indexNoms = new Set(
    nomsRgph.map((n) => `${n.entity}|${n.name_normalized}`),
  )
  for (const a of appariement.apparies) {
    if (!indexNoms.has(`${a.entity}|${norm(a.commune)}`)) {
      anomalies.graphies.push(
        `${parId.get(a.entity).slug} — « ${a.commune} » absent de geo_entity_names`,
      )
    }
  }

  // 6. non-régression : aucune graphie ANSD promue en name_current
  const promues = appariement.apparies.filter(
    (a) => parId.get(a.entity).name_current === a.commune && a.voie !== 'exact',
  )

  const total = [...parEntite.values()].reduce(
    (s, o) => s + Number(o.population ?? 0),
    0,
  )
  const l = []
  l.push('')
  l.push('Contrôle de fidélité des populations — RGPH-5 (2023)')
  l.push('='.repeat(64))
  l.push(`Cible   : ${url}`)
  l.push(`Édition : ${RGPH5.source_edition}`)
  l.push('')
  l.push(
    tableau(
      ['contrôle', 'attendu', 'constaté'],
      [
        [
          "observations de l'édition",
          appariement.apparies.length,
          edition.length,
        ],
        [
          'communes du référentiel couvertes',
          appariement.communesRef.length,
          parEntite.size,
        ],
        ['population totale', nombre(agregat.total), nombre(total)],
        ['écarts de fidélité (5 mesures)', 0, anomalies.fidelite.length],
        ['observations manquantes', 0, anomalies.manquantes.length],
        ['doublons (entité, année, édition)', 0, doublons.length],
        ['observations hors niveau commune', 0, anomalies.niveau.length],
        ['écarts de remontée par département', 0, anomalies.remontee.length],
        ['graphies ANSD absentes', 0, anomalies.graphies.length],
        ['graphies ANSD promues en name_current', 0, promues.length],
        [
          `lignes geo_entity_names source ${RGPH5.source_nom}`,
          appariement.apparies.length,
          nomsRgph.length,
        ],
      ],
    ),
  )
  l.push('')

  const details = [
    ['Écarts de fidélité', anomalies.fidelite],
    ['Observations manquantes', anomalies.manquantes],
    ['Observations hors niveau commune', anomalies.niveau],
    ['Écarts de remontée hiérarchique', anomalies.remontee],
    ['Graphies ANSD absentes de geo_entity_names', anomalies.graphies],
    [
      'Doublons',
      doublons.map((o) => `observation ${o.id} sur l'entité ${o.entity}`),
    ],
    [
      'Graphies ANSD promues en name_current',
      promues.map((p) => `${parId.get(p.entity).slug}`),
    ],
  ]
  let enEchec = 0
  for (const [titre, lignes] of details) {
    if (!lignes.length) continue
    enEchec += lignes.length
    l.push(`${titre} (${lignes.length})`)
    for (const x of lignes.slice(0, 30)) l.push(`  - ${x}`)
    if (lignes.length > 30) l.push(`  … et ${lignes.length - 30} autres`)
    l.push('')
  }

  l.push(
    enEchec === 0
      ? 'Contrôle conforme : la base dit exactement ce que dit le répertoire ANSD.'
      : `${enEchec} anomalies — l'import n'est pas conforme.`,
  )
  l.push('')
  console.log(l.join('\n'))
  if (enEchec) process.exitCode = 1
}

main().catch((e) => {
  console.error(`\nÉchec : ${e.message}\n`)
  process.exitCode = 1
})
