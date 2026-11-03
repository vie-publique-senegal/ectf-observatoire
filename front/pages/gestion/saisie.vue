<script setup lang="ts">
// Saisie en ligne des indicateurs « saisis » (backlog P2 n° 21) : publication du budget et des comptes
// (IND-09, IND-10), participation (IND-11), équipements (IND-18 à IND-20).
// Le formulaire ne court-circuite pas le circuit : il produit un classeur au gabarit indicateurs,
// le dépose comme un import ordinaire (mêmes contrôles, même validation à quatre yeux, même envoi)
// et le classeur reste attaché à l'import comme pièce justificative.
import * as XLSX from 'xlsx'

definePageMeta({ layout: 'gestion', middleware: 'gestion' })
useHead({ title: 'Saisie en ligne · Espace gestion ONDDL' })
const { api, tout, moi } = useGestion()

const CODES = ['IND-09', 'IND-10', 'IND-11', 'IND-18', 'IND-19', 'IND-20']
const EQUIP = ['IND-18', 'IND-19', 'IND-20']
const AIDE: Record<string, string> = {
  'IND-09': 'Le budget de l’exercice est-il accessible au public ? « Accessible » exige le lien de la pièce et sa date.',
  'IND-10': 'Le compte administratif de l’exercice est-il accessible ? Préciser la pièce en note (compte administratif, compte de gestion).',
  'IND-11': 'Concertations publiques tenues dans l’année avec compte rendu disponible (pas les sessions du conseil).',
  'IND-18': 'Écoles élémentaires publiques fonctionnelles. Le privé, le préscolaire et les daaras ne sont pas comptés.',
  'IND-19': 'Collèges (CEM) et lycées publics.',
  'IND-20': 'Postes de santé publics fonctionnels. Les cases de santé ne sont pas comptées ; centres et hôpitaux en note.',
}
const ETAT_LIGNE: Record<string, [string, string]> = { valide: ['Validée', 'b-validee'], a_valider: ['À valider', 'b-a_verifier'], brouillon: ['Brouillon', 'b-absente'], rejete: ['Rejetée', 'b-danger'] }

const erreur = ref('')
const message = ref<{ type: 'ok' | 'err', texte: string } | null>(null)
const occupe = ref(false)
const indicateurs = ref<any[]>([])
const entites = ref<any[]>([])
const documents = ref<any[]>([])
const population = ref<Record<string, number>>({})

const anneeCourante = new Date().getFullYear()
const ANNEES = Array.from({ length: anneeCourante - 2018 }, (_, i) => anneeCourante - i)
const choix = reactive({ region: '', annee: anneeCourante - 1, code: 'IND-09', document: '' })

onMounted(async () => {
  try {
    const [inds, ents, docs] = await Promise.all([
      api<any[]>('items/atelier_indicateurs', { query: { fields: 'id,code,label,unit,value_type,categories,etat,borne_min', 'filter[code][_in]': [...CODES, 'IND-12', 'IND-21'].join(','), limit: -1 } }),
      tout<any>('miroir_entites', { fields: 'id,slug,level,name_current,parent' }),
      api<any[]>('items/contenus_documents', { query: { fields: 'id,titre,etat,region,slug', 'filter[etat][_neq]': 'archive', sort: 'titre', limit: -1 } }),
    ])
    indicateurs.value = inds; entites.value = ents; documents.value = docs
    // Population de référence (RGPH-5 2023) pour IND-21, lue dans les données publiques
    $fetch<any>('/api/public/portail').then((D) => {
      const p: Record<string, number> = {}
      for (const [slug, o] of Object.entries<any>(D?.O ?? {})) { const v = o?.['IND-01']?.['2023']?.v; if (typeof v === 'number') p[slug] = v }
      population.value = p
    }).catch(() => {})
  } catch (e: any) { erreur.value = e.message }
})

const parId = computed(() => new Map(entites.value.map((e) => [e.id, e])))
const regions = computed(() => entites.value.filter((e) => e.level === 'region').sort((a, b) => a.name_current.localeCompare(b.name_current, 'fr')))
function ancetre(e: any, niveau: string) { let x = e; while (x && x.level !== niveau) x = parId.value.get(x.parent); return x ?? null }
/** Collectivités de la région : communes et villes, rangées par département. */
const collectivites = computed(() => {
  if (!choix.region) return []
  return entites.value.filter((e) => ['commune', 'ville'].includes(e.level) && ancetre(e, 'region')?.id === Number(choix.region))
    .map((e) => ({ ...e, dep: ancetre(e, 'departement')?.name_current ?? '' }))
    .sort((a, b) => a.dep.localeCompare(b.dep, 'fr') || a.name_current.localeCompare(b.name_current, 'fr'))
})
const ind = computed(() => indicateurs.value.find((i) => i.code === choix.code))
const estModalite = computed(() => ind.value?.value_type === 'category')
const regionNom = computed(() => regions.value.find((r) => r.id === Number(choix.region))?.name_current ?? '')
const edition = computed(() => `Saisie en ligne ONDDL – ${regionNom.value}`)

// Valeurs déjà présentes dans l'atelier (toutes sources) pour l'exercice, et saisie en cours
const existantes = ref<any[]>([])
const saisie = ref<Record<number, { valeur: string, modalite: string, preuve: string, date: string, note: string }>>({})
const vide = () => ({ valeur: '', modalite: '', preuve: '', date: '', note: '' })
async function chargerExistantes() {
  existantes.value = []; saisie.value = {}; message.value = null
  if (!choix.region || !indicateurs.value.length) return
  const ids = collectivites.value.map((c) => c.id)
  if (!ids.length) return
  const idsInd = indicateurs.value.map((i) => i.id)
  existantes.value = await tout<any>('atelier_lignes_valeurs', {
    fields: 'id,entity,indicator,year,value,value_code,evidence_url,evidence_date,note,etat,source_edition',
    'filter[year][_eq]': choix.annee, 'filter[indicator][_in]': idsInd.join(','), 'filter[entity][_in]': ids.join(','), 'filter[etat][_neq]': 'rejete' })
  remplir()
}
const codeDe = (id: number) => indicateurs.value.find((i) => i.id === id)?.code
/** Valeur retenue d'une collectivité : la saisie en ligne d'abord, sinon la plus récente des autres sources. */
function retenue(entite: number, code: string) {
  const l = existantes.value.filter((x) => x.entity === entite && codeDe(x.indicator) === code)
  return l.find((x) => x.source_edition === edition.value) ?? l.sort((a, b) => b.id - a.id)[0] ?? null
}
function remplir() {
  const s: typeof saisie.value = {}
  for (const c of collectivites.value) {
    const r = retenue(c.id, choix.code)
    s[c.id] = r ? { valeur: r.value != null ? String(Number(r.value)) : '', modalite: r.value_code ?? '', preuve: r.evidence_url ?? '', date: r.evidence_date ?? '', note: r.note ?? '' } : vide()
  }
  saisie.value = s
}
watch(() => [choix.region, choix.annee], chargerExistantes)
watch(() => choix.code, remplir)
watch(() => choix.region, () => {
  // Document source : celui de la saisie en ligne de la région s'il existe
  const d = documents.value.find((x) => x.slug === slugDocument.value)
  choix.document = d ? String(d.id) : ''
})
watch(indicateurs, chargerExistantes)

const original = (c: number) => { const r = retenue(c, choix.code); return r ? { valeur: r.value != null ? String(Number(r.value)) : '', modalite: r.value_code ?? '', preuve: r.evidence_url ?? '', date: r.evidence_date ?? '', note: r.note ?? '' } : vide() }
const modifiee = (c: number) => JSON.stringify(saisie.value[c]) !== JSON.stringify(original(c))
const renseignee = (v: any) => (estModalite.value ? !!v.modalite : v.valeur.trim() !== '')
const aEnvoyer = computed(() => collectivites.value.filter((c) => saisie.value[c.id] && modifiee(c.id) && renseignee(saisie.value[c.id])))

// Contrôles immédiats (le service de données refait les siens à l'import)
function probleme(c: number): string {
  const v = saisie.value[c]
  if (!v || !modifiee(c)) return ''
  if (estModalite.value) {
    if (v.modalite === 'oui' && !v.preuve) return 'Lien de preuve requis pour « Accessible »'
    if (v.modalite === 'oui' && !v.date) return 'Date de la pièce requise pour « Accessible »'
    if (v.preuve && !/^https?:\/\/\S+$/.test(v.preuve)) return 'Lien invalide (http:// ou https://)'
    return ''
  }
  if (v.valeur.trim() === '') return ''
  const n = Number(v.valeur.replace(',', '.'))
  if (!Number.isFinite(n) || n < 0) return 'Nombre positif attendu'
  if (!Number.isInteger(n)) return 'Nombre entier attendu'
  return ''
}
const erreurs = computed(() => aEnvoyer.value.filter((c) => probleme(c.id)))

// Document source de la saisie en ligne (un par région)
const slugDocument = computed(() => `saisie-en-ligne-${(regions.value.find((r) => r.id === Number(choix.region))?.slug ?? '').replace(/^region-/, '')}`)
async function creerDocument() {
  const d = await api<any>('items/contenus_documents', { method: 'POST', body: {
    titre: `Saisie en ligne des indicateurs – Région de ${regionNom.value}`, slug: slugDocument.value, type: 'Jeu de données', theme: 'Gouvernance',
    producteur: `ARD de ${regionNom.value}`, zone: regionNom.value, region: Number(choix.region), etat: 'brouillon',
    description: 'Valeurs saisies par les points focaux dans l’espace gestion de l’Observatoire ; chaque dépôt garde son classeur au gabarit indicateurs.' } })
  documents.value.push(d); choix.document = String(d.id)
  return d
}

/** Lignes du classeur : la saisie, plus IND-12 et IND-21 recalculés quand on saisit un équipement. */
function lignesClasseur() {
  const lignes: any[][] = []
  const nom = (c: any) => c.name_current
  for (const c of aEnvoyer.value) {
    const v = saisie.value[c.id]
    lignes.push([regionNom.value, nom(c), c.id, choix.code, choix.annee, estModalite.value ? null : Number(v.valeur.replace(',', '.')),
      estModalite.value ? v.modalite : null, v.preuve || null, v.date || null, v.note || null])
  }
  if (EQUIP.includes(choix.code)) {
    for (const c of aEnvoyer.value) {
      const val = (code: string) => {
        if (code === choix.code) return Number(saisie.value[c.id].valeur.replace(',', '.'))
        const r = retenue(c.id, code); return r?.value != null ? Number(r.value) : null
      }
      const [e, m, p] = EQUIP.map(val)
      if (e != null && m != null && p != null) {
        lignes.push([regionNom.value, nom(c), c.id, 'IND-12', choix.annee, e + m + p, null, null, null,
          `${e} écoles élémentaires + ${m} établissements moyen-secondaire + ${p} postes de santé (calculé à la saisie).`])
      }
      const pop = population.value[c.slug]
      if (p && pop) {
        lignes.push([regionNom.value, nom(c), c.id, 'IND-21', choix.annee, Math.round(pop / p), null, null, null,
          `Population RGPH-5 2023 ${nb(pop)} hab. / ${p} poste(s) de santé (calculé à la saisie).`])
      }
    }
  }
  return lignes
}

async function deposer() {
  message.value = null
  if (!aEnvoyer.value.length) { message.value = { type: 'err', texte: 'Aucune valeur nouvelle ou modifiée à déposer.' }; return }
  if (erreurs.value.length) { message.value = { type: 'err', texte: `${erreurs.value.length} ligne(s) à corriger avant le dépôt.` }; return }
  occupe.value = true
  try {
    if (!choix.document) await creerDocument()
    const ws = XLSX.utils.aoa_to_sheet([["Région", "Collectivité", "Identifiant vie-publique", "Code indicateur", "Année", "Valeur", "Modalité",
      "Preuve (lien)", "Date de la preuve", "Note"], ...lignesClasseur()])
    ws['!cols'] = [14, 26, 12, 14, 8, 12, 14, 40, 14, 60].map((wch) => ({ wch }))
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Valeurs')
    const octets = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
    const horo = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')
    const nomFichier = `saisie-${choix.code}-${choix.annee}-${slugDocument.value.replace('saisie-en-ligne-', '')}-${horo}.xlsx`
    const form = new FormData()
    form.append('title', `Saisie en ligne ${choix.code} ${choix.annee} – ${regionNom.value} (${moi.value?.nom ?? ''})`)
    form.append('file', new Blob([octets], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), nomFichier)
    const f = await $fetch<{ data: { id: string } }>('/api/gestion/directus/files', { method: 'POST', body: form })
    const i = await api<{ id: number }>('items/atelier_imports', { method: 'POST', body: {
      fichier: f.data.id, theme: 'indicateurs', region: Number(choix.region), document: Number(choix.document), source_edition: edition.value } })
    await navigateTo(`/gestion/imports/${i.id}`)
  } catch (e: any) {
    message.value = { type: 'err', texte: e?.data?.errors?.[0]?.message ?? e.message }
  } finally { occupe.value = false }
}

const valeurActuelle = (r: any) => (r.value_code ? (categories.value.find((m) => m.value === r.value_code)?.label ?? r.value_code) : r.value != null ? nb(Number(r.value)) : '—')
const categories = computed<{ value: string, label: string }[]>(() => ind.value?.categories ?? [])
const nbRenseignees = computed(() => collectivites.value.filter((c) => retenue(c.id, choix.code)).length)
const docChoisi = computed(() => documents.value.find((d) => String(d.id) === choix.document))
</script>

<template>
  <div class="stack l">
    <div class="stack">
      <h1>Saisie en ligne</h1>
      <p class="muted">Pour les indicateurs qui n’existent dans aucun fichier : publication du budget et des comptes, participation, équipements. Chaque dépôt devient un import ordinaire, avec les mêmes contrôles et la même validation à quatre yeux. Le classeur produit reste joint à l’import.</p>
    </div>
    <p v-if="erreur" class="notice warn">{{ erreur }}</p>

    <div class="card stack">
      <div class="grid g4" style="align-items:end">
        <label class="field">Région<select v-model="choix.region"><option value="" disabled>Choisir…</option><option v-for="r in regions" :key="r.id" :value="String(r.id)">{{ r.name_current }}</option></select></label>
        <label class="field">Exercice<select v-model.number="choix.annee"><option v-for="a in ANNEES" :key="a" :value="a">{{ a }}</option></select></label>
        <label class="field" style="grid-column:span 2">Indicateur<select v-model="choix.code">
          <option v-for="c in CODES" :key="c" :value="c" :disabled="!indicateurs.find((i) => i.code === c)">{{ c }} · {{ indicateurs.find((i) => i.code === c)?.label ?? 'absent du catalogue' }}</option>
        </select></label>
      </div>
      <p class="small"><b>{{ choix.code }}</b> · {{ AIDE[choix.code] }}<template v-if="EQUIP.includes(choix.code)"> IND-12 (total) et IND-21 (habitants par poste) sont recalculés au dépôt.</template></p>
      <p v-if="ind && ind.etat !== 'valide'" class="notice warn small">{{ choix.code }} n’est pas encore validé au catalogue : ses valeurs ne partiront pas vers vie-publique avant sa validation.</p>
    </div>

    <template v-if="choix.region">
      <div class="row" style="justify-content:space-between">
        <p class="small muted" style="margin:0">{{ collectivites.length }} collectivités · {{ nbRenseignees }} déjà renseignées pour {{ choix.annee }} · <b>{{ aEnvoyer.length }}</b> valeur(s) nouvelle(s) ou modifiée(s)</p>
        <span class="small muted">Source : {{ edition }}</span>
      </div>
      <div class="tbl saisie" style="max-height:62vh;overflow:auto">
        <table>
          <thead><tr>
            <th>Collectivité</th><th>Actuelle</th>
            <template v-if="estModalite"><th>Modalité</th><th>Lien de la pièce</th><th>Date</th><th>Note</th></template>
            <template v-else><th class="n">Valeur{{ ind?.unit ? ` (${ind.unit})` : '' }}</th><th>Note</th></template>
          </tr></thead>
          <tbody>
            <template v-for="(c, k) in collectivites" :key="c.id">
              <tr v-if="k === 0 || collectivites[k - 1].dep !== c.dep" class="dep"><td :colspan="estModalite ? 6 : 4">Département de {{ c.dep }}</td></tr>
              <tr v-if="saisie[c.id]" :class="{ modif: modifiee(c.id), err: probleme(c.id) }">
                <td><b>{{ c.name_current }}</b><div v-if="probleme(c.id)" class="cap" style="color:var(--danger)">{{ probleme(c.id) }}</div></td>
                <td class="small nowrap">
                  <template v-if="retenue(c.id, choix.code)">
                    <b class="mono">{{ valeurActuelle(retenue(c.id, choix.code)) }}</b>
                    <span class="badge" :class="ETAT_LIGNE[retenue(c.id, choix.code).etat]?.[1]">{{ ETAT_LIGNE[retenue(c.id, choix.code).etat]?.[0] }}</span>
                    <div class="cap" :title="retenue(c.id, choix.code).source_edition">{{ (retenue(c.id, choix.code).source_edition || '').slice(0, 34) }}</div>
                  </template>
                  <span v-else class="muted">—</span>
                </td>
                <template v-if="estModalite">
                  <td><select v-model="saisie[c.id].modalite" :aria-label="`Modalité ${c.name_current}`"><option value="">—</option><option v-for="m in categories" :key="m.value" :value="m.value">{{ m.label }}</option></select></td>
                  <td><input v-model.trim="saisie[c.id].preuve" type="url" placeholder="https://…" :aria-label="`Lien ${c.name_current}`"></td>
                  <td><input v-model="saisie[c.id].date" type="date" :aria-label="`Date ${c.name_current}`"></td>
                  <td><input v-model.trim="saisie[c.id].note" type="text" :aria-label="`Note ${c.name_current}`"></td>
                </template>
                <template v-else>
                  <td class="n"><input v-model.trim="saisie[c.id].valeur" type="text" inputmode="numeric" class="num" :aria-label="`Valeur ${c.name_current}`"></td>
                  <td><input v-model.trim="saisie[c.id].note" type="text" :aria-label="`Note ${c.name_current}`"></td>
                </template>
              </tr>
            </template>
          </tbody>
        </table>
      </div>

      <div class="card stack">
        <div class="grid g2" style="align-items:end">
          <label class="field">Document source<small>catalogue de l’Observatoire ; il doit être publié par un validateur avant l’envoi</small>
            <select v-model="choix.document"><option value="">Créer « Saisie en ligne des indicateurs – Région de {{ regionNom }} »</option>
              <option v-for="d in documents" :key="d.id" :value="String(d.id)">{{ d.titre }}{{ d.etat === 'brouillon' ? ' (brouillon)' : '' }}</option></select></label>
          <div class="row" style="justify-content:flex-end">
            <button class="btn" type="button" :disabled="occupe || !aEnvoyer.length" @click="remplir">Annuler les modifications</button>
            <button class="btn pri" type="button" :disabled="occupe || !aEnvoyer.length || !!erreurs.length" @click="deposer">{{ occupe ? 'Dépôt…' : `Déposer ${aEnvoyer.length} valeur(s)` }}</button>
          </div>
        </div>
        <p v-if="docChoisi?.etat === 'brouillon'" class="small muted" style="margin:0">Le document choisi est en brouillon : les valeurs pourront être validées, mais l’envoi attendra sa publication (Documents).</p>
        <p v-if="message" class="notice" :class="message.type === 'ok' ? 'explain' : 'warn'" role="status">{{ message.texte }}</p>
      </div>
    </template>
  </div>
</template>

<style scoped>
.saisie table{min-width:760px}
.saisie td{vertical-align:middle}
.saisie td .mono{margin-right:6px}
.saisie input,.saisie select{width:100%;min-width:90px;font:inherit;font-size:14px;padding:6px 8px;border:1px solid var(--line);border-radius:6px;background:var(--surface-000);color:var(--ink)}
.saisie input.num{text-align:right;max-width:110px;margin-left:auto;display:block}
.saisie tr.dep td{background:var(--surface-100);font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:var(--ink-muted);padding-block:6px}
.saisie tr.modif td{background:color-mix(in srgb,var(--brand) 6%,transparent)}
.saisie tr.err td{background:var(--danger-soft)}
.saisie thead th{position:sticky;top:0;z-index:1}
</style>
