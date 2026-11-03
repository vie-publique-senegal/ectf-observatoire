<script setup lang="ts">
definePageMeta({ layout: 'gestion', middleware: 'gestion' })
useHead({ title: 'Indicateurs · Espace gestion ONDDL' })
const { api, declencher, peutValider } = useGestion()
const catalogue = ref<any[]>([])
const regions = ref<any[]>([])
const region = ref('')
const message = ref<{ type: 'ok' | 'err', texte: string } | null>(null)
const occupe = ref(false)
const MODES: Record<string, string> = { calcule: 'Calculé', saisi: 'Saisi (gabarit)', reference: 'Lu dans vie-publique' }
async function charger() {
  catalogue.value = await api('items/atelier_indicateurs', { query: { fields: 'id,code,label,mode,unit,etat,envoye_le,formule', sort: 'code', limit: -1 } })
}
onMounted(async () => {
  try {
    regions.value = await api('items/miroir_entites', { query: { fields: 'id,name_current', 'filter[level][_eq]': 'region', sort: 'name_current', limit: -1 } })
    await charger()
  } catch (e: any) { message.value = { type: 'err', texte: e.message } }
})
async function faire(fn: () => Promise<string>) {
  occupe.value = true; message.value = null
  try { message.value = { type: 'ok', texte: await fn() }; await charger() } catch (e: any) { message.value = { type: 'err', texte: e.message } } finally { occupe.value = false }
}
const valider = (i: any) => faire(async () => { await api(`items/atelier_indicateurs/${i.id}`, { method: 'PATCH', body: { etat: 'valide' } }); return `${i.code} validé.` })
const calculer = () => faire(async () => {
  await declencher('Calculer les indicateurs', 'miroir_entites', [Number(region.value)])
  return 'Calcul lancé : un nouvel import « Indicateurs » apparaît dans quelques secondes dans la liste des imports, avec son classeur de calcul.'
})
const envoyerCatalogue = () => faire(async () => {
  await declencher('Envoyer le catalogue à vie-publique', 'atelier_indicateurs', [])
  return 'Envoi du catalogue lancé : résultat dans le journal des envois.'
})
</script>

<template>
  <div class="stack l">
    <div class="stack">
      <h1>Indicateurs</h1>
      <p class="muted">Catalogue du premier lot. Un indicateur doit être validé avant que ses valeurs partent vers vie-publique.</p>
    </div>
    <p v-if="message" class="notice" :class="message.type === 'ok' ? 'explain' : 'warn'" role="status">{{ message.texte }}</p>
    <div class="grid g2">
      <div class="card stack">
        <h3>Calculer les indicateurs financiers</h3>
        <p class="small muted">IND-02 à IND-08 et IND-13 à IND-17, à partir des finances validées de la région. Seules les années dont toutes les lignes sont validées sont calculées.</p>
        <div class="row" style="align-items:flex-end">
          <label class="field">Région<select v-model="region"><option value="" disabled>Choisir…</option><option v-for="r in regions" :key="r.id" :value="r.id">{{ r.name_current }}</option></select></label>
          <button class="btn pri" type="button" :disabled="occupe || !region" @click="calculer"><Icone nom="calcul" />Calculer</button>
        </div>
      </div>
      <div class="card stack">
        <h3>Saisir les autres indicateurs</h3>
        <p class="small muted">IND-09 à IND-11 et les équipements (IND-18 à IND-20) se saisissent en ligne, collectivité par collectivité, ou dans le gabarit indicateurs déposé comme un import « Indicateurs ».</p>
        <div class="row"><NuxtLink to="/gestion/saisie" class="btn pri">Saisie en ligne</NuxtLink><NuxtLink to="/gestion/imports" class="btn">Déposer un gabarit</NuxtLink>
          <button v-if="peutValider" class="btn" type="button" :disabled="occupe" @click="envoyerCatalogue"><Icone nom="envoi" />Envoyer le catalogue</button></div>
      </div>
    </div>
    <div class="tbl">
      <table>
        <thead><tr><th>Code</th><th>Indicateur</th><th>Production</th><th>Unité</th><th>État</th><th>Envoyé</th><th /></tr></thead>
        <tbody>
          <tr v-for="i in catalogue" :key="i.id">
            <td class="mono">{{ i.code }}</td><td><b>{{ i.label }}</b><div class="cap" style="max-width:520px">{{ i.formule }}</div></td>
            <td class="small">{{ MODES[i.mode] }}</td><td class="small">{{ i.unit ?? '—' }}</td>
            <td><span class="badge" :class="i.etat === 'valide' ? 'b-validee' : 'b-absente'">{{ i.etat === 'valide' ? 'Validé' : 'Brouillon' }}</span></td>
            <td class="small nowrap">{{ i.envoye_le ? dateHeure(i.envoye_le) : '—' }}</td>
            <td><button v-if="peutValider && i.etat !== 'valide'" class="btn sm" type="button" :disabled="occupe" @click="valider(i)">Valider</button></td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
