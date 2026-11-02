// Portail public : une seule instance des vues du portail (utils/portail.js) pour toute la session,
// créée au premier chargement du jeu de données /api/public/portail. Le site est rendu côté
// navigateur, comme le POC (ssr: false dans nuxt.config.ts).
import type { Router } from 'vue-router'
import { creerPortail } from '~/utils/portail.js'

let instance: any = null
let chargement: Promise<void> | null = null
let routeur: Router | null = null
const pret = ref(false)
const tick = ref(0)
const erreur = ref<string | null>(null)

/** Chemin de chaque vue du POC. */
export function cheminVue(vue: string, S: any = {}) {
  switch (vue) {
    case 'home': return '/'
    case 'apropos': return '/a-propos'
    case 'fiche': return `/territoires/${S.tid}` + (S.tab && S.tab !== 'synthese' ? `?onglet=${S.tab}` : '')
    default: return `/${vue}`
  }
}

const H = {
  aller(vue: string) { routeur?.push(cheminVue(vue, instance?.S)) },
  rendre() { tick.value++ },
  envoyer: (chemin: string, corps: any) => $fetch(chemin, { method: 'POST', body: corps }),
  onglet(t: string) {
    const r = routeur?.currentRoute.value
    if (r) routeur!.replace({ path: r.path, query: { ...r.query, onglet: t === 'synthese' ? undefined : t } })
  }
}

export function usePortail() {
  routeur ??= useRouter()
  if (!instance && !chargement && import.meta.client) {
    chargement = $fetch<any>('/api/public/portail')
      .then((D) => { instance = creerPortail(D, H); pret.value = true })
      .catch((e) => { erreur.value = e?.data?.statusMessage || e?.message || 'Données indisponibles'; chargement = null })
  }
  return { pret, tick, erreur, app: () => instance }
}
