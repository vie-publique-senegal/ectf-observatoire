<script setup lang="ts">
// Circuit de validation (vue « circuit » du POC) sur les vrais imports de l'atelier.
// Un lot = un import. Étapes, d'après l'état de ses lignes :
//   Soumis          lignes en brouillon (après contrôle automatique)       → l'analyste les propose
//   Contrôlé        lignes « à valider »                                   → un validateur les vérifie
//   Vérifié métier  lignes validées pas encore envoyées                     → un validateur publie (envoi à vie-publique)
//   Publié          lignes validées envoyées à vie-publique
// Règle des quatre yeux : la personne qui a déposé le fichier ne peut pas vérifier son lot.
definePageMeta({ layout: 'gestion', middleware: 'gestion' })
useHead({ title: 'Circuit de validation · Espace gestion ONDDL' })
const { moi, api, tout, modifier, declencher, peutValider } = useGestion()
const STEPS = ['Soumis', 'Contrôlé', 'Vérifié métier', 'Publié']
const lots = ref<any[]>([])
const message = ref<{ type: 'ok' | 'err', texte: string } | null>(null)
const occupe = ref<number | null>(null)
const retour = ref<{ lot: any, motif: string } | null>(null)

async function compter(collection: string, filtre: Record<string, any> = {}) {
  const r = await api<any[]>(`items/${collection}`, { query: { 'aggregate[count]': '*', 'groupBy[]': ['import', 'etat'], ...filtre } })
  return r
}
async function charger() {
  const imps = await tout<any>('atelier_imports', { fields: 'id,theme,statut,source_edition,motif_retour,user_created,region.name_current,fichier.filename_download,date_created', 'filter[statut][_neq]': 'erreur' })
  const c: Record<number, Record<string, number>> = {}
  const ajouter = (id: number, k: string, n: number) => { (c[id] ??= {})[k] = (c[id][k] ?? 0) + n }
  for (const t of Object.values(THEMES)) {
    for (const x of await compter(t.collection)) ajouter(x.import, x.etat, Number(x.count))
    for (const x of await compter(t.collection, { 'filter[etat][_eq]': 'valide', 'filter[envoye_le][_null]': true })) ajouter(x.import, 'a_envoyer', Number(x.count))
  }
  const bloq = await tout<any>('atelier_anomalies', { fields: 'import,ligne_id', 'filter[gravite][_eq]': 'bloquante', 'filter[statut][_eq]': 'ouverte', 'filter[ligne_id][_nnull]': true })
  const bloquees: Record<number, Set<number>> = {}
  bloq.forEach((a) => (bloquees[a.import] ??= new Set()).add(a.ligne_id))
  lots.value = imps.map((i) => {
    const n = c[i.id] ?? {}
    const nb = { brouillon: n.brouillon ?? 0, a_valider: n.a_valider ?? 0, valide: n.valide ?? 0, rejete: n.rejete ?? 0, a_envoyer: n.a_envoyer ?? 0, bloquees: bloquees[i.id]?.size ?? 0 }
    const proposables = Math.max(0, nb.brouillon - nb.bloquees)
    let st = 0
    if (['depose', 'en_traitement'].includes(i.statut)) st = 0
    else if (nb.a_valider) st = 1
    else if (nb.a_envoyer) st = 2
    else if (proposables) st = 0
    else if (nb.valide) st = 3
    return { ...i, nb, proposables, st, traitement: ['depose', 'en_traitement'].includes(i.statut) }
  }).sort((a, b) => b.id - a.id)
}
onMounted(() => charger().catch((e) => (message.value = { type: 'err', texte: e.message })))

const estValidateur = computed(() => peutValider.value)
function can(l: any): [boolean, string] {
  if (l.traitement) return [false, 'Traitement automatique en cours']
  if (l.st === 0) {
    if (!l.proposables) return [false, l.nb.bloquees ? 'Import bloqué : corriger les anomalies bloquantes avant contrôle' : 'Aucune ligne à proposer']
    return [true, '']
  }
  if (l.st === 1) {
    if (!estValidateur.value) return [false, 'Vérification métier réservée aux validateurs']
    if (l.user_created && l.user_created === moi.value?.id) return [false, 'Vous avez déposé ce fichier : un autre validateur doit le vérifier']
    return [true, '']
  }
  if (l.st === 2) return [estValidateur.value, 'Publication réservée aux validateurs']
  return [false, '']
}

async function action(l: any, fn: () => Promise<string>) {
  occupe.value = l.id; message.value = null
  try { message.value = { type: 'ok', texte: await fn() }; await charger() } catch (e: any) { message.value = { type: 'err', texte: e.message } } finally { occupe.value = null }
}
async function ids(l: any, filtre: Record<string, any>) {
  const col = THEMES[l.theme].collection
  return (await tout<any>(col, { fields: 'id', 'filter[import][_eq]': l.id, ...filtre })).map((x) => x.id)
}
const avancer = (l: any) => action(l, async () => {
  const col = THEMES[l.theme].collection
  if (l.st === 0) {
    const bloq = new Set((await tout<any>('atelier_anomalies', { fields: 'ligne_id', 'filter[import][_eq]': l.id, 'filter[gravite][_eq]': 'bloquante', 'filter[statut][_eq]': 'ouverte', 'filter[ligne_id][_nnull]': true })).map((a) => a.ligne_id))
    const liste = (await ids(l, { 'filter[etat][_eq]': 'brouillon' })).filter((i) => !bloq.has(i))
    await modifier(col, liste, { etat: 'a_valider' })
    return `${l.source_edition} : Soumis → Contrôlé (${nb(liste.length)} lignes proposées${bloq.size ? `, ${nb(bloq.size)} bloquées restent en brouillon` : ''})`
  }
  if (l.st === 1) {
    const liste = await ids(l, { 'filter[etat][_eq]': 'a_valider' })
    await modifier(col, liste, { etat: 'valide' })
    if (l.motif_retour) await api(`items/atelier_imports/${l.id}`, { method: 'PATCH', body: { motif_retour: null } })
    return `${l.source_edition} : Contrôlé → Vérifié métier (${nb(liste.length)} lignes validées)`
  }
  if (!confirm(`Publier « ${l.source_edition} » ? Les ${nb(l.nb.a_envoyer)} lignes validées seront envoyées à vie-publique.`)) throw new Error('Publication annulée.')
  await declencher('Envoyer à vie-publique', 'atelier_imports', [l.id])
  await new Promise((r) => setTimeout(r, 3000))
  return `${l.source_edition} : envoi à vie-publique lancé. Le résultat apparaît dans le journal des envois.`
})
function renvoyer() {
  const r = retour.value!
  if (!r.motif.trim()) { message.value = { type: 'err', texte: 'Indiquez un motif.' }; return }
  const l = r.lot
  retour.value = null
  action(l, async () => {
    const liste = await ids(l, { 'filter[etat][_in]': 'a_valider,valide', 'filter[envoye_le][_null]': true })
    await modifier(THEMES[l.theme].collection, liste, { etat: 'brouillon' })
    await api(`items/atelier_imports/${l.id}`, { method: 'PATCH', body: { motif_retour: r.motif.trim() } })
    return `${l.source_edition} : renvoyé « À compléter » (${r.motif.trim()})`
  })
}
const titre = (l: any) => `${THEMES[l.theme]?.libelle ?? l.theme} ${l.region?.name_current ?? ''}`.trim()
</script>

<template>
  <div class="stack l">
    <div class="stack"><h1>Circuit de validation</h1><p class="muted">Soumis → Contrôlé → Vérifié métier → Publié, avec retours « À compléter » motivés. La personne qui dépose un fichier ne peut pas le vérifier seule.</p></div>
    <p v-if="message" class="notice" :class="message.type === 'ok' ? 'explain' : 'warn'" role="status">{{ message.texte }}</p>

    <div v-if="retour" class="card stack" style="border-color:var(--warning)">
      <h3>Renvoyer « À compléter » · {{ titre(retour.lot) }}</h3>
      <label class="field">Motif (obligatoire)<textarea v-model="retour.motif" rows="3" /></label>
      <p class="small muted">Les lignes à valider et validées non encore envoyées repassent en brouillon ; le motif est affiché sur le lot.</p>
      <div class="row"><button class="btn pri" type="button" @click="renvoyer">Renvoyer au gestionnaire</button><button class="btn" type="button" @click="retour = null">Annuler</button></div>
    </div>

    <div class="kanban">
      <div v-for="(s, i) in STEPS" :key="s" class="col">
        <h3>{{ s }}<span class="num">{{ lots.filter((l) => l.st === i).length }}</span></h3>
        <div v-for="l in lots.filter((x) => x.st === i)" :key="l.id" class="lot">
          <b>{{ titre(l) }}</b>
          <span class="cap">{{ l.fichier?.filename_download ?? l.source_edition }} · <NuxtLink :to="`/gestion/imports/${l.id}`">#{{ l.id }}</NuxtLink></span>
          <div class="steps"><span v-for="(x, j) in STEPS" :key="x" :class="j < l.st ? 'done' : j === l.st ? 'on' : ''">{{ j + 1 }}</span></div>
          <span class="small muted">{{ nb(l.nb.brouillon) }} brouillon · {{ nb(l.nb.a_valider) }} à vérifier · {{ nb(l.nb.valide) }} validées<template v-if="l.nb.rejete"> · {{ nb(l.nb.rejete) }} rejetées</template></span>
          <span v-if="l.nb.bloquees" class="badge b-danger"><Ic n="alert" />{{ nb(l.nb.bloquees) }} {{ l.nb.bloquees > 1 ? "lignes bloquées" : "ligne bloquée" }}</span>
          <span v-if="l.motif_retour && l.st === 0" class="small" style="color:var(--warning)">À compléter : {{ l.motif_retour }}</span>
          <template v-if="l.st < 3">
            <div class="row">
              <button class="btn sm" :class="{ pri: can(l)[0] }" type="button" :disabled="!can(l)[0] || occupe === l.id" @click="avancer(l)">{{ ['Valider le contrôle', 'Vérifier', 'Publier'][l.st] }}</button>
              <button v-if="estValidateur && l.st > 0" class="btn sm" type="button" :disabled="occupe === l.id" @click="retour = { lot: l, motif: '' }">À compléter</button>
            </div>
            <span v-if="!can(l)[0]" class="cap">{{ can(l)[1] }}</span>
          </template>
          <span v-else class="cap">Publié · <NuxtLink v-if="l.region" to="/territoires">visible sur le site public</NuxtLink></span>
        </div>
      </div>
    </div>
    <div class="notice explain"><Ic n="info" /><div><strong>Traçabilité</strong>Chaque action est inscrite au journal avec l'auteur et la date ; la ligne garde sa version et la date de son dernier envoi à vie-publique. Le détail ligne par ligne (sélection, rejet motivé) est dans la page de chaque import.</div></div>
  </div>
</template>
