<script setup lang="ts">
// Pied de page, boîte de dialogue et message bref du POC (#dlg, #toast), utilisés par les vues.
const { pret, app } = usePortail()
const version = computed(() => {
  if (!pret.value) return ''
  const m = app().D.meta
  return `Version des données ${m.version} · générée le ${new Date(m.genere).toLocaleDateString('fr-FR')}`
})
const fermer = () => (document.getElementById('dlg') as HTMLDialogElement)?.close()
</script>

<template>
  <footer>
    <div class="wrap">
      <span><b>Agence de Développement Local (ADL)</b> · ONDDL · Ministère des Collectivités territoriales, de l'Aménagement et du Développement des territoires · <NuxtLink to="/a-propos">À propos et contact</NuxtLink></span>
      <nav class="pied-liens" aria-label="Liens du pied de page"><NuxtLink to="/publications">Publications</NuxtLink><NuxtLink to="/documents">Documents et données</NuxtLink><NuxtLink to="/indicateurs">Indicateurs</NuxtLink><NuxtLink to="/a-propos">À propos et contact</NuxtLink></nav>
      <span id="foot-v">{{ version }}</span>
    </div>
  </footer>
  <dialog id="dlg"><div class="dlg-h"><h2 id="dlg-t" style="font-size:19px" /><button id="dlg-x" class="btn sm" type="button" @click="fermer">Fermer</button></div><div id="dlg-b" class="dlg-b" /></dialog>
  <div id="toast" class="toast" hidden />
</template>
