export default defineEventHandler(async (event) => {
  const jeton = getCookie(event, 'onddl_gestion_renouvellement')
  if (jeton) {
    await $fetch(`${useRuntimeConfig().atelierUrl}/auth/logout`, { method: 'POST', body: { refresh_token: jeton, mode: 'json' } }).catch(() => null)
  }
  fermerSession(event)
  return { ok: true }
})
