/**
 * Configuration Directus des scripts vie-publique.
 *
 * Même convention que les scripts de ref-geo : CMS_API_URL / CMS_API_KEY.
 * À défaut, VP_API_URL / VP_ADMIN_TOKEN (noms de .env.local de l'Observatoire).
 * Une variable déjà présente dans le shell reste prioritaire.
 *
 * Lancement : node --env-file=.env.local vie-publique/<script>.mjs
 */
export function configDirectus({ cible = 'CMS' } = {}) {
  const url =
    process.env[`${cible}_API_URL`] ??
    (cible === 'CMS' ? process.env.VP_API_URL : undefined)
  const token =
    process.env[`${cible}_API_KEY`] ??
    (cible === 'CMS' ? process.env.VP_ADMIN_TOKEN : undefined)
  if (!url || !token) {
    throw new Error(
      `Configuration manquante : ${cible}_API_URL et ${cible}_API_KEY ` +
        (cible === 'CMS' ? '(ou VP_API_URL et VP_ADMIN_TOKEN) ' : '') +
        'dans .env.local.',
    )
  }
  return { url: url.replace(/\/+$/, ''), token }
}

/**
 * Instance visée par --cible : `local` (faux vie-publique OrbStack, LOCAL_API_URL /
 * LOCAL_API_KEY) ou `test` (instance de test vie-publique, CMS_API_URL / CMS_API_KEY).
 */
export function cible(o, defaut = 'local') {
  const nom = o.cible ?? defaut
  if (nom === 'local') return { nom, ...configDirectus({ cible: 'LOCAL' }) }
  if (nom === 'test') return { nom, ...configDirectus({ cible: 'CMS' }) }
  throw new Error(`--cible=${nom} inconnue (local | test)`)
}
