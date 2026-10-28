<script setup lang="ts">
definePageMeta({ layout: 'gestion', middleware: 'gestion' })
useHead({ title: 'Envois · Espace gestion ONDDL' })
const { api } = useGestion()
const envois = ref<any[]>([])
const erreur = ref('')
onMounted(async () => {
  try {
    envois.value = await api('items/atelier_envois', { query: { fields: 'id,import.id,import.theme,import.region.name_current,collection_cible,statut,lignes,creees,mises_a_jour,inchangees,archivees,erreurs,rapport,date_created', sort: '-id', limit: 200 } })
  } catch (e: any) { erreur.value = e.message }
})
</script>

<template>
  <div class="stack l">
    <div class="stack">
      <h1>Journal des envois</h1>
      <p class="muted">Chaque clic sur « Envoyer à vie-publique » ou « Envoyer le catalogue » laisse une trace : ce qui a été créé, mis à jour, laissé tel quel ou archivé dans vie-publique, et les erreurs.</p>
    </div>
    <p v-if="erreur" class="notice warn">{{ erreur }}</p>
    <div class="tbl">
      <table>
        <thead><tr><th>Envoi</th><th>Import</th><th>Collection</th><th>Résultat</th><th class="n">Lignes</th><th class="n">Créées</th><th class="n">Mises à jour</th><th class="n">Inchangées</th><th class="n">Archivées</th><th>Détail</th></tr></thead>
        <tbody>
          <tr v-for="e in envois" :key="e.id">
            <td class="nowrap"><b>#{{ e.id }}</b><div class="cap">{{ dateHeure(e.date_created) }}</div></td>
            <td><NuxtLink v-if="e.import" :to="`/gestion/imports/${e.import.id}`">#{{ e.import.id }} {{ THEMES[e.import.theme]?.libelle }}</NuxtLink><span v-else class="muted">catalogue</span><div class="cap">{{ e.import?.region?.name_current }}</div></td>
            <td class="mono small">{{ e.collection_cible }}</td>
            <td><span class="badge" :class="STATUTS_ENVOI[e.statut]?.badge">{{ STATUTS_ENVOI[e.statut]?.libelle }}</span></td>
            <td class="n">{{ nb(e.lignes) }}</td><td class="n">{{ nb(e.creees) }}</td><td class="n">{{ nb(e.mises_a_jour) }}</td><td class="n">{{ nb(e.inchangees) }}</td><td class="n">{{ nb(e.archivees) }}</td>
            <td class="small" style="max-width:360px">{{ e.erreurs?.[0]?.message ?? (e.rapport?.duree_s != null ? `${e.rapport.duree_s} s` : '') }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
