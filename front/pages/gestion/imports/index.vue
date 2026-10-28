<script setup lang="ts">
// Imports et contrôles (vue « imports » du POC) : dépôt d'un fichier, puis rapport de contrôle
// d'un fichier analysé (anomalies par règle, ligne par ligne).
definePageMeta({ layout: 'gestion', middleware: 'gestion' })
useHead({ title: 'Imports et contrôles · Espace gestion ONDDL' })
const route = useRoute()
const router = useRouter()
const { api } = useGestion()
const imports = ref<any[]>([])
const regions = ref<any[]>([])
const documents = ref<any[]>([])
const erreur = ref('')
const sel = ref<string>((route.query.import as string) ?? '')
const anomalies = ref<any[]>([])
const total = ref(0)
const LIMITE = 200

async function charger() {
  imports.value = await api('items/atelier_imports', { query: {
    fields: 'id,theme,statut,source_edition,region.name_current,date_created,lignes_lues,lignes_ecrites,anomalies_bloquantes,rapport,fichier.filename_download',
    sort: '-id', limit: 200 } })
}
onMounted(async () => {
  try {
    regions.value = await api('items/miroir_entites', { query: { fields: 'id,name_current', 'filter[level][_eq]': 'region', sort: 'name_current', limit: -1 } })
    documents.value = await api('items/contenus_documents', { query: { fields: 'id,titre,etat,region', 'filter[etat][_neq]': 'archive', sort: 'titre', limit: -1 } })
    await charger()
    if (!sel.value && imports.value.length) sel.value = String(imports.value[0].id)
    else await chargerRapport()
  } catch (e: any) { erreur.value = e.message }
})
const imp = computed(() => imports.value.find((i) => String(i.id) === sel.value) ?? null)
const nbAnomalies = (i: any) => Object.values<number>(i?.rapport?.anomalies ?? {}).reduce((a, b) => a + b, 0)
const types = computed(() => Object.entries<number>(imp.value?.rapport?.anomalies ?? {})
  .map(([k, v]) => { const [gravite, code] = k.split(':'); return { gravite, code, v } }).sort((a, b) => b.v - a.v))
async function chargerRapport() {
  anomalies.value = []
  if (!sel.value) return
  const r = await $fetch<any>('/api/gestion/directus/items/atelier_anomalies', { query: {
    fields: 'id,ligne_source,gravite,code,message,statut', 'filter[import][_eq]': sel.value, sort: '-gravite,ligne_source,id', limit: LIMITE, meta: 'filter_count' } })
  anomalies.value = r.data
  total.value = r.meta?.filter_count ?? r.data.length
}
watch(sel, (v) => { router.replace({ query: v ? { import: v } : {} }); chargerRapport() })

// Dépôt : téléversement dans l'atelier, puis création de l'import (le flow lance le traitement)
const depot = reactive({ fichier: null as File | null, theme: 'finances', region: '', document: '', source_edition: '' })
// Documents proposés : ceux de la région choisie d'abord
const documentsTries = computed(() => [...documents.value].sort((a, b) =>
  Number(String(b.region) === String(depot.region)) - Number(String(a.region) === String(depot.region)) || a.titre.localeCompare(b.titre, 'fr')))
watch(() => depot.document, (id) => { const d = documents.value.find((x) => String(x.id) === String(id)); if (d && !depot.source_edition) depot.source_edition = d.titre })
const envoi = ref(false)
const messageDepot = ref('')
async function deposer() {
  messageDepot.value = ''
  if (!depot.fichier) { messageDepot.value = 'Choisir un fichier.'; return }
  envoi.value = true
  try {
    const form = new FormData()
    form.append('file', depot.fichier, depot.fichier.name)
    const f = await $fetch<{ data: { id: string } }>('/api/gestion/directus/files', { method: 'POST', body: form })
    const i = await api<{ id: number }>('items/atelier_imports', { method: 'POST', body: {
      fichier: f.data.id, theme: depot.theme, region: Number(depot.region), document: Number(depot.document), source_edition: depot.source_edition } })
    await navigateTo(`/gestion/imports/${i.id}`)
  } catch (e: any) {
    messageDepot.value = e?.data?.errors?.[0]?.message ?? e.message
  } finally { envoi.value = false }
}
</script>

<template>
  <div class="stack l">
    <div class="stack"><h1>Imports et contrôles</h1><p class="muted">Import XLSX au gabarit de chaque thème. Le rapport liste chaque cellule rejetée ou normalisée, ligne par ligne. Les lignes arrivent en brouillon avec leurs anomalies ; elles suivent ensuite le circuit de validation.</p></div>
    <p v-if="erreur" class="notice warn">{{ erreur }}</p>

    <form class="card stack" style="border-style:dashed;align-items:flex-start" @submit.prevent="deposer">
      <h3>Déposer un fichier</h3>
      <p class="small muted">Modèles : finances (synthèse FL, prévu / exécuté par chapitre), gouvernance (synthèse GL), indicateurs (<a href="/gabarit-indicateurs.xlsx">gabarit de valeurs</a>). Le traitement (rattachement des collectivités, contrôles) démarre dès le dépôt.</p>
      <div class="grid g3" style="width:100%">
        <label class="field">Fichier Excel (.xlsx, .xlsb)<input type="file" accept=".xlsx,.xlsb" required @change="depot.fichier = ($event.target as HTMLInputElement).files?.[0] ?? null"></label>
        <label class="field">Thème<select v-model="depot.theme"><option value="finances">Finances (synthèse FL)</option><option value="gouvernance">Gouvernance (synthèse GL)</option><option value="indicateurs">Indicateurs (gabarit de valeurs)</option></select></label>
        <label class="field">Région<select v-model="depot.region" required><option value="" disabled>Choisir…</option><option v-for="r in regions" :key="r.id" :value="r.id">{{ r.name_current }}</option></select></label>
        <label class="field">Document source<small>catalogue de l'Observatoire · <NuxtLink to="/gestion/documents">ajouter un document</NuxtLink></small><select v-model="depot.document" required><option value="" disabled>Choisir…</option><option v-for="d in documentsTries" :key="d.id" :value="d.id">{{ d.titre }}{{ d.etat === 'brouillon' ? ' (brouillon)' : '' }}</option></select></label>
        <label class="field" style="grid-column:span 2">Libellé de la source<small>ex. « Synthèse des finances locales 2019-2024 – ARD Kolda »</small><input v-model="depot.source_edition" type="text" required></label>
      </div>
      <p v-if="messageDepot" class="err small" role="alert">{{ messageDepot }}</p>
      <div class="row" style="width:100%;justify-content:space-between">
        <button class="btn pri" type="submit" :disabled="envoi">{{ envoi ? 'Dépôt…' : 'Déposer et lancer le traitement' }}</button>
        <span class="row small"><NuxtLink to="/gestion/indicateurs">Catalogue des indicateurs</NuxtLink><NuxtLink to="/gestion/envois">Journal des envois</NuxtLink></span>
      </div>
      <label class="field" style="min-width:min(100%,520px)">Fichier analysé
        <select v-model="sel"><option value="">Choisir…</option><option v-for="i in imports" :key="i.id" :value="String(i.id)">#{{ i.id }} · {{ i.fichier?.filename_download ?? THEMES[i.theme]?.libelle }} · {{ nb(nbAnomalies(i)) }} anomalies</option></select>
      </label>
    </form>

    <div v-if="imp" class="card stack">
      <div class="row" style="justify-content:space-between">
        <h2>{{ imp.fichier?.filename_download ?? `Import #${imp.id}` }}</h2>
        <span v-if="imp.statut === 'erreur'" class="badge b-danger"><Ic n="alert" />Fichier illisible</span>
        <span v-else-if="imp.anomalies_bloquantes" class="badge b-danger"><Ic n="alert" />{{ nb(imp.anomalies_bloquantes) }} ligne(s) bloquée(s) jusqu’à correction</span>
        <span v-else class="badge b-a_verifier"><Ic n="alert" />Import accepté avec normalisations</span>
      </div>
      <p class="small muted">#{{ imp.id }} · {{ THEMES[imp.theme]?.libelle }} · {{ imp.region?.name_current }} · {{ imp.source_edition }} · {{ nb(imp.lignes_lues) }} lignes lues, {{ nb(imp.lignes_ecrites) }} écrites ·
        <span class="badge" :class="STATUTS_IMPORT[imp.statut]?.badge">{{ STATUTS_IMPORT[imp.statut]?.libelle ?? imp.statut }}</span></p>
      <div class="row"><span v-for="t in types" :key="t.gravite + t.code" class="badge" :class="t.gravite === 'bloquante' ? 'b-danger' : 'b-a_verifier'">{{ libelleCode(t.code) }} : {{ nb(t.v) }}</span></div>
      <div class="tbl" style="max-height:520px;overflow:auto"><table>
        <thead><tr><th class="n">Ligne</th><th>Gravité</th><th>Règle</th><th>Détail</th><th>Statut</th></tr></thead>
        <tbody>
          <tr v-for="a in anomalies" :key="a.id" :style="a.gravite === 'bloquante' ? 'background:var(--danger-soft)' : ''">
            <td class="n mono">{{ a.ligne_source ?? '' }}</td><td class="small">{{ a.gravite === 'bloquante' ? 'Bloquante' : 'Alerte' }}</td>
            <td class="small"><b>{{ libelleCode(a.code) }}</b></td><td class="small">{{ a.message }}</td>
            <td class="small">{{ a.statut === 'ouverte' ? 'Ouverte' : a.statut === 'ignoree' ? 'Justifiée' : 'Corrigée' }}</td>
          </tr>
          <tr v-if="!anomalies.length"><td colspan="5" class="muted">Aucune anomalie : toutes les cellules ont été lues sans normalisation.</td></tr>
        </tbody>
      </table></div>
      <p class="cap">{{ anomalies.length }} lignes affichées sur {{ nb(total) }}. Règles : valeur non numérique rejetée, montant texte normalisé, doublon bloquant (territoire, indicateur, période, version). Une anomalie bloquante garde sa ligne en brouillon.</p>
      <div class="row">
        <NuxtLink :to="`/gestion/imports/${imp.id}`" class="btn pri">Lignes et circuit de l'import <Ic n="arrow" /></NuxtLink>
        <NuxtLink :to="`/gestion/alertes?import=${imp.id}`" class="btn">Traiter les alertes</NuxtLink>
      </div>
    </div>
  </div>
</template>
