<script setup lang="ts">
// Catalogue des documents de l'Observatoire (contenus_documents) : sources des imports, rapports,
// études, jeux de données. Saisi ici (ou dans Directus › Contenus › Documents) ; un document publié
// apparaît sur la page Documents du site et sa copie est publiée dans vie-publique à l'envoi des
// données qui le citent (ou avec « Publier dans vie-publique »).
definePageMeta({ layout: 'gestion', middleware: 'gestion' })
useHead({ title: 'Documents · Espace gestion ONDDL' })
const { api, tout, declencher, peutValider } = useGestion()
const TYPES = ['Synthèse régionale', 'Jeu de données', 'Compte administratif', 'Budget', 'Rapport', 'Étude', 'Enquête', 'Présentation', 'Texte officiel', 'Contribution', 'Article', 'Répertoire', 'Analyse', 'Méthode']
const THEMES_DOC = ['Finances locales', 'Gouvernance', 'Référentiel', 'Démographie', 'Compétences transférées', 'Services sociaux de base', 'Décentralisation', 'Économie', 'Transparence', 'Développement local']
const ETATS_DOC: Record<string, { libelle: string, badge: string }> = {
  brouillon: { libelle: 'Brouillon', badge: 'b-absente' }, publie: { libelle: 'Publié', badge: 'b-validee' }, archive: { libelle: 'Archivé', badge: 'b-non_collectee' }
}
const docs = ref<any[]>([])
const usages = ref<Record<number, number>>({})
const regions = ref<any[]>([])
const filtre = reactive({ q: '', etat: '', type: '' })
const message = ref<{ type: 'ok' | 'err', texte: string } | null>(null)
const occupe = ref(false)
const edition = ref<any>(null)
const fichierNouveau = ref<File | null>(null)

async function charger() {
  docs.value = await tout('contenus_documents', { fields: 'id,titre,slug,type,theme,producteur,annee,zone,region,description,pages,url_externe,conditions,etat,vp_document,vp_publie_le,vp_lien,fichier.id,fichier.filename_download,fichier.filesize,fichier.type', sort: '-id' })
  const u = await api<any[]>('items/atelier_imports', { query: { 'aggregate[count]': '*', 'groupBy[]': 'document' } })
  usages.value = Object.fromEntries(u.filter((x) => x.document).map((x) => [x.document, Number(x.count)]))
}
onMounted(async () => {
  try {
    regions.value = await api('items/miroir_entites', { query: { fields: 'id,name_current', 'filter[level][_eq]': 'region', sort: 'name_current', limit: -1 } })
    await charger()
  } catch (e: any) { message.value = { type: 'err', texte: e.message } }
})
const liste = computed(() => {
  const q = normLibre(filtre.q)
  return docs.value.filter((d) => (!filtre.etat || d.etat === filtre.etat) && (!filtre.type || d.type === filtre.type)
    && (!q || normLibre(`${d.titre} ${d.producteur ?? ''} ${d.zone ?? ''}`).includes(q)))
})
// Pagination
const PAR_PAGE = 20
const page = ref(1)
const pages = computed(() => Math.max(1, Math.ceil(liste.value.length / PAR_PAGE)))
const affiches = computed(() => liste.value.slice((page.value - 1) * PAR_PAGE, page.value * PAR_PAGE))
watch(() => [filtre.q, filtre.etat, filtre.type], () => { page.value = 1 })
watch(pages, (n) => { if (page.value > n) page.value = n })
// Aperçu du fichier
const apercu = ref<any>(null)
const slugDe = (s: string) => normLibre(s).replace(/ /g, '-').slice(0, 90)
function nouveau() {
  fichierNouveau.value = null
  edition.value = { titre: '', slug: '', type: 'Rapport', theme: '', producteur: '', annee: new Date().getFullYear(), zone: 'National', region: '', description: '', pages: null, url_externe: '', conditions: '', etat: 'brouillon' }
}
function modifier(d: any) { fichierNouveau.value = null; edition.value = { ...d, region: d.region ?? '' } }
watch(() => edition.value?.titre, (t) => { if (edition.value && !edition.value.id && t) edition.value.slug = slugDe(t) })

async function enregistrer(etat?: string) {
  const e = edition.value
  if (!e.titre?.trim() || !e.slug?.trim() || !e.type) { message.value = { type: 'err', texte: 'Titre, identifiant et type sont obligatoires.' }; return }
  occupe.value = true; message.value = null
  try {
    let fichier = e.fichier?.id ?? e.fichier ?? null
    if (fichierNouveau.value) {
      const form = new FormData()
      form.append('title', e.titre)
      form.append('file', fichierNouveau.value, fichierNouveau.value.name)
      fichier = (await $fetch<{ data: { id: string } }>('/api/gestion/directus/files', { method: 'POST', body: form })).data.id
    }
    const corps = { titre: e.titre.trim(), slug: e.slug.trim(), type: e.type, theme: e.theme || null, producteur: e.producteur || null,
      annee: e.annee ? Number(e.annee) : null, zone: e.zone || 'National', region: e.region ? Number(e.region) : null,
      description: e.description || null, pages: e.pages ? Number(e.pages) : null, url_externe: e.url_externe || null,
      conditions: e.conditions || null, fichier, etat: etat ?? e.etat }
    if (e.id) await api(`items/contenus_documents/${e.id}`, { method: 'PATCH', body: corps })
    else await api('items/contenus_documents', { method: 'POST', body: corps })
    message.value = { type: 'ok', texte: `« ${corps.titre} » enregistré (${ETATS_DOC[corps.etat].libelle.toLowerCase()}).` }
    edition.value = null
    await charger()
  } catch (err: any) { message.value = { type: 'err', texte: err.message } } finally { occupe.value = false }
}
async function copieVp(d: any) {
  occupe.value = true; message.value = null
  try {
    await declencher('Publier dans vie-publique', 'contenus_documents', [d.id])
    message.value = { type: 'ok', texte: `Copie de « ${d.titre} » envoyée à vie-publique ; elle apparaît ici dans quelques secondes.` }
    setTimeout(charger, 4000)
  } catch (err: any) { message.value = { type: 'err', texte: err.message } } finally { occupe.value = false }
}
const taille = (o?: number) => (!o ? '' : o >= 1048576 ? `${(o / 1048576).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo` : `${Math.max(1, Math.round(o / 1024))} Ko`)
</script>

<template>
  <div class="stack l">
    <div class="row" style="justify-content:space-between;align-items:flex-end">
      <div class="stack"><h1>Documents</h1><p class="muted" style="max-width:760px">Catalogue de l'Observatoire : sources des imports (synthèses régionales, comptes, jeux de données), rapports et études. Dès qu'un document est publié, sa copie (fiche et fichier) est créée dans vie-publique : c'est ce lien qu'affiche la page Documents du site, et c'est cette copie que citent les données envoyées.</p></div>
      <button class="btn pri" type="button" @click="nouveau">Ajouter un document</button>
    </div>
    <p v-if="message" class="notice" :class="message.type === 'ok' ? 'explain' : 'warn'" role="status">{{ message.texte }}</p>

    <form v-if="edition" class="card stack" style="border-color:var(--accent)" @submit.prevent="enregistrer()">
      <h3>{{ edition.id ? `Modifier « ${edition.titre} »` : 'Nouveau document' }}</h3>
      <div class="grid g3">
        <label class="field" style="grid-column:span 2">Titre<input v-model="edition.titre" required></label>
        <label class="field">Identifiant (adresse)<input v-model="edition.slug" required pattern="[a-z0-9-]+"></label>
        <label class="field">Type<input v-model="edition.type" list="types-doc" required><datalist id="types-doc"><option v-for="t in TYPES" :key="t" :value="t" /></datalist></label>
        <label class="field">Thème<input v-model="edition.theme" list="themes-doc"><datalist id="themes-doc"><option v-for="t in THEMES_DOC" :key="t" :value="t" /></datalist></label>
        <label class="field">Producteur<input v-model="edition.producteur" placeholder="ARD de Kolda, ANSD, ONDDL / ADL…"></label>
        <label class="field">Année<input v-model="edition.annee" type="number" min="1960" max="2100"></label>
        <label class="field">Territoire couvert<input v-model="edition.zone" placeholder="National, Kolda, Pôle Casamance…"></label>
        <label class="field">Région principale<select v-model="edition.region"><option value="">—</option><option v-for="r in regions" :key="r.id" :value="r.id">{{ r.name_current }}</option></select></label>
        <label class="field">Fichier<small>{{ edition.fichier?.filename_download ? `actuel : ${edition.fichier.filename_download}` : 'PDF, Excel…' }}</small><input type="file" @change="fichierNouveau = ($event.target as HTMLInputElement).files?.[0] ?? null"></label>
        <label class="field">Pages<input v-model="edition.pages" type="number" min="1"></label>
        <label class="field">Lien d'origine<input v-model="edition.url_externe" type="url"></label>
        <label class="field">Conditions de réutilisation<input v-model="edition.conditions" placeholder="Licence ouverte, à préciser par le producteur…"></label>
        <label class="field" style="grid-column:1 / -1">Description<textarea v-model="edition.description" rows="2" /></label>
      </div>
      <div class="row">
        <button class="btn" type="submit" :disabled="occupe">Enregistrer{{ edition.etat === 'publie' ? '' : ' en brouillon' }}</button>
        <button v-if="peutValider && edition.etat !== 'publie'" class="btn pri" type="button" :disabled="occupe" @click="enregistrer('publie')">Enregistrer et publier</button>
        <button v-if="peutValider && edition.id && edition.etat === 'publie'" class="btn" type="button" :disabled="occupe" @click="enregistrer('archive')">Archiver</button>
        <button class="btn" type="button" @click="edition = null">Annuler</button>
        <span v-if="!peutValider" class="cap">La publication est réservée aux validateurs.</span>
      </div>
    </form>

    <div class="row">
      <label class="field" style="flex:1;min-width:240px">Rechercher<input v-model="filtre.q" type="search" placeholder="Titre, producteur, territoire"></label>
      <label class="field">Type<select v-model="filtre.type"><option value="">Tous</option><option v-for="t in TYPES" :key="t">{{ t }}</option></select></label>
      <label class="field">État<select v-model="filtre.etat"><option value="">Tous</option><option v-for="(e, k) in ETATS_DOC" :key="k" :value="k">{{ e.libelle }}</option></select></label>
    </div>
    <p class="cap">{{ liste.length }} documents{{ pages > 1 ? ` · page ${page} sur ${pages}` : '' }}</p>
    <div class="tbl"><table>
      <thead><tr><th>Titre</th><th>Producteur</th><th>Année</th><th>Type</th><th>Territoire</th><th>État</th><th>Copie vie-publique</th><th /></tr></thead>
      <tbody>
        <tr v-for="d in affiches" :key="d.id">
          <td><b>{{ d.titre }}</b><div class="cap"><template v-if="d.fichier">{{ d.fichier.filename_download }}</template><template v-else>Sans fichier</template>{{ d.fichier ? ` · ${taille(d.fichier.filesize)}` : '' }}<template v-if="usages[d.id]"> · source de {{ usages[d.id] }} import(s)</template></div></td>
          <td class="small">{{ d.producteur }}</td><td>{{ d.annee ?? '' }}</td><td class="small">{{ d.type }}</td><td class="small">{{ d.zone }}</td>
          <td><span class="badge" :class="ETATS_DOC[d.etat]?.badge">{{ ETATS_DOC[d.etat]?.libelle }}</span></td>
          <td class="small"><template v-if="d.vp_document"><a v-if="d.vp_lien" :href="d.vp_lien" target="_blank" rel="noopener">n° {{ d.vp_document }}</a><template v-else>n° {{ d.vp_document }}</template><div class="cap">{{ dateHeure(d.vp_publie_le) }}</div></template><span v-else class="muted">{{ d.etat === 'publie' ? 'en cours…' : '—' }}</span></td>
          <td>
            <div class="actions-doc">
              <button v-if="d.fichier" class="btn sm" type="button" @click="apercu = d">Aperçu</button>
              <button class="btn sm" type="button" @click="modifier(d)">Modifier</button>
              <button v-if="peutValider && d.etat === 'publie'" class="btn sm" type="button" :disabled="occupe"
                :title="d.vp_document ? 'Mettre à jour la copie dans vie-publique' : 'Créer la copie dans vie-publique'" @click="copieVp(d)">{{ d.vp_document ? 'Recopier dans VP' : 'Copier dans VP' }}</button>
            </div>
          </td>
        </tr>
        <tr v-if="!liste.length"><td colspan="8" class="muted">Aucun document.</td></tr>
      </tbody>
    </table></div>
    <div v-if="pages > 1" class="pager">
      <button class="btn sm" type="button" :disabled="page === 1" @click="page = 1">«</button>
      <button class="btn sm" type="button" :disabled="page === 1" @click="page--">Précédent</button>
      <span class="small">Page {{ page }} / {{ pages }}</span>
      <button class="btn sm" type="button" :disabled="page >= pages" @click="page++">Suivant</button>
      <button class="btn sm" type="button" :disabled="page >= pages" @click="page = pages">»</button>
    </div>
    <ApercuDocument :doc="apercu" @fermer="apercu = null" />
  </div>
</template>

<style scoped>
/* Actions sur une seule ligne, jamais coupées (le tableau défile horizontalement sur petit écran) */
.actions-doc { display: flex; justify-content: flex-end; gap: 6px; min-width: max-content; }
.actions-doc .btn { justify-content: center; white-space: nowrap; }
</style>
