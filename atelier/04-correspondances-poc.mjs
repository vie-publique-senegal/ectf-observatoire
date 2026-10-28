#!/usr/bin/env node
/**
 * Reprend dans atelier_correspondances les alias arbitrés pendant le POC (table MANUAL de
 * extract.py) : libellés des fichiers régionaux -> collectivité du référentiel vie-publique.
 *
 * Chaque cible est cherchée dans le miroir (nom en vigueur ou graphie connue), dans la région
 * indiquée. Une cible introuvable ou ambiguë est signalée et n'est pas créée : elle se
 * règlera dans l'atelier, à la main. Relançable : une correspondance existante est laissée.
 *
 * Usage : node --env-file=.env.local atelier/04-correspondances-poc.mjs [--update]
 */
import { Directus, options } from '../vie-publique/lib/directus.mjs'
import { configDirectus } from '../vie-publique/lib/env.mjs'

/** Même forme que norm_libre / nettoyer_feuille du service de données. */
export const normLibre = (s) =>
  String(s ?? '').normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase()
    .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/['’-]/g, ' ')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()

// [région, libellé lu dans les fichiers (forme nettoyée), cible, niveau]
const ALIAS = [
  ['Kolda', 'g yero bocar', 'guiro yero bocar', 'commune'], ['Kolda', 'myf', 'medina yoro foulah', 'commune'],
  ['Kolda', 'cd myf', 'medina yoro foulah', 'departement'], ['Kolda', 'kandiaa', 'kandia', 'commune'],
  ['Kolda', 'kandiayee', 'kandiaye', 'commune'], ['Kolda', 'pakourr', 'pakour', 'commune'],
  ['Kolda', 'badioon', 'badion', 'commune'], ['Kolda', 'bodion', 'badion', 'commune'],
  ['Kolda', 'bouroucoo', 'bourouco', 'commune'], ['Kolda', 'kerewanee', 'kerewane', 'commune'],
  ['Kolda', 'boncounto', 'bonconto', 'commune'], ['Kolda', 'diaobekabendo', 'diaobe kabendou', 'commune'],
  ['Kolda', 'thietyy', 'thietty', 'commune'], ['Kolda', 'pata', 'pata', 'commune'],
  ['Sédhiou', 'same kanta peulh', 'sama kanta peulh', 'commune'], ['Sédhiou', 'boukinling', 'bounkiling', 'commune'],
  ['Sédhiou', 'simbading balante', 'simbandi balante', 'commune'], ['Sédhiou', 'bogal', 'boghal', 'commune'],
  ['Sédhiou', 'tanko', 'tankon', 'commune'], ['Sédhiou', 'djinani', 'djinany', 'commune'],
  ['Sédhiou', 'diambati', 'diambaty', 'commune'], ['Sédhiou', 'mangaroungou', 'mangaroungou santo', 'commune'],
  ['Sédhiou', 'kolibatang', 'kolibantang', 'commune'], ['Sédhiou', 'san samba', 'sansamba', 'commune'],
  ['Sédhiou', 'diannah malary', 'dianah malary', 'commune'], ['Sédhiou', 'bambaly', 'bambali', 'commune'],
  ['Kaffrine', 'kahii', 'kahi', 'commune'], ['Kaffrine', 'kathiotee', 'kathiote', 'commune'],
  ['Kaffrine', 'diamall', 'diamal', 'commune'], ['Kaffrine', 'keur mbouckii', 'keur mboucki', 'commune'],
  ['Kaffrine', 'ndiognickk', 'ndiognick', 'commune'], ['Kaffrine', 'touba mbellaa', 'touba mbella', 'commune'],
  ['Kaffrine', 'sagre gatta', 'segre gatta', 'commune'], ['Kaffrine', 'ngana', 'nganda', 'commune'],
  ['Kaffrine', 'dianke', 'dianke souf', 'commune'], ['Kaffrine', 'darou miname ii', 'darou minam', 'commune'],
  ['Kaolack', 'kaymore', 'kayemor', 'commune'],
  ['Ziguinchor', 'djinaky', 'djinaki', 'commune'], ['Ziguinchor', 'nyassia', 'niassia', 'commune'],
  ['Ziguinchor', 'diembering', 'djembering', 'commune'],
  ['Tambacounda', 'toumboura', 'toumbara', 'commune'], ['Tambacounda', 'kouthia gaidy', 'kouthia guaydi', 'commune'],
  ['Fatick', 'ndiob', 'ndiop', 'commune'],
]

async function main() {
  const o = options()
  const client = new Directus(configDirectus({ cible: 'ATELIER' }), 'atelier')
  const entites = await client.lireTout('miroir_entites', ['id', 'level', 'name_current', 'parent'])
  if (!entites.length) throw new Error('Miroir vide : lancer d’abord « make miroir ».')
  const noms = await client.lireTout('miroir_noms', ['entity', 'name'])
  const parId = new Map(entites.map((e) => [e.id, e]))
  const region = (e, n = 0) => (!e || n > 6 ? null : e.level === 'region' ? e : region(parId.get(e.parent), n + 1))
  const graphies = new Map(entites.map((e) => [e.id, new Set([normLibre(e.name_current)])]))
  for (const n of noms) graphies.get(n.entity)?.add(normLibre(n.name))
  const existantes = new Set((await client.lireTout('atelier_correspondances', ['uk'])).map((c) => c.uk))

  const aCreer = []
  const problemes = []
  for (const [nomRegion, libelle, cible, niveau] of ALIAS) {
    const perimetre = normLibre(nomRegion)
    const uk = `${perimetre}|${libelle}`
    if (existantes.has(uk)) continue
    const niveaux = niveau === 'departement' ? ['departement'] : ['commune', 'ville']
    const candidats = entites.filter((e) => niveaux.includes(e.level) && normLibre(region(e)?.name_current) === perimetre
      && graphies.get(e.id).has(normLibre(cible)))
    if (candidats.length !== 1) {
      problemes.push(`${nomRegion} : « ${libelle} » -> « ${cible} » : ${candidats.length ? 'plusieurs collectivités' : 'introuvable dans le miroir'}`)
      continue
    }
    aCreer.push({ libelle_source: libelle, libelle_normalise: libelle, perimetre, niveau: candidats[0].level,
                  entity: candidats[0].id, uk, note: 'Alias arbitré pendant le POC (oct. 2026)' })
  }

  console.log(`${aCreer.length} correspondances à créer, ${existantes.size} déjà présentes, ${problemes.length} non résolues`)
  for (const p of problemes) console.log(`  ⚠ ${p}`)
  if (!o.update) return console.log("Simulation : rien n'a été écrit. Relancer avec --update.")
  await client.creer('atelier_correspondances', aCreer)
  console.log('Correspondances créées.')
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
