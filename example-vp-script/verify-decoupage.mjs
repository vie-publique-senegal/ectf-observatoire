#!/usr/bin/env node
/**
 * Contrôle de fidélité du référentiel géographique après import.
 *
 * Reconstitue depuis Directus la hiérarchie en vigueur à la date d'effet d'un décret
 * (versions où `valid_from <= D` et `valid_to` null ou `> D`) et la compare au CSV de
 * ce décret.
 *
 * L'écart attendu n'est pas le même selon le décret, et c'est tout l'intérêt du
 * contrôle :
 *   - 2021-689 (amorçage) : écart **nul**, tout écart est un bug d'import ;
 *   - 2021-855 (incrément) : exactement les entités arbitrées en `omission` dans
 *     `data/arbitrages-diff-2021-855.json` — présentes au référentiel, absentes du CSV.
 *     Elles sont comptées à part ; tout autre écart reste un bug.
 *
 * Deux écarts de nature différente sont distingués, parce que les confondre ferait
 * passer pour un bug ce qui n'est qu'une question de graphie :
 *   - **divergence** : le référentiel dit autre chose que le décret (parent, chef-lieu,
 *     niveau, ou un nom qui n'est pas le même nom) — bloquant ;
 *   - **écart de graphie** : même nom à la forme normalisée près (« Thies Nord » contre
 *     « Thiès Nord »). Le JO 7439 en compte 18 par rapport au JO 7429, invisibles au
 *     diff qui normalise les accents. Non bloquant, mais listé : ces graphies ne sont
 *     pas arbitrées, elles attendent une décision.
 *
 * Contrôle également les invariants que Postgres ne porte pas :
 *   - aucune `geo_entity_versions` sans `source_event` ;
 *   - aucun `geo_events` sans `source_document` ;
 *   - aucun chevauchement d'intervalles [valid_from, valid_to) pour une même entité ;
 *   - une seule version ouverte (`valid_to` null) par entité.
 *
 * Usage :
 *   node scripts/verify-decoupage.mjs
 *   node scripts/verify-decoupage.mjs --decret=2021-855
 *
 * La cible Directus est lue dans `.env` à la racine de ref-geo (voir `.env.example`).
 *
 * Sort en code 1 dès qu'un écart ou une violation d'invariant est constaté.
 */

import { readFile } from 'node:fs/promises'
import path from 'node:path'

import {
  Directus,
  INCREMENT,
  PAYS,
  RACINE,
  SNAPSHOT,
  chargerCsv,
  norm,
} from './import-decoupage.mjs'
import { configDirectus } from './lib/env.mjs'

/** Ce que chaque décret permet de contrôler, et l'écart qu'il autorise. */
const CIBLES = {
  '2021-689': {
    date: SNAPSHOT.evenement.effective_date,
    csv: SNAPSHOT.csv,
    arbitrages: null,
  },
  '2021-855': {
    date: INCREMENT.effective_date,
    csv: INCREMENT.csv,
    arbitrages: INCREMENT.arbitrages,
  },
}

const pluriel = (n, singulier, plur = singulier + 's') =>
  `${n} ${n > 1 ? plur : singulier}`
const duree = (debut) => `${((Date.now() - debut) / 1000).toFixed(1)} s`

/** Version en vigueur à la date D : valid_from <= D et (valid_to null ou > D). */
const enVigueur = (v, D) =>
  v.valid_from <= D && (v.valid_to === null || v.valid_to > D)

/** Les intervalles [d1, f1) et [d2, f2) se recouvrent-ils ? (fin null = infini) */
function chevauche(a, b) {
  const finA = a.valid_to ?? '9999-12-31'
  const finB = b.valid_to ?? '9999-12-31'
  return a.valid_from < finB && b.valid_from < finA
}

function comparer(attendu, constate, omissions, D) {
  const ecarts = []
  const graphies = []
  const prevus = []

  for (const [slug, e] of attendu.entites) {
    const r = constate.get(slug)
    if (!r) {
      ecarts.push(
        `MANQUANTE — ${e.level} « ${e.name} » (slug ${slug}) absente du référentiel au ${D}.`,
      )
      continue
    }
    const champs = [
      ['level', e.level, r.level],
      ['name', e.name, r.name],
      ['parent', e.parentSlug ?? null, r.parentSlug ?? null],
      ['chef_lieu', e.chefLieuSlug ?? null, r.chefLieuSlug ?? null],
      ['chef_lieu_name', e.chefLieuName ?? null, r.chefLieuName ?? null],
      ['country', PAYS, r.country],
    ]
    for (const [champ, att, con] of champs) {
      if (att === con) continue
      // Un nom qui ne diffère que par sa composition n'est pas un autre nom : c'est
      // l'identité normalisée qui fait foi partout ailleurs dans ce référentiel (uk,
      // appariement ANSD, clés d'arbitrage). L'écart est réel, mais il relève d'un
      // arbitrage de graphie, pas d'un bug d'import.
      if (champ === 'name' && norm(att) === norm(con)) {
        graphies.push(
          `${slug} : le décret écrit « ${att} », le référentiel porte « ${con} ».`,
        )
        continue
      }
      ecarts.push(
        `DIVERGENCE — ${slug} : ${champ} attendu « ${att ?? '∅'} », constaté « ${con ?? '∅'} ».`,
      )
    }
  }

  for (const slug of constate.keys()) {
    if (attendu.entites.has(slug)) continue
    const r = constate.get(slug)
    const arbitrage = omissions.get(slug)
    if (arbitrage) {
      prevus.push(
        `${r.level} « ${r.name} » (${slug}) — en vigueur au ${D}, absente du CSV : ` +
          `omission du JO arbitrée « ${arbitrage.decision} » (${arbitrage.id}).`,
      )
      continue
    }
    ecarts.push(
      `EN TROP — ${r.level} « ${r.name} » (slug ${slug}) en vigueur au ${D} mais absente du CSV.`,
    )
  }

  return { ecarts, graphies, prevus }
}

async function main() {
  const debut = Date.now()
  const { url, token } = configDirectus()

  const argDecret = process.argv.slice(2).find((a) => a.startsWith('--decret='))
  const decret = argDecret ? argDecret.slice(9) : '2021-689'
  const cible = CIBLES[decret]
  if (!cible) {
    throw new Error(
      `Décret « ${decret} » inconnu (${Object.keys(CIBLES).join(', ')}).`,
    )
  }
  const D = cible.date

  // --- Attendu : le CSV, passé par les mêmes règles de transformation que l'import ---
  // Les graphies retenues comprises, sans quoi le contrôle réclamerait dans Directus
  // les coquilles du décret.
  const { lignes, modele: attendu } = await chargerCsv(cible.csv)

  // Les entités que le décret omet sans les supprimer : elles doivent rester en vigueur,
  // donc apparaître « en trop » face à son CSV. C'est un écart attendu, pas un bug.
  const omissions = new Map()
  if (cible.arbitrages) {
    const fichier = JSON.parse(
      await readFile(path.join(RACINE, cible.arbitrages), 'utf8'),
    )
    for (const a of fichier.arbitrages) {
      if (a.decision === 'omission') omissions.set(a.entite.slug, a)
    }
  }

  // --- Constaté : la hiérarchie reconstituée depuis Directus ---
  const client = new Directus(url, token)
  const entites = await client.lireTout('geo_entities', [
    'id',
    'slug',
    'level',
    'name_current',
    'country',
  ])
  const versions = await client.lireTout('geo_entity_versions', [
    'id',
    'entity',
    'name',
    'parent',
    'chef_lieu',
    'chef_lieu_name',
    'ville',
    'valid_from',
    'valid_to',
    'valid_from_precision',
    'source_event',
  ])
  const evenements = await client.lireTout('geo_events', [
    'id',
    'slug',
    'type',
    'source_document',
    'effective_date',
  ])
  const noms = await client.lireTout('geo_entity_names', [
    'id',
    'entity',
    'name',
    'name_normalized',
  ])

  const parId = new Map(entites.map((e) => [e.id, e]))
  const slugDe = (id) =>
    id === null || id === undefined ? null : (parId.get(id)?.slug ?? `#${id}`)

  const constate = new Map()
  const multiples = []
  for (const v of versions.filter((v) => enVigueur(v, D))) {
    const e = parId.get(v.entity)
    if (!e) {
      multiples.push(`Version ${v.id} : entité ${v.entity} introuvable.`)
      continue
    }
    if (constate.has(e.slug)) {
      multiples.push(
        `Entité « ${e.slug} » : plusieurs versions en vigueur au ${D}.`,
      )
      continue
    }
    constate.set(e.slug, {
      level: e.level,
      country: e.country,
      name: v.name,
      parentSlug: slugDe(v.parent),
      chefLieuSlug: slugDe(v.chef_lieu),
      chefLieuName: v.chef_lieu_name ?? null,
    })
  }

  const comparaison = comparer(attendu, constate, omissions, D)
  const ecarts = [...multiples, ...comparaison.ecarts]
  // Une omission arbitrée doit être constatée : si le référentiel ne la porte plus,
  // c'est que l'import l'a supprimée — exactement ce que l'arbitrage interdisait.
  for (const [slug, a] of omissions) {
    if (!constate.has(slug)) {
      ecarts.push(
        `OMISSION NON TENUE — ${a.id} : « ${slug} » devait rester en vigueur au ${D}, ` +
          `elle n'y est pas.`,
      )
    }
  }

  // Une graphie retenue ne doit pas faire disparaître celle qu'a imprimée le décret :
  // les deux doivent être enregistrées dans geo_entity_names.
  const idParSlug = new Map(entites.map((e) => [e.slug, e.id]))
  const nomsParEntite = new Map()
  for (const n of noms) {
    if (!nomsParEntite.has(n.entity)) nomsParEntite.set(n.entity, new Set())
    nomsParEntite.get(n.entity).add(n.name_normalized)
  }
  const graphiesPerdues = []
  for (const e of attendu.entites.values()) {
    const id = idParSlug.get(e.slug)
    if (id === undefined) continue
    const connues = nomsParEntite.get(id) ?? new Set()
    for (const graphie of [e.name, e.graphieDecret].filter(Boolean)) {
      if (!connues.has(norm(graphie))) {
        graphiesPerdues.push(
          `Entité « ${e.slug} » : graphie « ${graphie} » absente de geo_entity_names.`,
        )
      }
    }
  }

  // --- Invariants ---
  const sansEvenement = versions.filter((v) => !v.source_event)
  const sansDocument = evenements.filter((e) => !e.source_document)

  const parEntite = new Map()
  for (const v of versions) {
    if (!parEntite.has(v.entity)) parEntite.set(v.entity, [])
    parEntite.get(v.entity).push(v)
  }
  const chevauchements = []
  const ouverturesMultiples = []
  const sansVersionCourante = []
  for (const [entity, liste] of parEntite) {
    for (let i = 0; i < liste.length; i++) {
      for (let j = i + 1; j < liste.length; j++) {
        if (chevauche(liste[i], liste[j])) {
          chevauchements.push(
            `Entité « ${slugDe(entity)} » : versions ${liste[i].id} ` +
              `[${liste[i].valid_from} → ${liste[i].valid_to ?? '∞'}) et ${liste[j].id} ` +
              `[${liste[j].valid_from} → ${liste[j].valid_to ?? '∞'}) se chevauchent.`,
          )
        }
      }
    }
    const ouvertes = liste.filter((v) => v.valid_to === null)
    if (ouvertes.length > 1) {
      ouverturesMultiples.push(
        `Entité « ${slugDe(entity)} » : ${ouvertes.length} versions ouvertes ` +
          `(ids ${ouvertes.map((v) => v.id).join(', ')}).`,
      )
    }
    if (ouvertes.length === 0)
      sansVersionCourante.push(
        `Entité « ${slugDe(entity)} » : aucune version en vigueur.`,
      )
  }
  const sansVersion = entites.filter((e) => !parEntite.has(e.id))

  // --- Rapport ---
  const l = []
  l.push('')
  l.push(`Contrôle de fidélité — décret ${decret} : ${cible.csv} au ${D}`)
  l.push('='.repeat(72))
  l.push(`Cible : ${url}`)
  l.push('')
  l.push(
    `Attendu (CSV)                    : ${pluriel(attendu.entites.size, 'entité')} (${pluriel(lignes.length, 'ligne')})`,
  )
  l.push(`Constaté (Directus au ${D}) : ${pluriel(constate.size, 'entité')}`)
  l.push('')

  if (attendu.corrections.length) {
    // Rendu explicite : l'attendu n'est pas le CSV brut, c'est le CSV passé par les
    // graphies retenues. Le contrôle serait aveugle si on ne le disait pas.
    l.push(
      `Graphies retenues appliquées à l'attendu (${attendu.corrections.length})`,
    )
    for (const c of attendu.corrections) {
      l.push(`  - ${c.cle} : « ${c.decret} » → « ${c.retenue} »`)
    }
    l.push('')
  }

  if (comparaison.prevus.length) {
    // Sortis du verdict à dessein : ce sont les arbitrages, pas des anomalies. Les
    // afficher quand même est le seul moyen de vérifier qu'ils sont bien tenus.
    l.push(
      `Écarts attendus (${comparaison.prevus.length}) — arbitrés au diff, pas des bugs :`,
    )
    for (const e of comparaison.prevus) l.push(`  - ${e}`)
    l.push('')
  }

  if (ecarts.length === 0) {
    l.push(
      comparaison.prevus.length
        ? 'Écart inattendu : aucun. Hors omissions arbitrées, la hiérarchie reconstituée est identique au CSV du décret.'
        : 'Écart : aucun. La hiérarchie reconstituée est identique au CSV du décret.',
    )
  } else {
    l.push(`Écarts (${ecarts.length}) — chacun est un bug d'import :`)
    for (const e of ecarts) l.push(`  - ${e}`)
  }
  l.push('')

  if (comparaison.graphies.length) {
    // Non bloquant : le nom est le même à la forme normalisée près. Mais non arbitré
    // non plus — d'où la mention explicite plutôt qu'un silence.
    l.push(
      `Écarts de graphie (${comparaison.graphies.length}) — même nom normalisé, non bloquants, non arbitrés :`,
    )
    for (const e of comparaison.graphies) l.push(`  - ${e}`)
    l.push(
      '  Ces graphies ne sont pas dans data/graphies-retenues.json : le référentiel garde',
    )
    l.push(
      "  celle du décret d'amorçage. À arbitrer si l'une d'elles doit l'emporter.",
    )
    l.push('')
  }

  const controles = [
    ['versions sans source_event', sansEvenement.map((v) => `version ${v.id}`)],
    [
      'événements sans source_document',
      sansDocument.map((e) => `événement « ${e.slug} »`),
    ],
    ["chevauchements d'intervalles", chevauchements],
    ['entités à plusieurs versions ouvertes', ouverturesMultiples],
    ['entités sans version ouverte', sansVersionCourante],
    [
      'entités sans aucune version',
      sansVersion.map((e) => `entité « ${e.slug} »`),
    ],
    ['graphies du décret non conservées', graphiesPerdues],
  ]
  l.push("Contrôles d'intégrité")
  const largeur = Math.max(...controles.map(([n]) => n.length))
  for (const [nom, liste] of controles) {
    l.push(`  ${nom.padEnd(largeur)}  ${String(liste.length).padStart(4)}`)
  }
  for (const [nom, liste] of controles) {
    for (const d of liste.slice(0, 20)) l.push(`    ${nom} → ${d}`)
    if (liste.length > 20) l.push(`    ... et ${liste.length - 20} autres`)
  }
  l.push('')

  const violations = controles.reduce((n, [, liste]) => n + liste.length, 0)
  const total = ecarts.length + violations
  l.push(
    total === 0
      ? `CONTRÔLE OK — aucun écart, aucun invariant violé.  (durée : ${duree(debut)})`
      : `CONTRÔLE EN ÉCHEC — ${pluriel(ecarts.length, 'écart')}, ` +
          `${pluriel(violations, 'violation')} d'invariant.  (durée : ${duree(debut)})`,
  )
  l.push('')
  process.stdout.write(l.join('\n') + '\n')
  if (total > 0) process.exit(1)
}

main().catch((e) => {
  process.stderr.write(`\nÉCHEC — ${e.message}\n\n`)
  process.exit(1)
})
