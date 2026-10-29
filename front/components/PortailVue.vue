<script setup lang="ts">
// Rend une vue publique du POC (gabarit HTML identique) et y branche ses événements.
// `etat` : état de la vue tiré de l'URL (collectivité, onglet), appliqué avant le rendu.
const props = defineProps<{ vue: string, etat?: Record<string, any> }>()
const { pret, tick, erreur, app } = usePortail()
const racine = ref<HTMLElement>()

const html = computed(() => {
  tick.value
  if (!pret.value) return ''
  const a = app()
  Object.assign(a.S, { view: props.vue }, props.etat ?? {})
  return a.vue(props.vue)
})
watch([html, racine], () => nextTick(() => { if (racine.value) app()?.bind(racine.value) }), { flush: 'post', immediate: true })
</script>

<template>
  <div v-if="erreur" class="notice warn">
    <div><strong>Données indisponibles</strong>{{ erreur }}. Réessayez dans quelques instants.</div>
  </div>
  <p v-else-if="!pret" class="chargement" aria-live="polite">Chargement des données…</p>
  <div v-else ref="racine" class="vue" v-html="html" />
</template>
