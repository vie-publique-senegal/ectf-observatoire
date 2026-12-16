<script setup lang="ts">
// Bande supérieure du POC : statut de la plateforme, sélecteur de charte, bascule site public / espace gestion.
defineProps<{ espace: 'pub' | 'bo' }>()
const env = useRuntimeConfig().public.environnement
const STATUTS: Record<string, [string, string]> = {
  production: ['ONDDL', 'Données publiées par l’Observatoire, validées avant publication'],
  demo: ['DÉMO', 'Communes, personnes et montants entièrement fictifs']
}
const [sigle, statut] = STATUTS[env] ?? ['BÊTA', 'Version de test sur les fichiers réels de l’ONDDL · valeurs non publiées officiellement']
</script>

<template>
  <div class="poc">
    <div class="wrap">
      <b>{{ sigle }}</b>
      <span>{{ statut }}</span>
      <span class="sp" />
      <ClientOnly><Charte /></ClientOnly>
      <!-- Bascule « Site public | Espace gestion » masquée : l'espace gestion s'ouvre par /gestion,
           le logo de l'espace gestion ramène au site public. -->
      <div v-if="false" class="mode" role="group" aria-label="Espace">
        <NuxtLink to="/" :aria-pressed="espace === 'pub'">Site public</NuxtLink>
        <NuxtLink to="/gestion" :aria-pressed="espace === 'bo'">Espace gestion</NuxtLink>
      </div>
    </div>
  </div>
</template>
