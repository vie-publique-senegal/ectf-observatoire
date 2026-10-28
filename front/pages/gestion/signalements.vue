<script setup lang="ts">
// Signalements (vue « signalements » du POC) : erreurs signalées et propositions pour l'annuaire,
// déposées depuis le site public. Reçu → Pris en charge → En vérification producteur → Corrigé / Non retenu.
definePageMeta({ layout: 'gestion', middleware: 'gestion' })
useHead({ title: 'Signalements · Espace gestion ONDDL' })
const { api, tout, peutValider } = useGestion()
const ST = ['recu', 'pris_en_charge', 'verification', 'corrige', 'non_retenu']
const tickets = ref<any[]>([])
const message = ref<{ type: 'ok' | 'err', texte: string } | null>(null)
const reponse = ref<Record<number, string>>({})
const ouverts = useState<number>('signalements-ouverts', () => 0)
const filtre = ref('en_cours')

async function charger() {
  const q: Record<string, any> = { fields: peutValider.value ? '*,entity.slug,entity.name_current' : 'id,type,objet,indicateur,message,proposition,statut,reponse,date_created,date_updated,entity.slug,entity.name_current', sort: '-id' }
  if (filtre.value === 'en_cours') q['filter[statut][_in]'] = 'recu,pris_en_charge,verification'
  tickets.value = await tout('atelier_signalements', q)
  const s = await api<any[]>('items/atelier_signalements', { query: { 'aggregate[count]': '*', 'filter[statut][_in]': 'recu,pris_en_charge,verification' } })
  ouverts.value = Number(s?.[0]?.count ?? 0)
}
onMounted(() => charger().catch((e) => (message.value = { type: 'err', texte: e.message })))
watch(filtre, () => charger())

const numero = (x: any) => `SIG-${String(x.id).padStart(4, '0')}`
const suivant = (x: any) => ST[ST.indexOf(x.statut) + 1]
async function passer(x: any, statut: string) {
  if (statut === 'non_retenu' && !reponse.value[x.id]?.trim()) { message.value = { type: 'err', texte: 'Une réponse motivée est obligatoire pour « Non retenu ».' }; return }
  try {
    await api(`items/atelier_signalements/${x.id}`, { method: 'PATCH', body: { statut, ...(reponse.value[x.id]?.trim() ? { reponse: reponse.value[x.id].trim() } : {}) } })
    message.value = { type: 'ok', texte: `Signalement ${numero(x)} : ${STATUTS_SIGNALEMENT[statut].libelle}` }
    await charger()
  } catch (e: any) { message.value = { type: 'err', texte: e.message } }
}
const delai = (x: any) => Math.floor((Date.now() - new Date(x.date_created).getTime()) / 86_400_000)
</script>

<template>
  <div class="stack l">
    <div class="stack"><h1>Signalements</h1><p class="muted">Reçu → Pris en charge (≤ 5 jours ouvrés) → En vérification producteur → Corrigé ou Non retenu (réponse motivée ≤ 15 jours ouvrés).</p></div>
    <p v-if="message" class="notice" :class="message.type === 'ok' ? 'explain' : 'warn'" role="status">{{ message.texte }}</p>
    <div class="row"><label class="field">Afficher<select v-model="filtre"><option value="en_cours">En cours</option><option value="tous">Tous</option></select></label></div>
    <div v-if="tickets.length" class="tbl"><table>
      <thead><tr><th>N°</th><th>Objet</th><th>Message</th><th>Reçu le</th><th>Statut</th><th>Action</th></tr></thead>
      <tbody>
        <tr v-for="x in tickets" :key="x.id">
          <td class="mono">{{ numero(x) }}</td>
          <td><b>{{ x.objet }}</b><div class="cap">{{ x.type === 'maire' ? 'Annuaire des maires' : 'Erreur sur une donnée' }}<template v-if="x.entity"> · <NuxtLink :to="`/territoires/${x.entity.slug}`">fiche</NuxtLink></template></div></td>
          <td class="small" style="max-width:420px">{{ x.message }}<div v-if="x.courriel" class="cap">Contact : {{ x.courriel }}</div><div v-if="x.reponse" class="cap">Réponse : {{ x.reponse }}</div></td>
          <td class="small nowrap">{{ dateHeure(x.date_created) }}<div v-if="['recu'].includes(x.statut)" class="cap" :style="delai(x) > 5 ? 'color:var(--danger)' : ''">depuis {{ delai(x) }} j</div></td>
          <td><span class="badge" :class="STATUTS_SIGNALEMENT[x.statut]?.badge">{{ STATUTS_SIGNALEMENT[x.statut]?.libelle }}</span></td>
          <td style="min-width:220px">
            <template v-if="ST.indexOf(x.statut) < 3">
              <button class="btn sm" type="button" @click="passer(x, suivant(x))">{{ suivant(x) === 'corrige' ? 'Marquer corrigé' : `Passer à « ${STATUTS_SIGNALEMENT[suivant(x)].libelle} »` }}</button>
              <input v-model="reponse[x.id]" placeholder="Réponse au signalant" style="width:100%;margin:6px 0;border:1px solid var(--line-strong);border-radius:var(--r-sm);padding:4px 8px">
              <button class="btn sm" type="button" @click="passer(x, 'non_retenu')">Non retenu</button>
            </template>
          </td>
        </tr>
      </tbody>
    </table></div>
    <div v-else class="card stack" style="align-items:flex-start"><h3>Aucun signalement {{ filtre === 'en_cours' ? 'en cours' : 'pour l’instant' }}</h3><p class="muted">Sur le site public, « Signaler une erreur » (fiche d'une collectivité) et « Proposer une mise à jour » (annuaire des maires) déposent ici un signalement rattaché à la donnée.</p><NuxtLink to="/territoires" class="btn">Ouvrir le site public</NuxtLink></div>
    <p class="cap">Les coordonnées du signalant ne sont visibles que par les validateurs et administrateurs.</p>
  </div>
</template>
