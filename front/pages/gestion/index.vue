<script setup lang="ts">
// Tableau de bord interne (vue « tableau » du POC) : imports et alertes de l'atelier, couverture
// publiée (jeu de données du site public), communes pilotes, signalements en cours.
definePageMeta({ layout: 'gestion', middleware: 'gestion' })
useHead({ title: 'Tableau de bord · Espace gestion ONDDL' })
const { api, tout } = useGestion()
const { pret, app } = usePortail()
const erreur = ref('')
const imports = ref<any[]>([])
const alertes = ref({ ouvertes: 0, parRegion: {} as Record<string, number> })
const ouverts = useState<number>('signalements-ouverts', () => 0)
const parEtat = ref<Record<string, number>>({})

onMounted(async () => {
  try {
    imports.value = await tout('atelier_imports', { fields: 'id,statut,rapport,region.name_current' })
    const regionImport = new Map(imports.value.map((i) => [i.id, i.region?.name_current ?? '']))
    const a = await tout<any>('atelier_anomalies', { fields: 'import', 'filter[statut][_eq]': 'ouverte' })
    const parRegion: Record<string, number> = {}
    a.forEach((x) => { const r = regionImport.get(x.import) ?? ''; parRegion[r] = (parRegion[r] ?? 0) + 1 })
    alertes.value = { ouvertes: a.length, parRegion }
    const s = await api<any[]>('items/atelier_signalements', { query: { 'aggregate[count]': '*', 'filter[statut][_in]': 'recu,pris_en_charge,verification' } })
    ouverts.value = Number(s?.[0]?.count ?? 0)
    for (const t of Object.values(THEMES)) {
      const r = await api<any[]>(`items/${t.collection}`, { query: { 'aggregate[count]': '*', 'groupBy[]': 'etat' } })
      r.forEach((x) => { parEtat.value[x.etat] = (parEtat.value[x.etat] ?? 0) + Number(x.count) })
    }
  } catch (e: any) { erreur.value = e.message }
})

// Cellules rejetées ou normalisées : somme des anomalies relevées par les traitements (rapport des imports)
const lect = computed(() => imports.value.reduce((s, i) => s + Object.values<number>(i.rapport?.anomalies ?? {}).reduce((a, b) => a + b, 0), 0))
const P = computed(() => (pret.value ? app() : null))
const rows = computed(() => {
  const a = P.value
  if (!a) return []
  const regs: string[] = a.REGIONS.filter((r: string) => (a.regCommunes[r] ?? []).some((id: string) => a.O[id]) || alertes.value.parRegion[r])
  return regs.map((r) => {
    const ids: string[] = a.regCommunes[r] ?? []
    let fin = 0, gov = 0
    ids.forEach((id) => {
      const o = a.O[id]; if (!o) return
      if (o['IND-02'] && Object.values<any>(o['IND-02']).some((x) => x.v != null)) fin++
      if (o['GOV-PERS'] || o['GOV-ELUS']) gov++
    })
    return { r, N: ids.length, fin, ver: alertes.value.parRegion[r] ?? 0, gov }
  })
})
const pilot = computed(() => (P.value ? P.value.PILOTES : []))
const ok = computed(() => pilot.value.filter((t: any) => P.value.coverage(t.id) >= 8).length)
const derniere = (t: any) => P.value.latest(t.id, 'IND-02')
</script>

<template>
  <div class="stack l">
    <h1>Tableau de bord interne</h1>
    <p v-if="erreur" class="notice warn">{{ erreur }}</p>
    <div class="grid g4">
      <div class="kpi"><span class="fig">{{ nb(lect) }}</span><span class="lbl">cellules rejetées ou normalisées à l'import</span><span class="cap">{{ nb(imports.length) }} fichiers analysés</span></div>
      <NuxtLink to="/gestion/alertes" class="kpi" style="text-decoration:none;color:inherit"><span class="fig" style="color:var(--warning)">{{ nb(alertes.ouvertes) }}</span><span class="lbl">alertes de cohérence ouvertes</span><span class="cap">jamais corrigées automatiquement</span></NuxtLink>
      <div class="kpi"><span class="fig">{{ ok }}/{{ pilot.length }}</span><span class="lbl">communes pilotes au seuil de 8/12</span><span class="cap">IND-09, 10, 12 restent à collecter</span></div>
      <NuxtLink to="/gestion/signalements" class="kpi" style="text-decoration:none;color:inherit"><span class="fig">{{ ouverts }}</span><span class="lbl">signalements en cours</span><span class="cap">prise en charge ≤ 5 jours ouvrés</span></NuxtLink>
    </div>
    <div class="row small muted" style="gap:18px">
      <span>Lignes dans l'atelier :</span>
      <NuxtLink to="/gestion/validation"><b>{{ nb(parEtat.brouillon ?? 0) }}</b> en brouillon</NuxtLink>
      <NuxtLink to="/gestion/validation"><b>{{ nb(parEtat.a_valider ?? 0) }}</b> à vérifier</NuxtLink>
      <span><b>{{ nb(parEtat.valide ?? 0) }}</b> validées</span>
      <span><b>{{ nb(parEtat.rejete ?? 0) }}</b> rejetées</span>
    </div>
    <p v-if="!pret" class="chargement">Chargement de la couverture publiée…</p>
    <template v-else>
      <div class="tbl"><table><caption>Couverture publiée par région (communes)</caption>
        <thead><tr><th>Région</th><th class="n">Communes</th><th>Finances renseignées</th><th class="n">Alertes ouvertes</th><th>Gouvernance renseignée</th></tr></thead>
        <tbody>
          <tr v-for="x in rows" :key="x.r"><td><b>{{ x.r }}</b></td><td class="n">{{ x.N }}</td>
            <td><div class="row" style="gap:8px"><div class="bar-mini" style="width:120px"><i :style="{ width: (x.N ? 100 * x.fin / x.N : 0) + '%' }" /></div><span class="num small">{{ x.fin }}/{{ x.N }}</span></div></td>
            <td class="n">{{ x.ver }}</td>
            <td><div class="row" style="gap:8px"><div class="bar-mini" style="width:120px"><i :style="{ width: (x.N ? 100 * x.gov / x.N : 0) + '%' }" /></div><span class="num small">{{ x.gov }}/{{ x.N }}</span></div></td></tr>
          <tr v-if="!rows.length"><td colspan="5" class="muted">Aucune donnée publiée pour l'instant.</td></tr>
        </tbody></table></div>
      <div class="tbl"><table><caption>Couverture des {{ pilot.length }} communes pilotes</caption>
        <thead><tr><th>Commune</th><th>Région</th><th class="n">Indicateurs</th><th>Seuil 8/12</th><th>Dernier exercice financier</th></tr></thead>
        <tbody>
          <tr v-for="t in pilot" :key="t.id" class="click" @click="navigateTo(`/territoires/${t.id}`)">
            <td><b>{{ t.n }}</b></td><td>{{ t.r }}</td><td class="n">{{ P.coverage(t.id) }}/12</td>
            <td><span v-if="P.coverage(t.id) >= 8" class="badge b-validee"><Ic n="check" />Atteint</span><span v-else class="badge b-a_verifier"><Ic n="alert" />Non atteint</span></td>
            <td><template v-if="derniere(t)">{{ derniere(t).y }} · {{ P.ST[derniere(t).s][0] }}</template><span v-else class="muted">Donnée absente</span></td>
          </tr>
        </tbody></table></div>
    </template>
  </div>
</template>
