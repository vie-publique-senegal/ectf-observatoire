<script setup lang="ts">
// Gabarit du site public : bande, en-tête institutionnel, navigation, pied de page.
// Navigation : six rubriques de consultation sur une ligne, les ressources (publications, documents,
// à propos) regroupées dans un menu ; sous 900 px, un bouton « Menu » ouvre la liste complète.
// Le logo ramène à l'accueil.
const NAV_PUB: [string, string][] = [['territoires', 'Territoires'], ['carte', 'Carte'], ['finances', 'Finances'], ['comparer', 'Comparer'], ['annuaire', 'Maires'], ['indicateurs', 'Indicateurs']]
const NAV_RES: [string, string, string][] = [
  ['publications', 'Publications', 'Rapports de l’Observatoire et synthèses des ARD'],
  ['documents', 'Documents et données', 'Catalogue complet, jeux de données, citations'],
  ['apropos', 'À propos et contact', 'Qui publie ce site, comment le joindre'],
]
const route = useRoute()
const courant = computed(() => (route.path === '/' ? 'home' : route.path.split('/')[1].replace('a-propos', 'apropos')))
const dansRessources = computed(() => NAV_RES.some(([k]) => k === courant.value))

const ressources = ref(false)
const mobile = ref(false)
const boutonRes = ref<HTMLElement | null>(null)
const menuRes = ref<HTMLElement | null>(null)
watch(() => route.fullPath, () => { ressources.value = false; mobile.value = false })

function horsMenu(e: MouseEvent) {
  const t = e.target as Node
  if (ressources.value && !menuRes.value?.contains(t) && !boutonRes.value?.contains(t)) ressources.value = false
}
function echap(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  if (ressources.value) { ressources.value = false; boutonRes.value?.focus() }
  mobile.value = false
}
onMounted(() => { document.addEventListener('click', horsMenu); document.addEventListener('keydown', echap) })
onBeforeUnmount(() => { document.removeEventListener('click', horsMenu); document.removeEventListener('keydown', echap) })
</script>

<template>
  <div>
    <a class="evitement" href="#app">Aller au contenu</a>
    <Bande espace="pub" />
    <div class="tricolore" aria-hidden="true"><i /><i /><i /></div>
    <header class="top">
      <div class="wrap">
        <NuxtLink id="home" to="/" class="logo" aria-label="Accueil ONDDL"><b>ONDDL</b><i /><span>Observatoire national de la décentralisation et du développement local</span></NuxtLink>
        <nav id="nav" class="main nav-pub" aria-label="Navigation principale">
          <NuxtLink v-for="[k, l] in NAV_PUB" :key="k" :to="cheminVue(k)" :aria-current="k === courant ? 'page' : undefined">{{ l }}</NuxtLink>
          <div class="nav-res">
            <button ref="boutonRes" type="button" class="nav-res-btn" :class="{ actif: dansRessources }" aria-haspopup="true" :aria-expanded="ressources" aria-controls="menu-ressources" @click="ressources = !ressources">
              Ressources
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
            </button>
            <div v-show="ressources" id="menu-ressources" ref="menuRes" class="nav-res-menu">
              <NuxtLink v-for="[k, l, d] in NAV_RES" :key="k" :to="cheminVue(k)" :aria-current="k === courant ? 'page' : undefined">
                <b>{{ l }}</b><span>{{ d }}</span>
              </NuxtLink>
            </div>
          </div>
        </nav>
        <button type="button" class="btn sm nav-burger" :aria-expanded="mobile" aria-controls="nav-mobile" @click="mobile = !mobile">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path v-if="!mobile" d="M4 7h16M4 12h16M4 17h16" /><path v-else d="M6 6l12 12M18 6L6 18" /></svg>
          Menu
        </button>
      </div>
      <nav v-show="mobile" id="nav-mobile" class="nav-mobile" aria-label="Navigation principale">
        <div class="wrap">
          <NuxtLink to="/" :aria-current="courant === 'home' ? 'page' : undefined">Accueil</NuxtLink>
          <NuxtLink v-for="[k, l] in NAV_PUB" :key="k" :to="cheminVue(k)" :aria-current="k === courant ? 'page' : undefined">{{ l }}</NuxtLink>
          <span class="nav-mobile-sep">Ressources</span>
          <NuxtLink v-for="[k, l] in NAV_RES" :key="k" :to="cheminVue(k)" :aria-current="k === courant ? 'page' : undefined">{{ l }}</NuxtLink>
        </div>
      </nav>
    </header>
    <div id="band" />
    <main id="app" class="wrap" tabindex="-1"><slot /></main>
    <PiedDePage />
  </div>
</template>
