export default defineEventHandler(async (event) => {
  const { email, password } = await readBody<{ email?: string, password?: string }>(event)
  if (!email || !password) throw createError({ statusCode: 400, statusMessage: 'Adresse et mot de passe requis' })
  const r = await $fetch.raw<{ data: { access_token: string, refresh_token: string, expires: number } }>(
    `${useRuntimeConfig().atelierUrl}/auth/login`, { method: 'POST', body: { email, password, mode: 'json' }, ignoreResponseError: true })
  if (r.status !== 200 || !r._data?.data) throw createError({ statusCode: 401, statusMessage: 'Adresse ou mot de passe incorrect' })
  poserSession(event, r._data.data)
  return await utilisateur(event, r._data.data.access_token)
})
