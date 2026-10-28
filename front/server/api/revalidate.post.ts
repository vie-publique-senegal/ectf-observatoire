// Appelé par le Flow de l'atelier après régénération des instantanés.
export default defineEventHandler(async (event) => {
  const { revalidateSecret } = useRuntimeConfig()
  if (getHeader(event, 'x-revalidate-secret') !== revalidateSecret) {
    throw createError({ statusCode: 401, statusMessage: 'secret invalide' })
  }
  const stockage = useStorage('cache')
  const cles = await stockage.getKeys('nitro:routes')
  await Promise.all(cles.map((k) => stockage.removeItem(k)))
  return { purge: cles.length }
})
