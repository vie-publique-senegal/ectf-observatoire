// Dépôt d'un signalement (« Signaler une erreur ») ou d'une proposition pour l'annuaire des maires.
// Écrit dans l'atelier avec le compte technique du front (création seule) ; traité dans
// l'espace gestion › Signalements. Limité à 10 dépôts par adresse et par quart d'heure.
const recents = new Map<string, number[]>()
const FENETRE = 15 * 60_000

const texte = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

export default defineEventHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) ?? 'inconnue'
  const maintenant = Date.now()
  const liste = (recents.get(ip) ?? []).filter((t) => maintenant - t < FENETRE)
  if (liste.length >= 10) throw createError({ statusCode: 429, statusMessage: 'Trop de signalements envoyés : réessayez dans quelques minutes' })

  const b = await readBody<any>(event)
  const type = b?.type === 'maire' ? 'maire' : b?.type === 'erreur' ? 'erreur' : null
  const message = texte(b?.message, 2000)
  const objet = texte(b?.objet, 300)
  const courriel = texte(b?.courriel, 200) || null
  const indicateur = /^[A-Z]{2,4}-\d{2}$/.test(b?.indicateur ?? '') ? b.indicateur : null
  if (!type || !message || !objet) throw createError({ statusCode: 400, statusMessage: 'Signalement incomplet' })
  if (courriel && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(courriel)) throw createError({ statusCode: 400, statusMessage: 'Adresse de courriel invalide' })

  const { entites } = await referentiel()
  const entite = entites.find((e) => e.slug === b?.collectivite)
  const proposition = type === 'maire' && b?.proposition
    ? { nom: texte(b.proposition.nom, 200), situation: texte(b.proposition.situation, 60), piece: texte(b.proposition.piece, 120) }
    : null
  if (type === 'maire' && !proposition?.nom) throw createError({ statusCode: 400, statusMessage: 'Nom proposé manquant' })

  const cfg = useRuntimeConfig()
  try {
    const r = await $fetch<{ data: { id: number } }>(`${cfg.atelierUrl}/items/atelier_signalements`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.atelierToken}` },
      query: { fields: 'id' },
      body: { type, entity: entite?.id ?? null, objet, indicateur, message, proposition, courriel },
      timeout: 5000
    })
    liste.push(maintenant); recents.set(ip, liste)
    return { numero: `SIG-${String(r.data.id).padStart(4, '0')}` }
  } catch (e: any) {
    console.error('signalement', e?.data?.errors?.[0]?.message ?? e?.message)
    throw createError({ statusCode: 503, statusMessage: 'Enregistrement impossible pour le moment, réessayez plus tard' })
  }
})
