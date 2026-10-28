// Données du site public au format du POC (voir server/utils/poc.ts).
export default defineEventHandler(async (event) => {
  const { D, etag } = await donneesPoc()
  setHeader(event, 'ETag', etag)
  setHeader(event, 'Cache-Control', 'public, max-age=120, stale-while-revalidate=600')
  if (getHeader(event, 'if-none-match') === etag) { setResponseStatus(event, 304); return '' }
  return D
})
