<script setup lang="ts">
// Aperçu du fichier d'un document du catalogue, lu dans l'atelier via la passerelle de l'espace
// gestion : PDF et images affichés tels quels, classeurs Excel et CSV en tableau (feuille par
// feuille, 200 premières lignes), texte brut ; les autres formats se téléchargent.
const props = defineProps<{ doc: any | null }>()
const emit = defineEmits<{ fermer: [] }>()
const dlg = ref<HTMLDialogElement>()
const feuilles = ref<{ nom: string, lignes: any[][], total: number }[]>([])
const feuille = ref(0)
const texte = ref('')
const chargement = ref(false)
const erreur = ref('')
const MAX = 200

const fichier = computed(() => props.doc?.fichier ?? null)
const url = computed(() => (fichier.value ? `/api/gestion/directus/assets/${fichier.value.id}` : ''))
const nom = computed(() => fichier.value?.filename_download ?? '')
const ext = computed(() => nom.value.split('.').pop()?.toLowerCase() ?? '')
const genre = computed(() => {
  const t = fichier.value?.type ?? ''
  if (t === 'application/pdf' || ext.value === 'pdf') return 'pdf'
  if (t.startsWith('image/')) return 'image'
  if (['xlsx', 'xls', 'xlsb', 'xlsm', 'ods', 'csv'].includes(ext.value)) return 'classeur'
  if (t.startsWith('text/') || ['txt', 'md', 'json'].includes(ext.value)) return 'texte'
  return 'autre'
})

async function charger() {
  feuilles.value = []; texte.value = ''; erreur.value = ''; feuille.value = 0
  if (!fichier.value || !['classeur', 'texte'].includes(genre.value)) return
  chargement.value = true
  try {
    const r = await fetch(url.value)
    if (!r.ok) throw new Error(`fichier indisponible (${r.status})`)
    if (genre.value === 'texte') { texte.value = (await r.text()).slice(0, 200_000); return }
    const XLSX = await import('xlsx')
    const wb = XLSX.read(new Uint8Array(await r.arrayBuffer()), { type: 'array', cellDates: true, dense: true })
    feuilles.value = wb.SheetNames.map((n) => {
      const lignes = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[n], { header: 1, raw: false, blankrows: false, defval: '' })
      return { nom: n, lignes: lignes.slice(0, MAX), total: lignes.length }
    })
  } catch (e: any) { erreur.value = e.message } finally { chargement.value = false }
}

watch(() => props.doc, (d) => {
  if (d) { nextTick(() => dlg.value?.showModal()); charger() } else dlg.value?.close()
})
const largeur = (lignes: any[][]) => Math.max(0, ...lignes.map((l) => l.length))
</script>

<template>
  <dialog ref="dlg" class="apercu" @close="emit('fermer')">
    <div class="dlg-h">
      <div class="stack" style="gap:2px;min-width:0">
        <h2 style="font-size:19px">{{ doc?.titre }}</h2>
        <span class="cap">{{ nom }}</span>
      </div>
      <div class="row" style="gap:8px;flex-wrap:nowrap">
        <a v-if="fichier" class="btn sm" :href="`${url}?download`"><Ic n="dl" />Télécharger</a>
        <button class="btn sm" type="button" @click="dlg?.close()">Fermer</button>
      </div>
    </div>
    <div v-if="doc" class="dlg-b" style="max-height:78vh">
      <p v-if="!fichier" class="muted">Ce document n'a pas de fichier joint.</p>
      <iframe v-else-if="genre === 'pdf'" :src="url" title="Aperçu du PDF" style="width:100%;height:72vh;border:1px solid var(--line);border-radius:var(--r-md)" />
      <img v-else-if="genre === 'image'" :src="url" :alt="doc.titre" style="max-width:100%;height:auto">
      <p v-else-if="chargement" class="muted">Lecture du fichier…</p>
      <p v-else-if="erreur" class="notice warn">Aperçu impossible : {{ erreur }}</p>
      <pre v-else-if="genre === 'texte'" class="mono" style="white-space:pre-wrap;margin:0">{{ texte }}</pre>
      <template v-else-if="genre === 'classeur'">
        <div class="row" role="tablist" style="gap:6px">
          <button v-for="(f, i) in feuilles" :key="f.nom" class="chip" type="button" :aria-pressed="i === feuille" @click="feuille = i">{{ f.nom }}</button>
        </div>
        <div v-if="feuilles[feuille]" class="tbl" style="max-height:60vh;overflow:auto">
          <table>
            <tbody>
              <tr v-for="(l, i) in feuilles[feuille].lignes" :key="i">
                <td class="cap mono" style="position:sticky;left:0;background:var(--surface-100)">{{ i + 1 }}</td>
                <td v-for="j in largeur(feuilles[feuille].lignes)" :key="j" class="small nowrap">{{ l[j - 1] }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="feuilles[feuille]" class="cap">{{ Math.min(MAX, feuilles[feuille].total) }} lignes affichées sur {{ feuilles[feuille].total }} · {{ feuilles.length }} feuille(s)</p>
      </template>
      <p v-else class="muted">Pas d'aperçu pour ce format ({{ ext || 'inconnu' }}) : utilisez « Télécharger ».</p>
    </div>
  </dialog>
</template>

<style scoped>
.apercu { max-width: min(1200px, calc(100vw - 32px)); }
</style>
