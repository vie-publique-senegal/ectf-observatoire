<script setup lang="ts">
definePageMeta({ layout: 'gestion', middleware: 'gestion' })
// Alertes de cohérence (vue « controles » du POC) : anomalies relevées par les contrôles, avec la
// collectivité et l'exercice de la ligne concernée, et leur traitement (justifier, corriger, rattacher).
useHead({ title: 'Alertes de cohérence · Espace gestion ONDDL' })
const route = useRoute()
const { api, tout } = useGestion()
const filtre = reactive({ import: (route.query.import as string) ?? '', gravite: '', code: '', statut: 'ouverte', q: '' })
const toutes = ref<any[]>([])
const codes = ref<string[]>([])
const page = ref(1)
const PAR_PAGE = 200
const message = ref<{ type: 'ok' | 'err', texte: string } | null>(null)
const chargement = ref(false)

// Collectivité et exercice de chaque ligne concernée (lus par lots dans les collections de lignes)
async function rattacher(liste: any[]) {
  const parCol: Record<string, number[]> = {}
  liste.forEach((a) => { if (a.ligne_id && a.collection_cible) (parCol[a.collection_cible] ??= []).push(a.ligne_id) })
  const infos = new Map<string, any>()
  for (const [col, ids] of Object.entries(parCol)) {
    const uniques = [...new Set(ids)]
    for (let i = 0; i < uniques.length; i += 150) {
      const r = await api<any[]>(`items/${col}`, { query: { fields: 'id,year,entity.name_current', 'filter[id][_in]': uniques.slice(i, i + 150).join(','), limit: -1 } })
      r.forEach((l) => infos.set(`${col}:${l.id}`, l))
    }
  }
  liste.forEach((a) => { const l = infos.get(`${a.collection_cible}:${a.ligne_id}`); a.territoire = l?.entity?.name_current ?? ''; a.annee = l?.year ?? '' })
  return liste
}
async function charger() {
  chargement.value = true
  const q: Record<string, any> = { fields: 'id,import.id,import.theme,import.region.id,import.region.name_current,gravite,code,message,ligne_source,ligne_id,collection_cible,statut,note', sort: '-gravite,code,id' }
  if (filtre.import) q['filter[import][_eq]'] = filtre.import
  if (filtre.gravite) q['filter[gravite][_eq]'] = filtre.gravite
  if (filtre.code) q['filter[code][_eq]'] = filtre.code
  if (filtre.statut) q['filter[statut][_eq]'] = filtre.statut
  try { toutes.value = await rattacher(await tout<any>('atelier_anomalies', q)) } finally { chargement.value = false }
}
const filtrees = computed(() => {
  const q = normLibre(filtre.q)
  return q ? toutes.value.filter((a) => normLibre(`${a.territoire} ${a.message} ${a.import?.region?.name_current ?? ''}`).includes(q)) : toutes.value
})
const anomalies = computed(() => filtrees.value.slice((page.value - 1) * PAR_PAGE, page.value * PAR_PAGE))
const total = computed(() => filtrees.value.length)
onMounted(async () => {
  try {
    const c = await api<any[]>('items/atelier_anomalies', { query: { 'groupBy[]': 'code', 'aggregate[count]': '*' } })
    codes.value = c.map((x) => x.code).sort((a, b) => libelleCode(a).localeCompare(libelleCode(b), 'fr'))
    await charger()
  } catch (e: any) { message.value = { type: 'err', texte: e.message } }
})
watch(() => [filtre.import, filtre.gravite, filtre.code, filtre.statut], () => { page.value = 1; charger() })
watch(() => filtre.q, () => { page.value = 1 })

// Traitement d'une anomalie : justifier (ignorée) ou marquer corrigée
const note = ref<Record<number, string>>({})
async function traiter(a: any, statut: 'ignoree' | 'corrigee') {
  try {
    await api(`items/atelier_anomalies/${a.id}`, { method: 'PATCH', body: { statut, note: note.value[a.id] || null } })
    message.value = { type: 'ok', texte: `Anomalie #${a.id} ${statut === 'ignoree' ? 'ignorée (justifiée)' : 'marquée corrigée'}.` }
    await charger()
  } catch (e: any) { message.value = { type: 'err', texte: e.message } }
}

// Correspondance pour une collectivité non reconnue
const enCours = ref<any>(null)
const candidats = ref<any[]>([])
const rechercheCt = ref('')
const libelleDe = (msg: string) => msg.match(/«\s*(.+?)\s*»/)?.[1] ?? ''
async function ouvrirCorrespondance(a: any) {
  enCours.value = { anomalie: a, libelle: libelleDe(a.message), entite: '' }
  rechercheCt.value = (a.message.match(/suggestion : ([^)]+)\)/)?.[1] ?? '').split(',')[0].trim()
  await chercher()
}
async function chercher() {
  if (!enCours.value) return
  const q: Record<string, any> = { fields: 'id,name_current,level,parent.name_current', 'filter[level][_in]': 'commune,ville,departement', sort: 'name_current', limit: 30 }
  if (rechercheCt.value) q['filter[name_current][_icontains]'] = rechercheCt.value
  candidats.value = await api('items/miroir_entites', { query: q })
}
watch(rechercheCt, () => chercher())
async function enregistrerCorrespondance() {
  const c = enCours.value
  const ent = candidats.value.find((x) => x.id === Number(c.entite))
  if (!ent) { message.value = { type: 'err', texte: 'Choisir la collectivité.' }; return }
  const perimetre = normLibre(c.anomalie.import.region.name_current)
  try {
    await api('items/atelier_correspondances', { method: 'POST', body: {
      libelle_source: c.libelle, libelle_normalise: nettoyerLibelle(c.libelle), perimetre, niveau: ent.level, entity: ent.id,
      uk: `${perimetre}|${c.libelle}`, note: `Ajoutée depuis l'anomalie #${c.anomalie.id}` } })
    message.value = { type: 'ok', texte: `« ${c.libelle} » → ${ent.name_current} enregistré. Relancez le traitement de l'import #${c.anomalie.import.id} pour l'appliquer.` }
    enCours.value = null
  } catch (e: any) { message.value = { type: 'err', texte: e.message } }
}
const pages = computed(() => Math.max(1, Math.ceil(total.value / PAR_PAGE)))
</script>

<template>
  <div class="stack l">
    <div class="stack">
      <h1>Alertes de cohérence</h1>
      <p class="muted">Contrôles appliqués après import. Une anomalie bloquante garde sa ligne en brouillon ; une alerte n'est jamais corrigée automatiquement : elle se justifie, ou se corrige dans le fichier source avant de relancer l'import.</p>
    </div>
    <p v-if="message" class="notice" :class="message.type === 'ok' ? 'explain' : 'warn'" role="status">{{ message.texte }}</p>
    <div class="row" style="align-items:flex-end">
      <label class="field">Règle<select v-model="filtre.code"><option value="">Toutes</option><option v-for="c in codes" :key="c" :value="c">{{ libelleCode(c) }}</option></select></label>
      <label class="field">Territoire<input v-model="filtre.q" type="search"></label>
      <label class="field">Import<input v-model="filtre.import" type="number" min="1" placeholder="n°" style="width:110px"></label>
      <label class="field">Gravité<select v-model="filtre.gravite"><option value="">Toutes</option><option value="bloquante">Bloquante</option><option value="alerte">Alerte</option></select></label>
      <label class="field">Statut<select v-model="filtre.statut"><option value="ouverte">Ouvertes</option><option value="corrigee">Corrigées</option><option value="ignoree">Ignorées</option><option value="">Toutes</option></select></label>
    </div>

    <div v-if="enCours" class="card stack" style="border-color:var(--accent)">
      <h3>Rattacher « {{ enCours.libelle }} » ({{ enCours.anomalie.import.region?.name_current }})</h3>
      <div class="row" style="align-items:flex-end">
        <label class="field">Rechercher<input v-model="rechercheCt" type="search"></label>
        <label class="field" style="min-width:320px">Collectivité<select v-model="enCours.entite"><option value="" disabled>Choisir…</option><option v-for="c in candidats" :key="c.id" :value="c.id">{{ c.name_current }} ({{ c.level }}<template v-if="c.parent">, {{ c.parent.name_current }}</template>)</option></select></label>
        <button class="btn pri" type="button" @click="enregistrerCorrespondance">Enregistrer la correspondance</button>
        <button class="btn" type="button" @click="enCours = null">Annuler</button>
      </div>
    </div>

    <p class="cap">{{ chargement ? 'Chargement…' : `${nb(total)} alertes` }}</p>
    <div class="tbl">
      <table>
        <thead><tr><th>Territoire</th><th>Exercice</th><th>Import</th><th>Règle</th><th>Détail</th><th>Traitement</th></tr></thead>
        <tbody>
          <tr v-for="a in anomalies" :key="a.id">
            <td><b>{{ a.territoire || '—' }}</b></td><td>{{ a.annee }}</td>
            <td class="nowrap"><NuxtLink :to="`/gestion/imports/${a.import?.id}`">#{{ a.import?.id }}</NuxtLink><div class="cap">{{ a.import?.region?.name_current }}<template v-if="a.ligne_source"> · l. {{ a.ligne_source }}</template></div></td>
            <td><span class="badge" :class="a.gravite === 'bloquante' ? 'b-danger' : 'b-a_verifier'"><Ic n="alert" />{{ libelleCode(a.code) }}</span></td>
            <td class="small" style="max-width:520px">{{ a.message }}<div v-if="a.note" class="cap">Note : {{ a.note }}</div></td>
            <td style="min-width:240px">
              <template v-if="a.statut === 'ouverte'">
                <button v-if="['CT_INCONNUE', 'CT_AMBIGUE', 'RAPPROCHEMENT_APPROCHE'].includes(a.code)" class="btn sm" type="button" @click="ouvrirCorrespondance(a)">Rattacher</button>
                <input v-model="note[a.id]" placeholder="Justification" style="width:100%;margin:6px 0;border:1px solid var(--line-strong);border-radius:var(--r-sm);padding:4px 8px">
                <div class="row" style="gap:6px"><button class="btn sm" type="button" @click="traiter(a, 'ignoree')">Ignorer</button><button class="btn sm" type="button" @click="traiter(a, 'corrigee')">Corrigée</button></div>
              </template>
              <span v-else class="badge b-controlee">{{ a.statut === 'ignoree' ? 'Ignorée' : 'Corrigée' }}</span>
            </td>
          </tr>
          <tr v-if="!anomalies.length && !chargement"><td colspan="6" class="muted">Aucune alerte pour ces filtres.</td></tr>
        </tbody>
      </table>
    </div>
    <div class="pager">
      <button class="btn sm" type="button" :disabled="page === 1" @click="page--">Précédent</button>
      <span class="small">{{ page }} / {{ pages }}</span>
      <button class="btn sm" type="button" :disabled="page >= pages" @click="page++">Suivant</button>
    </div>
  </div>
</template>
