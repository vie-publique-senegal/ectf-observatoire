<script setup lang="ts">
// Gabarit de l'espace gestion, repris du POC : même en-tête, navigation du back-office et bande
// « Espace gestion » (compte nominatif et rôle réels, au lieu du sélecteur de rôle de démonstration).
const NAV_BO: [string, string, string][] = [['tableau', 'Tableau de bord', '/gestion'], ['imports', 'Imports', '/gestion/imports'], ['saisie', 'Saisie', '/gestion/saisie'], ['circuit', 'Validation', '/gestion/validation'], ['controles', 'Alertes', '/gestion/alertes'], ['signalements', 'Signalements', '/gestion/signalements'], ['documents', 'Documents', '/gestion/documents'], ['journal', 'Journal', '/gestion/journal']]
const { moi } = useGestion()
const route = useRoute()
const atelier = useRuntimeConfig().public.atelierAdminUrl
const courant = computed(() => NAV_BO.find(([, , c]) => c !== '/gestion' && route.path.startsWith(c))?.[0] ?? (route.path === '/gestion' ? 'tableau' : ''))
const ouverts = useState<number>('signalements-ouverts', () => 0)
async function deconnexion() {
  await $fetch('/api/gestion/deconnexion', { method: 'POST' })
  moi.value = null
  await navigateTo('/gestion/connexion')
}
</script>

<template>
  <div class="bo">
    <Bande espace="bo" />
    <header class="top">
      <div class="wrap">
        <NuxtLink id="home" to="/" class="logo" aria-label="Accueil ONDDL"><b>ONDDL</b><i /><span>Observatoire national de la décentralisation et du développement local</span></NuxtLink>
        <nav v-if="moi" id="nav" class="main" aria-label="Navigation de l'espace gestion">
          <NuxtLink v-for="[k, l, c] in NAV_BO" :key="k" :to="c" :aria-current="k === courant ? 'page' : undefined">{{ l }}{{ k === 'signalements' && ouverts ? ` (${ouverts})` : '' }}</NuxtLink>
        </nav>
      </div>
    </header>
    <div id="band">
      <div class="bo-band">
        <div class="wrap">
          <svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></svg>
          <b>Espace gestion</b>
          <span class="small muted">Comptes nominatifs, droits par rôle, règle des quatre yeux.</span>
          <span style="flex:1" />
          <template v-if="moi">
            <span class="field" style="flex-direction:row;align-items:center;gap:8px">Connecté en tant que <b>{{ moi.nom }}</b><span class="badge b-controlee">{{ libelleRole(moi.role) }}</span></span>
            <a v-if="atelier" :href="atelier" class="btn sm" target="_blank" rel="noopener">Atelier Directus</a>
            <button class="btn sm" type="button" @click="deconnexion">Déconnexion</button>
          </template>
        </div>
      </div>
    </div>
    <main id="app" class="wrap" tabindex="-1"><slot /></main>
    <PiedDePage />
  </div>
</template>
