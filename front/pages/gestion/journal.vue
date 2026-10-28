<script setup lang="ts">
// Journal des modifications (vue « journal » du POC) : activité Directus sur les collections de
// l'atelier (auteur, date, champs modifiés), plus les envois à vie-publique.
definePageMeta({ layout: 'gestion', middleware: 'gestion' })
useHead({ title: 'Journal · Espace gestion ONDDL' })
const { api } = useGestion()
const log = ref<any[]>([])
const users = ref<Record<string, string>>({})
const erreur = ref('')
const LIBELLES: Record<string, string> = {
  atelier_imports: 'import', atelier_lignes_finances: 'ligne de finances', atelier_lignes_gouvernance: 'ligne de gouvernance',
  atelier_lignes_valeurs: 'valeur d’indicateur', atelier_anomalies: 'anomalie', atelier_correspondances: 'correspondance',
  atelier_envois: 'envoi à vie-publique', atelier_indicateurs: 'indicateur', atelier_signalements: 'signalement'
}
const ACTIONS: Record<string, string> = { create: 'création', update: 'modification', delete: 'suppression', run: 'exécution' }

onMounted(async () => {
  try {
    const a = await api<any[]>('activity', { query: { fields: 'id,action,user,timestamp,collection,item,revisions.delta', 'filter[collection][_starts_with]': 'atelier_', sort: '-timestamp', limit: 300 } })
    const ids = [...new Set(a.map((x) => x.user).filter(Boolean))]
    if (ids.length) {
      const u = await api<any[]>('users', { query: { fields: 'id,first_name,last_name,email', 'filter[id][_in]': ids.join(','), limit: -1 } })
      users.value = Object.fromEntries(u.map((x) => [x.id, [x.first_name, x.last_name].filter(Boolean).join(' ') || x.email]))
    }
    log.value = a
  } catch (e: any) { erreur.value = e.message }
})
// Les actions groupées (ex. 500 lignes proposées d'un coup) forment une seule entrée
const entrees = computed(() => {
  const out: any[] = []
  for (const l of log.value) {
    const d = l.revisions?.[0]?.delta ?? {}
    const cle = [l.user, l.collection, l.action, d.etat ?? d.statut ?? '', String(l.timestamp).slice(0, 16)].join('|')
    const der = out[out.length - 1]
    if (der && der.cle === cle) { der.n++; der.items.push(l.item) } else out.push({ ...l, cle, n: 1, items: [l.item] })
  }
  return out
})
function texte(l: any) {
  const delta = l.revisions?.[0]?.delta ?? {}
  const champs = Object.entries(delta).filter(([k]) => !['date_updated', 'user_updated'].includes(k))
  const etat = delta.etat ? ` → ${ETATS[delta.etat]?.libelle ?? delta.etat}` : delta.statut ? ` → ${({ atelier_signalements: STATUTS_SIGNALEMENT, atelier_imports: STATUTS_IMPORT, atelier_envois: STATUTS_ENVOI } as Record<string, any>)[l.collection]?.[delta.statut]?.libelle ?? delta.statut}` : ''
  const det = !etat && l.action === 'update' && champs.length ? ` (${champs.slice(0, 4).map(([k]) => k).join(', ')})` : ''
  const quoi = l.n > 1 ? `${l.n} × ${LIBELLES[l.collection] ?? l.collection} (#${Math.min(...l.items.map(Number))} à #${Math.max(...l.items.map(Number))})` : `${LIBELLES[l.collection] ?? l.collection} #${l.item}`
  return `${ACTIONS[l.action] ?? l.action} · ${quoi}${etat}${det}`
}
</script>

<template>
  <div class="stack l">
    <h1>Journal des modifications</h1>
    <p class="muted">Toute modification conserve la valeur précédente (révisions Directus), l'auteur et la date. Les 300 dernières actions sur l'atelier sont listées ; les envois ont leur propre <NuxtLink to="/gestion/envois">journal des envois</NuxtLink>.</p>
    <p v-if="erreur" class="notice warn">{{ erreur }}</p>
    <ul v-if="log.length" class="log card">
      <li v-for="l in entrees" :key="l.id"><span class="cap">{{ new Date(l.timestamp).toLocaleString('fr-FR') }}</span> · <b>{{ users[l.user] ?? (l.user ? 'Compte technique' : 'Système') }}</b> · {{ texte(l) }}</li>
    </ul>
    <p v-else-if="!erreur" class="card muted">Aucune action enregistrée pour l'instant.</p>
  </div>
</template>
