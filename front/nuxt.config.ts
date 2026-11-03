// Front de l'Observatoire : portail public (vues reprises du POC V1, sur les données publiées) et espace de
// gestion (/gestion, comptes de l'atelier). Rendu dans le navigateur, comme le POC : le jeu de
// données /api/public/portail est chargé une fois par session.
// Les clés runtimeConfig sont alimentées par les variables NUXT_* du docker-compose.
export default defineNuxtConfig({
  compatibilityDate: '2024-11-01',
  ssr: false,
  css: ['~/assets/css/portail.css', '~/assets/css/complements.css'],
  app: {
    head: {
      htmlAttrs: { lang: 'fr' },
      title: 'Observatoire ONDDL',
      meta: [
        { name: 'viewport', content: 'width=device-width,initial-scale=1,viewport-fit=cover' },
        { name: 'description', content: "Observatoire national de la décentralisation et du développement local" }
      ],
      link: [
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Public+Sans:wght@400;500;600;700;800&family=IBM+Plex+Mono:wght@400;500&display=swap' }
      ]
    }
  },
  runtimeConfig: {
    dataInternalUrl: '',
    vpApiUrl: '',
    vpPublicUrl: '',   // adresse publique des fichiers vie-publique (liens directs des documents)
    vpReadToken: '',
    atelierUrl: '',
    atelierToken: '',
    revalidateSecret: '',
    vpTimeoutMs: 3000,
    public: {
      siteUrl: '',
      atelierAdminUrl: '',
      dataUrl: '',
      sentryDsn: '',
      environnement: 'production',
      // Éditeur du site (page À propos, pied de page) : NUXT_PUBLIC_ADL_*
      adlAdresse: 'VDN, Dakar (Sénégal)',
      adlCourriel: '',
      adlTelephone: '',
      adlSite: ''
    }
  },
  routeRules: {
    '/api/**': { cache: false },
    // Anciennes adresses du premier front
    '/collectivites': { redirect: '/territoires' },
    '/collectivites/**': { redirect: '/territoires' }
  }
})
