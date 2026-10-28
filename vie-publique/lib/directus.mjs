/**
 * Client Directus minimal des scripts vie-publique de l'Observatoire.
 * Même style que ref-geo (fetch natif, erreurs explicites, lecture paginée, écriture par lots),
 * plus les appels de schéma (collections, champs, relations).
 */
const LOT = 100

export class Directus {
  constructor({ url, token }, nom = 'directus') {
    this.url = url.replace(/\/+$/, '')
    this.token = token
    this.nom = nom
  }

  async requete(chemin, options = {}) {
    const r = await fetch(`${this.url}${chemin}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
        ...(options.headers ?? {}),
      },
    })
    if (!r.ok) {
      const e = new Error(
        `[${this.nom}] ${options.method ?? 'GET'} ${chemin} → ${r.status} ${(await r.text()).slice(0, 500)}`,
      )
      e.status = r.status
      throw e
    }
    if (r.status === 204) return null
    return (await r.json()).data
  }

  /** Lit une collection entière, page par page. `filtre` : chaîne de requête déjà encodée. */
  async lireTout(collection, champs = ['*'], filtre = '') {
    const items = []
    for (let page = 1; ; page++) {
      const lot = await this.requete(
        `/items/${collection}?limit=500&page=${page}&fields=${champs.join(',')}&sort=id${filtre}`,
      )
      items.push(...lot)
      if (lot.length < 500) return items
    }
  }

  async creer(collection, lignes) {
    for (let i = 0; i < lignes.length; i += LOT) {
      await this.requete(`/items/${collection}`, {
        method: 'POST',
        body: JSON.stringify(lignes.slice(i, i + LOT)),
      })
    }
  }

  async modifier(collection, id, donnees) {
    await this.requete(`/items/${collection}/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(donnees),
    })
  }

  // --- schéma ---------------------------------------------------------------

  async collections() {
    return this.requete('/collections')
  }

  async champs(collection) {
    try {
      return await this.requete(`/fields/${collection}`)
    } catch (e) {
      if (e.status === 403 || e.status === 404) return []
      throw e
    }
  }

  async relations() {
    return this.requete('/relations')
  }

  async creerCollection(definition) {
    return this.requete('/collections', { method: 'POST', body: JSON.stringify(definition) })
  }

  async creerChamp(collection, champ) {
    return this.requete(`/fields/${collection}`, { method: 'POST', body: JSON.stringify(champ) })
  }

  async creerRelation(relation) {
    return this.requete('/relations', { method: 'POST', body: JSON.stringify(relation) })
  }
}

export const pluriel = (n, singulier, plur = singulier + 's') => `${n} ${n > 1 ? plur : singulier}`
export const duree = (debut) => `${((Date.now() - debut) / 1000).toFixed(1)} s`

/** Options communes : simulation par défaut, --update pour écrire. */
export function options(argv = process.argv.slice(2)) {
  const o = { update: false }
  for (const a of argv) {
    if (a === '--update') o.update = true
    else if (a === '--dry-run') o.update = false
    else if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=')
      o[k] = v ?? true
    }
  }
  return o
}
