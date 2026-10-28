// Référentiel et catalogue, lus dans les instantanés et gardés en mémoire une minute :
// toutes les pages en ont besoin (fil d'Ariane, noms, codes des indicateurs).
export interface Entite {
  id: number
  slug: string
  level: 'region' | 'departement' | 'arrondissement' | 'commune' | 'ville'
  name_current: string
  official_code: string | null
  parent: number | null
  ville: number | null
}

export interface Indicateur {
  id: number
  code: string
  label: string
  theme: string | null
  unit: string | null
  definition: string | null
  limits: string | null
  data_source: string | null
  periodicity: string | null
  aggregation: string | null
  value_type: 'number' | 'category' | null
  categories: { value: string, label: string }[] | null
}

export const NIVEAUX_CT = ['commune', 'ville', 'departement']
export const LIBELLE_NIVEAU: Record<string, string> = {
  region: 'Région', departement: 'Département', arrondissement: 'Arrondissement', commune: 'Commune', ville: 'Ville'
}

let cache: { t: number, entites: Entite[], indicateurs: Indicateur[], origine: string } | null = null

export async function referentiel() {
  if (cache && Date.now() - cache.t < 60_000) return cache
  const [e, i] = await Promise.all([
    lireDonnees<Entite[]>({ instantane: 'referentiel/entites.json' }),
    lireDonnees<Indicateur[]>({ instantane: 'indicateurs/index.json' })
  ])
  if (!e.donnees) throw createError({ statusCode: 503, statusMessage: 'Référentiel indisponible' })
  cache = { t: Date.now(), entites: e.donnees, indicateurs: i.donnees ?? [], origine: e.origine }
  return cache
}

/** Région, département (et arrondissement) d'une entité, en remontant les rattachements. */
export function rattachements(entites: Map<number, Entite>, e: Entite) {
  const chaine: Partial<Record<Entite['level'], Entite>> = {}
  let p = e.parent ? entites.get(e.parent) : undefined
  for (let n = 0; p && n < 6; n++) {
    chaine[p.level] = p
    p = p.parent ? entites.get(p.parent) : undefined
  }
  return { region: chaine.region ?? null, departement: chaine.departement ?? null, ville: e.ville ? entites.get(e.ville) ?? null : null }
}

export function resume(entites: Map<number, Entite>, e: Entite) {
  const r = rattachements(entites, e)
  return {
    id: e.id, slug: e.slug, nom: e.name_current, niveau: e.level, code: e.official_code,
    region: r.region?.name_current ?? null, departement: r.departement?.name_current ?? null
  }
}
