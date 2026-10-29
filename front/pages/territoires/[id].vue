<script setup lang="ts">
// Fiche d'une collectivité (vue « fiche » du POC) ; l'onglet est dans l'URL (?onglet=finances).
const route = useRoute()
const { pret, app } = usePortail()
const etat = computed(() => ({ tid: String(route.params.id), tab: String(route.query.onglet || 'synthese') }))
useHead({ title: computed(() => (pret.value && app().TI[etat.value.tid] ? `${app().TI[etat.value.tid].n} · ONDDL` : 'Collectivité · ONDDL')) })
// Barre d'actions fixée en bas d'écran sur mobile (classe du POC)
onMounted(() => document.body.classList.add('has-bar'))
onBeforeUnmount(() => document.body.classList.remove('has-bar'))
</script>

<template>
  <PortailVue vue="fiche" :etat="etat" />
</template>
