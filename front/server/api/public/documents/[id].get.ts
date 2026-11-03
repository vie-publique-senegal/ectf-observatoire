// Fichier d'un document publié du catalogue (pages Publications et Documents).
// Le lien enregistré par le service données (vp_lien) dépend de VP_PUBLIC_URL : vide, il devient
// « /assets/<uuid> », relatif au portail, et mène à une 404. Le portail sert donc lui-même le fichier :
// copie vie-publique (jeton de lecture), à défaut le fichier de l'atelier, à défaut l'adresse d'origine.
// Seuls les documents à l'état « publié » sont servis.
export default defineEventHandler(async (event) => {
  const cfg = useRuntimeConfig()
  const id = getRouterParam(event, 'id') ?? ''
  if (!/^\d+$/.test(id)) throw createError({ statusCode: 404, statusMessage: 'Document introuvable' })

  let d: any
  try {
    const r = await $fetch<{ data: any[] }>(`${cfg.atelierUrl}/items/contenus_documents`, {
      headers: { Authorization: `Bearer ${cfg.atelierToken}` }, timeout: 5000,
      query: { 'filter[id][_eq]': id, 'filter[etat][_eq]': 'publie', limit: 1,
        fields: 'id,titre,vp_fichier,vp_lien,url_externe,fichier.id,fichier.filename_download,fichier.type' }
    })
    d = r.data?.[0]
  } catch (e: any) {
    console.error('document', id, ': catalogue indisponible :', e?.message)
    throw createError({ statusCode: 503, statusMessage: 'Catalogue des documents momentanément indisponible' })
  }
  if (!d) throw createError({ statusCode: 404, statusMessage: 'Document introuvable ou non publié' })

  const nom = (d.fichier?.filename_download || `${d.titre || 'document'}.pdf`).replace(/["\\\r\n]/g, '')
  const servir = async (url: string, jeton?: string) => {
    if (!url || !jeton) return false
    try {
      const r = await fetch(url, { headers: { Authorization: `Bearer ${jeton}` }, signal: AbortSignal.timeout(20000) })
      if (!r.ok || !r.body) { console.warn('document', id, ':', url, '→', r.status); return false }
      setHeader(event, 'content-type', r.headers.get('content-type') || d.fichier?.type || 'application/octet-stream')
      const taille = r.headers.get('content-length'); if (taille) setHeader(event, 'content-length', taille)
      setHeader(event, 'content-disposition', `${getQuery(event).download != null ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(nom)}`)
      setHeader(event, 'cache-control', 'public, max-age=3600')
      await sendStream(event, r.body as any)
      return true
    } catch (e: any) { console.warn('document', id, ':', url, '→', e?.message); return false }
  }

  const vp = String(cfg.vpApiUrl || '').replace(/\/$/, ''), atelier = String(cfg.atelierUrl || '').replace(/\/$/, '')
  if (d.vp_fichier && await servir(`${vp}/assets/${d.vp_fichier}`, cfg.vpReadToken)) return
  if (d.fichier?.id && await servir(`${atelier}/assets/${d.fichier.id}`, cfg.atelierToken)) return
  const ailleurs = [d.vp_lien, d.url_externe].find((u) => typeof u === 'string' && /^https?:\/\//.test(u))
  if (ailleurs) return sendRedirect(event, ailleurs, 302)
  throw createError({ statusCode: 404, statusMessage: 'Fichier du document indisponible' })
})
