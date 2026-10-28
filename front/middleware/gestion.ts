// Pages de l'espace de gestion : une session de l'atelier est requise.
export default defineNuxtRouteMiddleware(async (to) => {
  if (to.path === '/gestion/connexion') return
  const moi = useMoi()
  if (moi.value) return
  try {
    moi.value = (await $fetch('/api/gestion/moi')) as any
  } catch {
    return navigateTo({ path: '/gestion/connexion', query: { suite: to.fullPath } })
  }
})
