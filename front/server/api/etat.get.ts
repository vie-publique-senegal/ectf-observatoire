// Montre d'où viennent les données à l'instant : utile pour tester la bascule.
export default defineEventHandler(async () => {
  const cfg = useRuntimeConfig()
  const manifeste = await lireDonnees<{ version: string }>({ instantane: 'manifest.json' })
  const collectivites = await lireDonnees<unknown[]>({ collection: 'obs_indicator_values', query: { limit: 1 } })
  return {
    manifeste,
    lecture_directe: { origine: collectivites.origine, erreurs: collectivites.erreurs },
    configuration: {
      fichiers: cfg.dataInternalUrl || cfg.public.dataUrl,
      vie_publique: cfg.vpApiUrl,
      atelier: cfg.atelierUrl
    }
  }
})
