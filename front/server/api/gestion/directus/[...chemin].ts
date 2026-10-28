// Passerelle restreinte vers l'API de l'atelier, au nom de l'utilisateur connecté.
// Seuls les appels dont l'espace de gestion a besoin passent ; les droits restent ceux du rôle Directus.
const AUTORISES: Record<string, RegExp[]> = {
  GET: [/^items\/(atelier_\w+|miroir_\w+|contenus_\w+)(\/\d+)?$/, /^flows$/, /^assets\/[0-9a-f-]{36}$/, /^(activity|users)$/],
  POST: [/^items\/(atelier_imports|atelier_correspondances|atelier_indicateurs|contenus_\w+)$/, /^flows\/trigger\/[0-9a-f-]{36}$/, /^files$/],
  PATCH: [/^items\/(atelier_\w+|contenus_\w+)(\/\d+)?$/]
}

export default defineEventHandler(async (event) => {
  const chemin = getRouterParam(event, 'chemin') ?? ''
  const methode = event.method
  if (!(AUTORISES[methode] ?? []).some((m) => m.test(chemin))) {
    throw createError({ statusCode: 403, statusMessage: `Appel non autorisé depuis l'espace de gestion : ${methode} ${chemin}` })
  }
  if (methode !== 'GET') {
    // Protection contre les requêtes d'un autre site (en plus des cookies SameSite=Strict)
    const origine = getHeader(event, 'origin')
    if (origine && new URL(origine).host !== getRequestHost(event, { xForwardedHost: true })) {
      throw createError({ statusCode: 403, statusMessage: 'Origine refusée' })
    }
  }
  const query = getQuery(event)
  let body: any
  const headers: Record<string, string> = {}
  if (methode !== 'GET') {
    if (chemin === 'files') {
      body = await readRawBody(event, false)
      headers['content-type'] = getHeader(event, 'content-type') ?? 'application/octet-stream'
    } else {
      body = await readBody(event)
    }
  }
  const r = await appelAtelier(event, chemin, { method: methode, query, body, headers, binaire: chemin.startsWith('assets/') })
  setResponseStatus(event, r.status)
  if (chemin.startsWith('assets/')) {
    setHeader(event, 'content-type', r.headers.get('content-type') ?? 'application/octet-stream')
    const nom = r.headers.get('content-disposition')
    if (nom) setHeader(event, 'content-disposition', nom)
  }
  if (chemin.startsWith('assets/')) return Buffer.from(r._data as ArrayBuffer)
  return r._data ?? null
})
