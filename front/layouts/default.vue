<script setup lang="ts">
// Gabarit du site public, repris du POC : bande, en-tête institutionnel, navigation, pied de page.
const NAV_PUB: [string, string][] = [['home', 'Accueil'], ['territoires', 'Territoires'], ['carte', 'Carte'], ['finances', 'Finances'], ['comparer', 'Comparer'], ['annuaire', 'Annuaire des maires'], ['indicateurs', 'Indicateurs'], ['publications', 'Publications'], ['documents', 'Documents']]
const route = useRoute()
const courant = computed(() => (route.path === '/' ? 'home' : route.path.split('/')[1].replace('a-propos', 'apropos')))
</script>

<template>
  <div>
    <Bande espace="pub" />
    <header class="top">
      <div class="wrap">
        <NuxtLink id="home" to="/" class="logo" aria-label="Accueil ONDDL"><b>ONDDL</b><i /><span>Observatoire national de la décentralisation et du développement local</span></NuxtLink>
        <nav id="nav" class="main" aria-label="Navigation principale">
          <NuxtLink v-for="[k, l] in NAV_PUB" :key="k" :to="cheminVue(k)" :aria-current="k === courant ? 'page' : undefined">{{ l }}</NuxtLink>
        </nav>
      </div>
    </header>
    <div id="band" />
    <main id="app" class="wrap" tabindex="-1"><slot /></main>
    <PiedDePage />
  </div>
</template>
