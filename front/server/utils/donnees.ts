// Chaîne de lecture de l'Observatoire :
//   1. instantané statique (origine « fichiers » côté serveur, CDN côté navigateur)
//   2. API vie-publique (lecture directe)  -> requêtes hors instantanés
//   3. atelier Directus (secours)          -> si vie-publique ne répond pas
interface Source {
  instantane?: string                                   // ex. 'ct/123.json'
  collection?: string                                    // ex. 'obs_indicator_values'
  query?: Record<string, string | number>
}

export interface Lecture<T> {
  donnees: T | null
  origine: 'instantane' | 'vie-publique' | 'atelier' | 'indisponible'
  erreurs: string[]                                      // raison de chaque source écartée
}

const raison = (e: any) => `${e?.response?.status ?? ''} ${e?.message ?? e}`.trim()

export async function lireDonnees<T>(source: Source): Promise<Lecture<T>> {
  const cfg = useRuntimeConfig()
  const erreurs: string[] = []

  if (source.instantane) {
    const url = `${cfg.dataInternalUrl || cfg.public.dataUrl}/instantanes/${source.instantane}`
    try {
      const donnees = await $fetch<T>(url, { timeout: 2000, responseType: 'json' })
      return { donnees, origine: 'instantane', erreurs }
    } catch (e) { erreurs.push(`instantané ${url} : ${raison(e)}`) }
  }

  if (source.collection) {
    try {
      const r = await $fetch<{ data: T }>(`${cfg.vpApiUrl}/items/${source.collection}`, {
        query: source.query,
        headers: { Authorization: `Bearer ${cfg.vpReadToken}` },
        timeout: Number(cfg.vpTimeoutMs)
      })
      return { donnees: r.data, origine: 'vie-publique', erreurs }
    } catch (e) { erreurs.push(`vie-publique ${source.collection} : ${raison(e)}`) }

    // Secours : l'atelier détient les mêmes données validées (état « valide »), avec les mêmes noms
    // de champs. Exception : `indicator` y pointe vers atelier_indicateurs, dont les identifiants
    // diffèrent de obs_indicators : filtrer les indicateurs par code (filter[indicator][code][_eq]=IND-02),
    // ce qui marche des deux côtés.
    const atelier: Record<string, string> = {
      obs_indicator_values: 'atelier_lignes_valeurs',
      obs_finances: 'atelier_lignes_finances',
      obs_governance: 'atelier_lignes_gouvernance'
    }
    const cible = atelier[source.collection]
    if (cible) {
      try {
        const r = await $fetch<{ data: T }>(`${cfg.atelierUrl}/items/${cible}`, {
          query: { ...source.query, 'filter[etat][_eq]': 'valide' },
          headers: { Authorization: `Bearer ${cfg.atelierToken}` },
          timeout: 3000
        })
        return { donnees: r.data, origine: 'atelier', erreurs }
      } catch (e) { erreurs.push(`atelier ${cible} : ${raison(e)}`) }
    }
  }

  return { donnees: null, origine: 'indisponible', erreurs }
}
