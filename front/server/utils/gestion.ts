// Session de l'espace de gestion : l'utilisateur se connecte avec son compte de l'atelier Directus.
// Les jetons Directus restent côté serveur, dans des cookies httpOnly ; le navigateur ne les voit
// jamais. Chaque appel part avec le jeton de l'utilisateur : ses droits sont ceux de son rôle Directus.
import type { H3Event } from 'h3'

const ACCES = 'onddl_gestion_acces'
const RENOUVELLEMENT = 'onddl_gestion_renouvellement'

const options = (event: H3Event, maxAge: number) => ({
  httpOnly: true, sameSite: 'strict' as const, path: '/', maxAge,
  secure: getRequestProtocol(event, { xForwardedProto: true }) === 'https'
})

export function poserSession(event: H3Event, d: { access_token: string, refresh_token: string, expires: number }) {
  setCookie(event, ACCES, d.access_token, options(event, Math.max(60, Math.floor(d.expires / 1000) - 30)))
  setCookie(event, RENOUVELLEMENT, d.refresh_token, options(event, 7 * 24 * 3600))
}

export function fermerSession(event: H3Event) {
  deleteCookie(event, ACCES, { path: '/' })
  deleteCookie(event, RENOUVELLEMENT, { path: '/' })
}

async function renouveler(event: H3Event) {
  const jeton = getCookie(event, RENOUVELLEMENT)
  if (!jeton) return null
  try {
    const r = await $fetch<{ data: { access_token: string, refresh_token: string, expires: number } }>(
      `${useRuntimeConfig().atelierUrl}/auth/refresh`, { method: 'POST', body: { refresh_token: jeton, mode: 'json' } })
    poserSession(event, r.data)
    return r.data.access_token
  } catch {
    fermerSession(event)
    return null
  }
}

/** Appel à l'API de l'atelier au nom de l'utilisateur connecté ; renouvelle la session si besoin. */
export async function appelAtelier(event: H3Event, chemin: string, init: { method?: string, query?: Record<string, any>, body?: any, headers?: Record<string, string>, binaire?: boolean, jeton?: string } = {}) {
  let jeton = init.jeton || getCookie(event, ACCES) || (await renouveler(event))
  if (!jeton) throw createError({ statusCode: 401, statusMessage: 'Session expirée' })
  const url = `${useRuntimeConfig().atelierUrl}/${chemin}`
  const appel = (j: string) => $fetch.raw(url, {
    method: (init.method ?? 'GET') as any, query: init.query, body: init.body,
    headers: { ...(init.headers ?? {}), Authorization: `Bearer ${j}` }, ignoreResponseError: true,
    ...(init.binaire ? { responseType: 'arrayBuffer' as const } : {})
  })
  let r = await appel(jeton)
  if (r.status === 401) {
    jeton = await renouveler(event)
    if (!jeton) throw createError({ statusCode: 401, statusMessage: 'Session expirée' })
    r = await appel(jeton)
  }
  return r
}

export async function utilisateur(event: H3Event, jeton?: string) {
  const r = await appelAtelier(event, 'users/me', { query: { fields: 'id,first_name,last_name,email,role.name' }, jeton })
  if (r.status !== 200) throw createError({ statusCode: 401, statusMessage: 'Session expirée' })
  const u = (r._data as any).data
  return { id: u.id, nom: [u.first_name, u.last_name].filter(Boolean).join(' ') || u.email, email: u.email, role: u.role?.name ?? null }
}
