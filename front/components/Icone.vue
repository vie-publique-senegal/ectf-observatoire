<script setup lang="ts">
// Pictogrammes de la charte (traits 1,75 px, 24 × 24).
defineProps<{ nom: 'recherche' | 'info' | 'alerte' | 'telecharger' | 'cadenas' | 'fleche' | 'document' | 'retour' | 'sortie' | 'envoi' | 'calcul' }>()
const chemins: Record<string, string> = {
  recherche: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm9 16-4.35-4.35',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 8v5m0-8h.01',
  alerte: 'M12 4 2.5 20h19L12 4zm0 6v4m0 3h.01',
  telecharger: 'M12 4v11m0 0-4-4m4 4 4-4M5 19h14',
  cadenas: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z',
  fleche: 'M5 12h14m-5-5 5 5-5 5',
  document: 'M7 3h7l5 5v13H7zM14 3v5h5',
  retour: 'M19 12H5m5 5-5-5 5-5',
  sortie: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11',
  envoi: 'M4 12 20 4l-6 16-3-7-7-1z',
  calcul: 'M6 3h12v18H6zM9 7h6M9 11h1m2 0h1m2 0h0M9 15h1m2 0h1m2 0h0M9 18h6'
}
</script>

<template>
  <svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path :d="chemins[nom]" />
  </svg>
</template>
