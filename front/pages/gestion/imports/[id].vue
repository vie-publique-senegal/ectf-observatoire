<script setup lang="ts">
definePageMeta({ layout: 'gestion', middleware: 'gestion' })
const route = useRoute()
const id = Number(route.params.id)
useHead({ title: `Import #${id} · Espace gestion ONDDL` })
const { api, tout, modifier, declencher, peutValider } = useGestion()

const imp = ref<any>(null)
const comptes = ref<Record<string, number>>({})
const bloquees = ref<Set<number>>(new Set())
const envois = ref<any[]>([])
const message = ref<{ type: 'ok' | 'err', texte: string } | null>(null)
const occupe = ref(false)
const collection = computed(() => THEMES[imp.value?.theme]?.collection)

// lignes
const filtre = reactive({ etat: '', annee: '', q: '' })
const page = ref(1)
const PAR_PAGE = 50
const lignes = ref<any[]>([])
const nbLignes = ref(0)
const selection = ref<Set<number>>(new Set())
const motif = ref('')

const CHAMPS: Record<string, string> = {
  finances: 'id,etat,motif_rejet,version,envoye_le,ligne_source,year,section,flow,nature_code,nature_label,amount_planned,amount_executed,entity.name_current',
  gouvernance: 'id,etat,motif_rejet,version,envoye_le,year,council_sessions_held,extra_indicators,entity.name_current',
  indicateurs: 'id,etat,motif_rejet,version,envoye_le,ligne_source,year,value,value_code,note,indicator.code,entity.name_current'
}

function filtreLignes(): Record<string, any> {
  const f: Record<string, any> = { 'filter[import][_eq]': id }
  if (filtre.etat) f['filter[etat][_eq]'] = filtre.etat
  if (filtre.annee) f['filter[year][_eq]'] = filtre.annee
  if (filtre.q) f['filter[entity][name_current][_icontains]'] = filtre.q
  return f
}

async function chargerLignes() {
  if (!collection.value) return
  const r = await $fetch<any>(`/api/gestion/directus/items/${collection.value}`, { query: {
    ...filtreLignes(), fields: CHAMPS[imp.value.theme], sort: 'entity.name_current,year,id', limit: PAR_PAGE, page: page.value, meta: 'filter_count' } })
  lignes.value = r.data
  nbLignes.value = r.meta?.filter_count ?? r.data.length
  selection.value = new Set()
}

async function charger() {
  imp.value = await api(`items/atelier_imports/${id}`, { query: { fields: '*,region.name_current,fichier.id,fichier.filename_download,document.titre' } })
  if (!collection.value) return
  const c = await api<any[]>(`items/${collection.value}`, { query: { 'aggregate[count]': '*', 'groupBy[]': 'etat', 'filter[import][_eq]': id } })
  comptes.value = Object.fromEntries(c.map((x) => [x.etat, Number(x.count)]))
  const a = await tout<any>('atelier_anomalies', { fields: 'ligne_id', 'filter[import][_eq]': id, 'filter[gravite][_eq]': 'bloquante', 'filter[statut][_eq]': 'ouverte', 'filter[ligne_id][_nnull]': true })
  bloquees.value = new Set(a.map((x) => x.ligne_id))
  envois.value = await api('items/atelier_envois', { query: { fields: 'id,statut,creees,mises_a_jour,inchangees,archivees,erreurs,rapport,date_created', 'filter[import][_eq]': id, sort: '-id', limit: 10 } })
  await chargerLignes()
}

let minuterie: ReturnType<typeof setInterval> | null = null
function suivre() {
  if (minuterie) return
  minuterie = setInterval(async () => {
    const s = await api<any>(`items/atelier_imports/${id}`, { query: { fields: 'statut' } })
    if (!['depose', 'en_traitement'].includes(s.statut)) { clearInterval(minuterie!); minuterie = null; await charger() }
  }, 2000)
}
onMounted(async () => {
  try { await charger(); if (['depose', 'en_traitement'].includes(imp.value.statut)) suivre() } catch (e: any) { message.value = { type: 'err', texte: e.message } }
})
onBeforeUnmount(() => { if (minuterie) clearInterval(minuterie) })
watch(() => [filtre.etat, filtre.annee], () => { page.value = 1; chargerLignes() })
let attente: ReturnType<typeof setTimeout>
watch(() => filtre.q, () => { clearTimeout(attente); attente = setTimeout(() => { page.value = 1; chargerLignes() }, 300) })
watch(page, chargerLignes)

async function action(texte: string, fn: () => Promise<string | void>) {
  occupe.value = true
  message.value = null
  try {
    const r = await fn()
    message.value = { type: 'ok', texte: r || texte }
    await charger()
  } catch (e: any) { message.value = { type: 'err', texte: e.message } } finally { occupe.value = false }
}

async function idsEtat(etat: string) {
  return (await tout<any>(collection.value!, { fields: 'id', 'filter[import][_eq]': id, 'filter[etat][_eq]': etat })).map((x) => x.id)
}
const proposerTout = () => action('', async () => {
  const ids = (await idsEtat('brouillon')).filter((i) => !bloquees.value.has(i))
  await modifier(collection.value!, ids, { etat: 'a_valider' })
  return `${nb(ids.length)} lignes proposées à la validation${bloquees.value.size ? ` ; ${nb(bloquees.value.size)} restent en brouillon (anomalie bloquante ouverte)` : ''}.`
})
const validerTout = () => action('', async () => {
  const ids = await idsEtat('a_valider')
  await modifier(collection.value!, ids, { etat: 'valide' })
  return `${nb(ids.length)} lignes validées.`
})
const relancer = () => action('Traitement relancé : le rapport se met à jour dans quelques secondes.', async () => {
  await declencher('Relancer le traitement', 'atelier_imports', [id]); imp.value.statut = 'en_traitement'; suivre()
})
const envoyer = () => {
  if (!confirm('Envoyer à vie-publique les lignes validées de cet import ? Elles y seront publiées.')) return
  action('Envoi lancé : son résultat apparaît ci-dessous et dans le journal des envois.', async () => {
    await declencher('Envoyer à vie-publique', 'atelier_imports', [id])
    await new Promise((r) => setTimeout(r, 3000))
  })
}
const selectionnes = computed(() => [...selection.value])
const surSelection = (etat: string, extra: Record<string, any> = {}, texte = '') => action(texte, async () => {
  const ids = selectionnes.value.filter((i) => !(etat === 'a_valider' && bloquees.value.has(i) && lignes.value.find((l) => l.id === i)?.etat === 'brouillon'))
  await modifier(collection.value!, ids, { etat, ...extra })
  return `${nb(ids.length)} lignes passées à « ${ETATS[etat].libelle} ».`
})
const rejeter = () => {
  if (!motif.value.trim()) { message.value = { type: 'err', texte: 'Le motif de rejet est obligatoire.' }; return }
  surSelection('rejete', { motif_rejet: motif.value.trim() })
  motif.value = ''
}
function basculer(i: number) { selection.value.has(i) ? selection.value.delete(i) : selection.value.add(i); selection.value = new Set(selection.value) }
function toutCocher(e: Event) { selection.value = (e.target as HTMLInputElement).checked ? new Set(lignes.value.map((l) => l.id)) : new Set() }
const pages = computed(() => Math.max(1, Math.ceil(nbLignes.value / PAR_PAGE)))
const etapes = computed(() => [
  ['Contrôle', imp.value && !['depose', 'en_traitement'].includes(imp.value.statut)],
  ['À valider', (comptes.value.a_valider ?? 0) > 0 || (comptes.value.valide ?? 0) > 0],
  ['Validé', (comptes.value.valide ?? 0) > 0],
  ['Envoyé', imp.value?.statut === 'envoye' || envois.value.some((e) => e.statut === 'ok')]
] as [string, boolean][])
const anomaliesRapport = computed(() => Object.entries(imp.value?.rapport?.anomalies ?? {}).sort((a: any, b: any) => b[1] - a[1]) as [string, number][])
</script>

<template>
  <div v-if="imp" class="stack l">
    <nav class="crumbs"><NuxtLink to="/gestion/imports">Imports</NuxtLink><span>›</span><NuxtLink :to="`/gestion/imports?import=${id}`">Rapport</NuxtLink><span>›</span><span>#{{ imp.id }}</span></nav>
    <div class="row" style="justify-content:space-between;align-items:flex-start">
      <div class="stack" style="gap:6px">
        <h1>Import #{{ imp.id }} · {{ THEMES[imp.theme]?.libelle }} · {{ imp.region?.name_current }}</h1>
        <p class="small muted">{{ imp.source_edition }} · source : <NuxtLink to="/gestion/documents">{{ imp.document?.titre ?? `document vie-publique ${imp.source_document}` }}</NuxtLink> · déposé le {{ dateHeure(imp.date_created) }}
          <template v-if="imp.fichier"> · <a :href="`/api/gestion/directus/assets/${imp.fichier.id}?download`">{{ imp.fichier.filename_download }}</a></template></p>
      </div>
      <span class="badge" :class="STATUTS_IMPORT[imp.statut]?.badge" style="font-size:14px;padding:6px 12px">{{ STATUTS_IMPORT[imp.statut]?.libelle ?? imp.statut }}</span>
    </div>

    <div class="steps" aria-label="Avancement">
      <span v-for="([n, fait], i) in etapes" :key="n" :class="{ done: fait, on: fait && !etapes[i + 1]?.[1] }">{{ i + 1 }}. {{ n }}</span>
    </div>

    <p v-if="message" class="notice" :class="message.type === 'ok' ? 'explain' : 'warn'" role="status">{{ message.texte }}</p>
    <p v-if="['depose', 'en_traitement'].includes(imp.statut)" class="notice info"><Icone nom="info" /> Traitement en cours… la page se met à jour toute seule.</p>
    <p v-if="imp.statut === 'erreur'" class="notice warn"><Icone nom="alerte" /><span><strong>Le fichier n'a pas pu être traité</strong>{{ imp.rapport?.erreur }}</span></p>

    <div class="grid g4">
      <div v-for="(e, k) in ETATS" :key="k" class="kpi"><span class="fig">{{ nb(comptes[k] ?? 0) }}</span><span class="lbl">{{ e.libelle }}</span></div>
    </div>

    <div class="actionbar">
      <button class="btn" type="button" :disabled="occupe" @click="relancer"><Icone nom="retour" />Relancer le traitement</button>
      <button class="btn" type="button" :disabled="occupe || !comptes.brouillon" @click="proposerTout">Proposer tout le brouillon à la validation</button>
      <template v-if="peutValider">
        <button class="btn" type="button" :disabled="occupe || !comptes.a_valider" @click="validerTout">Valider tout ce qui est à valider</button>
        <button class="btn pri" type="button" :disabled="occupe || !comptes.valide" @click="envoyer"><Icone nom="envoi" />Envoyer à vie-publique</button>
      </template>
    </div>
    <p v-if="bloquees.size" class="cap">{{ nb(bloquees.size) }} lignes portent une anomalie bloquante ouverte : elles ne peuvent être ni proposées ni envoyées. <NuxtLink :to="`/gestion/alertes?import=${id}`">Voir les anomalies</NuxtLink></p>

    <div v-if="anomaliesRapport.length" class="card stack">
      <div class="row" style="justify-content:space-between"><h3>Contrôles du dernier traitement</h3><NuxtLink :to="`/gestion/alertes?import=${id}`" class="btn sm">Traiter les anomalies</NuxtLink></div>
      <div class="row">
        <span v-for="[code, n] in anomaliesRapport" :key="code" class="badge" :class="code.startsWith('bloquante') ? 'b-danger' : 'b-a_verifier'">{{ code.split(':')[1] }} : {{ nb(n) }}</span>
      </div>
      <p class="cap">{{ imp.rapport?.collectivites }} collectivités · années {{ (imp.rapport?.annees ?? []).join(', ') }} · {{ nb(imp.rapport?.creees) }} lignes créées, {{ nb(imp.rapport?.mises_a_jour) }} mises à jour, {{ nb(imp.rapport?.supprimees) }} supprimées</p>
    </div>

    <h2>Lignes</h2>
    <div class="row" style="align-items:flex-end">
      <label class="field">Collectivité<input v-model="filtre.q" type="search" placeholder="Nom"></label>
      <label class="field">État<select v-model="filtre.etat"><option value="">Tous</option><option v-for="(e, k) in ETATS" :key="k" :value="k">{{ e.libelle }}</option></select></label>
      <label class="field">Année<select v-model="filtre.annee"><option value="">Toutes</option><option v-for="a in imp.rapport?.annees ?? []" :key="a" :value="a">{{ a }}</option></select></label>
    </div>
    <div v-if="selection.size" class="card tight row">
      <b>{{ selection.size }} sélectionnée(s)</b>
      <button class="btn sm" type="button" :disabled="occupe" @click="surSelection('a_valider')">Proposer à la validation</button>
      <template v-if="peutValider">
        <button class="btn sm" type="button" :disabled="occupe" @click="surSelection('valide')">Valider</button>
        <input v-model="motif" class="field" style="min-height:36px;border:1px solid var(--line-strong);border-radius:var(--r-md);padding:4px 10px" placeholder="Motif du rejet">
        <button class="btn sm" type="button" :disabled="occupe" @click="rejeter">Rejeter</button>
      </template>
    </div>
    <div class="tbl">
      <table>
        <thead>
          <tr>
            <th><input type="checkbox" aria-label="Tout sélectionner" @change="toutCocher"></th>
            <th>Collectivité</th><th>Année</th>
            <template v-if="imp.theme === 'finances'"><th>Section</th><th>Nature</th><th class="n">Prévu</th><th class="n">Réalisé</th></template>
            <template v-else-if="imp.theme === 'gouvernance'"><th class="n">Sessions</th><th class="n">Valeurs</th></template>
            <template v-else><th>Indicateur</th><th class="n">Valeur</th><th>Note</th></template>
            <th>État</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="l in lignes" :key="l.id" :class="{ hl: selection.has(l.id) }">
            <td><input type="checkbox" :checked="selection.has(l.id)" :aria-label="`Sélectionner la ligne ${l.id}`" @change="basculer(l.id)"></td>
            <td><b>{{ l.entity?.name_current }}</b></td><td>{{ l.year }}</td>
            <template v-if="imp.theme === 'finances'"><td class="small">{{ l.section }} · {{ l.flow }}</td><td class="small">{{ l.nature_label ?? l.nature_code }}</td><td class="n">{{ nb(Number(l.amount_planned ?? NaN)) }}</td><td class="n">{{ nb(Number(l.amount_executed ?? NaN)) }}</td></template>
            <template v-else-if="imp.theme === 'gouvernance'"><td class="n">{{ nb(l.council_sessions_held) }}</td><td class="n">{{ Object.keys(l.extra_indicators ?? {}).length }}</td></template>
            <template v-else><td class="mono">{{ l.indicator?.code }}</td><td class="n">{{ l.value_code ?? nb1(l.value === null ? null : Number(l.value)) }}</td><td class="small" style="max-width:360px">{{ l.note }}</td></template>
            <td>
              <span class="badge" :class="ETATS[l.etat]?.badge">{{ ETATS[l.etat]?.libelle }}</span>
              <span v-if="bloquees.has(l.id)" class="badge b-danger" title="Anomalie bloquante ouverte">bloquée</span>
              <div v-if="l.envoye_le" class="cap">envoyée v{{ l.version }}</div>
              <div v-if="l.motif_rejet" class="cap err">{{ l.motif_rejet }}</div>
            </td>
          </tr>
          <tr v-if="!lignes.length"><td colspan="9" class="muted">Aucune ligne pour ces filtres.</td></tr>
        </tbody>
      </table>
    </div>
    <div class="pager">
      <span class="small muted">{{ nb(nbLignes) }} lignes</span>
      <button class="btn sm" type="button" :disabled="page === 1" @click="page--">Précédent</button>
      <span class="small">{{ page }} / {{ pages }}</span>
      <button class="btn sm" type="button" :disabled="page >= pages" @click="page++">Suivant</button>
    </div>

    <template v-if="envois.length">
      <h2>Envois de cet import</h2>
      <div class="tbl"><table>
        <thead><tr><th>Envoi</th><th>Résultat</th><th class="n">Créées</th><th class="n">Mises à jour</th><th class="n">Inchangées</th><th class="n">Archivées</th><th>Détail</th></tr></thead>
        <tbody><tr v-for="e in envois" :key="e.id">
          <td><b>#{{ e.id }}</b><div class="cap">{{ dateHeure(e.date_created) }}</div></td>
          <td><span class="badge" :class="STATUTS_ENVOI[e.statut]?.badge">{{ STATUTS_ENVOI[e.statut]?.libelle }}</span></td>
          <td class="n">{{ nb(e.creees) }}</td><td class="n">{{ nb(e.mises_a_jour) }}</td><td class="n">{{ nb(e.inchangees) }}</td><td class="n">{{ nb(e.archivees) }}</td>
          <td class="small">{{ e.erreurs?.[0]?.message ?? (e.rapport?.bloquees ? `${e.rapport.bloquees} lignes retenues (anomalie bloquante)` : '') }}</td>
        </tr></tbody>
      </table></div>
    </template>
  </div>
  <p v-else-if="message" class="notice warn">{{ message.texte }}</p>
</template>
