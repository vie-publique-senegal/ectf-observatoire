// Jeu de données du portail public (format window.ONDDL_DATA hérité du POC V1), construit à partir
// des données réelles : les vues du portail sont celles du POC V1, seules les données changent.
//   T  collectivités (référentiel)           O  observations par collectivité, indicateur et année
//   SRC / NOTE  tables de chaînes indexées   geoDep / geoReg / mapH  fonds de carte du POC (geoBoundaries)
//   docs / datasets  catalogue documentaire  meta  version des données
// Tout vient des instantanés (donc de vie-publique), sauf les documents lus dans vie-publique.
import { createHash } from 'node:crypto'

interface LigneFinance { year: number, section: string, flow: string, nature_code: string, amount_planned: number | string | null, amount_executed: number | string | null, source_edition: string, source_document: number | null }
interface Gouv { year: number, council_sessions_held: number | null, extra_indicators: Record<string, number> | null, source_edition: string, source_document: number | null }
interface Valeur { indicator: number, year: number, value: number | string | null, value_code: string | null, note: string | null, evidence_url: string | null, evidence_date: string | null, source_edition: string, source_document: number | null }
interface Pop { year: number, population: number | null, observation_type: string, source_edition: string }
interface Ct {
  entite: { id: number, slug: string }
  obs_finances?: LigneFinance[]
  obs_governance?: Gouv[]
  obs_indicator_values?: Valeur[]
  population?: Pop[]
  maire?: { position_title: string | null, appointment_date: string | null, person: { full_name: string, slug: string } | null }[]
}

type Obs = Record<string, any>
const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v))
const norm = (s: string) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const PROPRES = new Set(['70', '71', '72', '73', '74'])
const r1 = (v: number) => Math.round(v * 10) / 10

function total(l: LigneFinance[], section: string, flow: string, attr: 'amount_planned' | 'amount_executed') {
  const g = l.filter((x) => x.section === section && x.flow === flow)
  const t = g.find((x) => x.nature_code === 'TOTAL' && num(x[attr]) !== null)
  if (t) return { v: num(t[attr]) as number, ok: true }
  const v = g.filter((x) => x.nature_code !== 'TOTAL' && num(x[attr]) !== null).map((x) => num(x[attr]) as number)
  return { v: v.reduce((a, b) => a + b, 0), ok: v.length > 0 }
}
function chap(l: LigneFinance[], section: string, flow: string, codes: Set<string>, attr: 'amount_planned' | 'amount_executed') {
  return l.filter((x) => x.section === section && x.flow === flow && codes.has(x.nature_code) && num(x[attr]) !== null)
    .reduce((a, x) => a + (num(x[attr]) as number), 0)
}

/** Grandeurs financières d'un exercice, mêmes règles que le calcul des indicateurs (services/donnees/importeurs/calcul.py). */
function grandeurs(l: LigneFinance[]) {
  const rf_e = total(l, 'fonctionnement', 'recettes', 'amount_executed'), ri_e = total(l, 'investissement', 'recettes', 'amount_executed')
  const rf_p = total(l, 'fonctionnement', 'recettes', 'amount_planned'), ri_p = total(l, 'investissement', 'recettes', 'amount_planned')
  const df_e = total(l, 'fonctionnement', 'depenses', 'amount_executed'), di_e = total(l, 'investissement', 'depenses', 'amount_executed')
  const df_p = total(l, 'fonctionnement', 'depenses', 'amount_planned'), di_p = total(l, 'investissement', 'depenses', 'amount_planned')
  const R12 = new Set(['12'])
  const rep_e = chap(l, 'fonctionnement', 'recettes', R12, 'amount_executed') + chap(l, 'investissement', 'recettes', R12, 'amount_executed')
  const rep_p = chap(l, 'fonctionnement', 'recettes', R12, 'amount_planned') + chap(l, 'investissement', 'recettes', R12, 'amount_planned')
  const fdd = chap(l, 'fonctionnement', 'recettes', new Set(['75']), 'amount_executed')
  const fect = chap(l, 'investissement', 'recettes', new Set(['10']), 'amount_executed')
  const prop_e = chap(l, 'fonctionnement', 'recettes', PROPRES, 'amount_executed')
  const prop_p = chap(l, 'fonctionnement', 'recettes', PROPRES, 'amount_planned')
  // Reports déduits de la section où ils figurent
  const rep_f = chap(l, 'fonctionnement', 'recettes', R12, 'amount_executed'), rep_i = chap(l, 'investissement', 'recettes', R12, 'amount_executed')
  const execute = rf_e.ok || ri_e.ok || df_e.ok || di_e.ok
  return {
    execute,
    d: {
      rec_p: rf_p.v + ri_p.v - rep_p, rec_e: rf_e.v + ri_e.v - rep_e, prop_e, prop_p, tr_e: fdd + fect, fdd, fect,
      rf_p: rf_p.v, rf_e: rf_e.v - rep_f, ri_p: ri_p.v, ri_e: ri_e.v - rep_i,
      df_p: df_p.v, df_e: df_e.v, di_p: di_p.v, di_e: di_e.v, dep_p: df_p.v + di_p.v, dep_e: df_e.v + di_e.v, rep_e
    }
  }
}

/** Tables de chaînes indexées (SRC, NOTE) comme dans le POC. */
function table() {
  const liste: string[] = [], index = new Map<string, number>()
  return {
    liste,
    id(s: string | null | undefined) {
      if (!s) return null
      let i = index.get(s)
      if (i === undefined) { i = liste.length; liste.push(s); index.set(s, i) }
      return i
    }
  }
}

async function parLots<T, R>(items: T[], n: number, f: (x: T) => Promise<R>) {
  const out: R[] = []
  for (let i = 0; i < items.length; i += n) out.push(...await Promise.all(items.slice(i, i + n).map(f)))
  return out
}

let cache: { cle: string, t: number, D: any, etag: string } | null = null

/** Catalogue des documents publiés, lu dans l'atelier (compte technique du front) ; les liens
 *  pointent vers la copie du document dans vie-publique. */
export async function documentsPublies() {
  const cfg = useRuntimeConfig()
  const vpPub = String(cfg.vpPublicUrl || '').replace(/\/+$/, '')
  try {
    const r = await $fetch<{ data: any[] }>(`${cfg.atelierUrl}/items/contenus_documents`, {
      headers: { Authorization: `Bearer ${cfg.atelierToken}` }, timeout: 5000,
      query: { 'filter[etat][_eq]': 'publie', limit: -1, sort: '-annee,titre',
        fields: 'id,titre,slug,type,theme,producteur,annee,zone,pages,url_externe,conditions,description,vp_lien,vp_fichier,fichier.id,fichier.filename_download,fichier.filesize' }
    })
    return r.data.map((d) => {
      const o = Number(d.fichier?.filesize ?? 0)
      const taille = !o ? '' : o >= 1048576 ? ` · ${(o / 1048576).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo` : ` · ${Math.max(1, Math.round(o / 1024))} Ko`
      return {
        t: d.titre, p: d.producteur || 'Non précisé', y: d.annee ?? null, ty: d.type || 'Document', th: d.theme || 'Autre', z: d.zone || 'National',
        pg: d.pages ?? null, f: d.fichier ? `${d.fichier.filename_download}${taille}` : (d.url_externe ? 'Lien externe' : 'Sans fichier'),
        // Fichier joint : lien direct vers la copie vie-publique (VP_PUBLIC_URL/assets/<vp_fichier>), recalculé
        // ici plutôt que repris de vp_lien, figé au moment de la publication (« /assets/<uuid> » quand
        // VP_PUBLIC_URL était vide, d'où une 404 sur le portail). Sans adresse publique vie-publique, le
        // portail sert le fichier lui-même (/api/public/documents/:id). À défaut, l'adresse d'origine.
        url: d.vp_fichier && vpPub ? `${vpPub}/assets/${d.vp_fichier}`
          : (d.vp_fichier || d.fichier?.id) ? `/api/public/documents/${d.id}`
          : ([d.vp_lien, d.url_externe].find((u: any) => typeof u === 'string' && /^https?:\/\//.test(u)) ?? null),
        c: d.conditions || null, slug: d.slug
      }
    })
  } catch (e: any) {
    console.error('catalogue des documents indisponible :', e?.message)
    return []
  }
}

/** Fiches descriptives des indicateurs validés (question, enjeux, facteurs, grille de lecture), lues dans
 *  l'atelier : vie-publique (obs_indicators) ne porte que la définition et les limites. */
export async function fichesIndicateurs(): Promise<Record<string, any>> {
  const cfg = useRuntimeConfig()
  try {
    const r = await $fetch<{ data: any[] }>(`${cfg.atelierUrl}/items/atelier_indicateurs`, {
      headers: { Authorization: `Bearer ${cfg.atelierToken}` }, timeout: 5000,
      query: { 'filter[etat][_eq]': 'valide', limit: -1, sort: 'code',
        fields: 'code,label,theme,unit,mode,formule,limites,source_visee,periodicity,aggregation,value_type,categories,axe,type_indicateur,question,enjeux,facteurs_influence,grille_lecture' }
    })
    return Object.fromEntries(r.data.map((i) => [i.code, i]))
  } catch (e: any) {
    console.error('fiches des indicateurs indisponibles :', e?.message)
    return {}
  }
}

/** Ratios de structure (IND-13 à IND-17) d'un exercice, à partir des grandeurs publiées : affichés tant que
 *  les valeurs calculées par l'ONDDL ne sont pas publiées dans vie-publique (elles les remplacent ensuite). */
export function ratiosStructure(d: Record<string, number>) {
  const p = (n: number, q: number) => (q > 0 ? r1(100 * n / q) : null)
  return {
    'IND-13': p(d.di_e, d.rf_e), 'IND-14': p(d.di_e, d.dep_e), 'IND-15': p(d.df_e, d.dep_e),
    'IND-16': d.fdd ? p(d.fdd, d.rec_e) : null, 'IND-17': d.prop_e ? p(d.prop_e, d.rec_e) : null
  } as Record<string, number | null>
}

export async function donneesPortail() {
  const cfg = useRuntimeConfig()
  const manifeste = await lireDonnees<{ version: string, genere_le: string }>({ instantane: 'manifest.json' })
  const version = manifeste.donnees?.version ?? 'inconnue'
  if (cache && cache.cle === version && Date.now() - cache.t < 10 * 60_000) return cache

  const { entites, indicateurs } = await referentiel()
  const parId = new Map(entites.map((e) => [e.id, e]))
  const codeInd = new Map(indicateurs.map((i) => [i.id, i.code]))
  const geo = (await useStorage('assets:server').getItem('geo.json')) as any
  const pilotes = ((await useStorage('assets:server').getItem('pilotes.json')) as any)?.communes ?? []
  const estPilote = new Set(pilotes.map((p: any) => norm(p.nom) + '|' + norm(p.region)))

  // Collectivités : communes, villes et conseils départementaux (type « cd » du POC)
  const TYPE: Record<string, string> = { commune: 'commune', ville: 'ville', departement: 'cd' }
  const cts = entites.filter((e) => TYPE[e.level])
  const lus = await parLots(cts, 24, async (e) => (await lireDonnees<Ct>({ instantane: `ct/${e.slug}.json` })).donnees)

  const SRC = table(), NOTE = table()

  const T: any[] = [], O: Record<string, Record<string, Record<string, Obs>>> = {}
  const annees = new Set<number>()
  const anneesGouv = new Set<number>()
  let nFin = 0, nGouv = 0, nVal = 0, nPop = 0
  const maires: Record<string, any> = {}

  cts.forEach((e, k) => {
    const ct = lus[k]
    const r = rattachements(parId, e)
    const region = r.region?.name_current ?? ''
    const dep = e.level === 'departement' ? e.name_current : (r.departement?.name_current ?? '')
    const pops = (ct?.population ?? []).filter((p) => p.population).sort((a, b) => a.year - b.year)
    const p23 = [...pops].reverse().find((p) => p.year <= 2023) ?? pops[pops.length - 1]
    const p13 = pops.find((p) => p.year === 2013)
    T.push({
      id: e.slug, c: e.official_code || `P-${String(e.id).padStart(4, '0')}`, t: TYPE[e.level],
      n: e.level === 'departement' ? `Conseil départemental de ${e.name_current}` : e.name_current,
      d: dep, r: region, p: p23?.population ?? null, p13: p13?.population ?? null,
      pi: estPilote.has(norm(e.name_current) + '|' + norm(region)) && e.level === 'commune' ? 1 : 0
    })
    if (!ct) return
    if (ct.maire?.length) maires[e.slug] = ct.maire.map((m) => ({ nom: m.person?.full_name ?? null, titre: m.position_title, depuis: m.appointment_date }))[0]
    const o: Record<string, Record<string, Obs>> = {}
    const poser = (ind: string, y: number, v: Obs) => { (o[ind] ??= {})[String(y)] = v }

    for (const p of pops) { poser('IND-01', p.year, { v: p.population, s: 'validee', src: SRC.id(p.source_edition || 'ANSD') }); nPop++ }

    // Finances : grandeurs de l'exercice, portées par IND-02 (champ « d » du POC)
    const fin = ct.obs_finances ?? []
    nFin += fin.length
    const parAn = new Map<number, LigneFinance[]>()
    fin.forEach((l) => { parAn.set(l.year, [...(parAn.get(l.year) ?? []), l]) })
    for (const [y, l] of parAn) {
      annees.add(y)
      const g = grandeurs(l)
      const src = SRC.id(l[0].source_edition)
      if (!g.execute) {
        poser('IND-02', y, { v: null, s: 'non_calculable', src, n: NOTE.id('Exécution non renseignée dans la synthèse (budget prévisionnel seul)'), d: g.d })
        continue
      }
      poser('IND-02', y, { v: g.d.rec_e, s: 'validee', src, d: g.d })
      for (const [code, v] of Object.entries(ratiosStructure(g.d))) {
        if (v != null) poser(code, y, { v, s: 'validee', src })
      }
    }

    // Écart anormal entre exercices (même règle que le contrôle ECART_ANORMAL de l'import) : la valeur
    // reste affichée avec le statut « À vérifier » et n'entre pas dans les agrégats (règle du POC)
    for (const k of ['rf_p', 'rf_e'] as const) {
      const serie = Object.entries(o['IND-02'] ?? {}).filter(([, x]) => x.d && x.d[k] > 0).map(([y, x]) => [y, x.d[k]] as [string, number])
      if (serie.length < 3) continue
      for (const [y, v] of serie) {
        const autres = serie.filter(([a]) => a !== y).map(([, x]) => x).sort((a, b) => a - b)
        const m = autres.length % 2 ? autres[(autres.length - 1) / 2] : (autres[autres.length / 2 - 1] + autres[autres.length / 2]) / 2
        if (Math.max(v, m) >= 1e6 && m > 0 && (v > 5 * m || v < m / 5)) {
          const x = o['IND-02'][y]
          x.s = 'a_verifier'
          x.n = NOTE.id(`Recettes de fonctionnement ${k === 'rf_p' ? 'prévues' : 'réalisées'} ${v > m ? '×' : '÷'} ${(v > m ? v / m : m / v).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} par rapport aux autres exercices : saisie à vérifier`)
        }
      }
    }

    // Valeurs d'indicateurs publiées (calculées par l'ONDDL ou saisies au gabarit)
    // Deux sources pour le même indicateur et le même exercice : la saisie en ligne (correction faite
    // par un agent dans l'espace gestion) l'emporte sur les fichiers des ARD.
    const parSaisie = new Set<string>()
    const enLigne = (v: Valeur) => (v.source_edition ?? '').startsWith('Saisie en ligne ONDDL')
    for (const v of ct.obs_indicator_values ?? []) {
      const code = codeInd.get(v.indicator)
      if (!code) continue
      const cle = `${code}|${v.year}`
      if (parSaisie.has(cle) && !enLigne(v)) continue
      if (enLigne(v)) parSaisie.add(cle)
      nVal++
      if (num(v.value) !== null || v.value_code) anneesGouv.add(v.year)
      const val = num(v.value)
      const prev = o[code]?.[String(v.year)]
      // Indicateur qualitatif : la modalité tient lieu de valeur (comme dans le POC)
      const obs: Obs = { v: val ?? v.value_code ?? null, s: 'validee', src: SRC.id(v.source_edition) }
      if (v.value_code) obs.c = v.value_code
      if (v.evidence_url) obs.u = v.evidence_url
      if (v.evidence_date) obs.ed = v.evidence_date
      if (code === 'IND-02' && prev) Object.assign(prev, { v: val })
      else poser(code, v.year, obs)
    }
    // Les indicateurs d'un exercice à vérifier héritent du statut
    for (const [y, x] of Object.entries(o['IND-02'] ?? {})) {
      if (x.s !== 'a_verifier') continue
      for (const c of ['IND-03', 'IND-04', 'IND-05', 'IND-06', 'IND-07', 'IND-08', 'IND-13', 'IND-14', 'IND-15', 'IND-16', 'IND-17']) {
        const v = o[c]?.[y]
        if (v && v.v != null) Object.assign(v, { s: 'a_verifier', n: x.n })
      }
    }
    // Ratios absents alors que les montants existent : non calculables (prévisions ou crédits à zéro)
    for (const [y, x] of Object.entries(o['IND-02'] ?? {})) {
      if (x.v == null || !x.d) continue
      if (!o['IND-06']?.[y] && !(x.d.rec_p > 0)) poser('IND-06', +y, { v: null, s: 'non_calculable', src: x.src, n: NOTE.id('Prévisions de recettes absentes ou nulles dans la synthèse') })
      if (!o['IND-07']?.[y] && !(x.d.dep_p > 0)) poser('IND-07', +y, { v: null, s: 'non_calculable', src: x.src, n: NOTE.id('Crédits de dépenses absents ou nuls dans la synthèse') })
    }

    // Gouvernance : séries de la synthèse (extra_indicators), au format GOV-* du POC
    for (const g of ct.obs_governance ?? []) {
      nGouv++
      const x = g.extra_indicators ?? {}
      const has = (...k: string[]) => k.some((c) => x[c] != null)
      const src = SRC.id(g.source_edition)
      const y = g.year
      anneesGouv.add(y)
      if (has('staff_men', 'staff_women')) poser('GOV-PERS', y, { v: (x.staff_men ?? 0) + (x.staff_women ?? 0), s: 'validee', src, h: x.staff_men ?? null, f: x.staff_women ?? null })
      if (has('elected_men', 'elected_women')) {
        const h = x.elected_men ?? 0, f = x.elected_women ?? 0
        poser('GOV-ELUS', y, { v: h + f ? r1(100 * f / (h + f)) : null, s: h + f ? 'validee' : 'non_calculable', src, h, f })
      }
      if (g.council_sessions_held != null && !o['IND-11']?.[String(y)]) poser('IND-11', y, { v: g.council_sessions_held, s: 'validee', src, n: NOTE.id('Sessions tenues déclarées ; comptes rendus non encore collectés') })
      if (has('deliberations_submitted')) poser('GOV-DELIB', y, { v: x.deliberations_submitted, s: 'validee', src, rej: x.deliberations_rejected ?? null })
      if (x.children_registered_den) poser('GOV-EC', y, { v: r1(100 * (x.children_registered_num ?? 0) / x.children_registered_den), s: 'validee', src, num: x.children_registered_num ?? null, den: x.children_registered_den })
      if (has('fdd_amount', 'fect_amount')) poser('GOV-FDD', y, { v: (x.fdd_amount ?? 0) + (x.fect_amount ?? 0), s: 'validee', src, fdd: x.fdd_amount ?? null, fect: x.fect_amount ?? null })
    }
    if (Object.keys(o).length) O[e.slug] = o
  })

  // Fonds de carte : noms de régions et départements ramenés à ceux du référentiel
  const nomsReg = new Map(entites.filter((e) => e.level === 'region').map((e) => [norm(e.name_current), e.name_current]))
  const nomsDep = new Map(entites.filter((e) => e.level === 'departement').map((e) => {
    const reg = e.parent ? parId.get(e.parent)?.name_current ?? '' : ''
    return [norm(reg) + '|' + norm(e.name_current), { reg, dep: e.name_current }]
  }))
  const geoDep = (geo?.geoDep ?? []).map((g: any) => {
    const m = nomsDep.get(norm(g.reg) + '|' + norm(g.dep))
    return m ? { ...g, reg: m.reg, dep: m.dep } : g
  })
  const geoReg = (geo?.geoReg ?? []).map((g: any) => ({ ...g, nom: nomsReg.get(norm(g.nom)) ?? g.nom }))

  // Documents : catalogue de l'Observatoire (Contenus › Documents dans l'atelier), documents publiés
  const docs = await documentsPublies()

  // Exercices affichés : de la première à la dernière année de finances, sans trou (axes des graphiques)
  const etendue = (s: Set<number>) => { const a = [...s].sort(); return a.length ? Array.from({ length: a[a.length - 1] - a[0] + 1 }, (_, i) => a[0] + i) : [] }
  const ann = etendue(annees)
  const annG = etendue(new Set([...annees, ...anneesGouv]))
  const plage = ann.length ? `${ann[0]}–${ann[ann.length - 1]}` : ''
  const nb = (v: number) => v.toLocaleString('fr-FR')
  const inst = (f: string) => (cfg.public.dataUrl ? `${cfg.public.dataUrl}/instantanes/${f}` : null)
  const datasets = [
    { t: 'Référentiel des collectivités territoriales', p: 'ADL / MCTDAT', y: null, ty: 'Jeu de données', th: 'Référentiel', z: 'National', f: 'instantanes/referentiel/entites.json', url: inst('referentiel/entites.json'), n: entites.length },
    { t: `Finances locales ${plage}`.trim(), p: 'ONDDL', y: null, ty: 'Jeu de données', th: 'Finances locales', z: 'National', f: `${nb(nFin)} lignes (chapitres, prévu et réalisé)`, url: null, n: nFin },
    { t: 'Gouvernance locale', p: 'ONDDL', y: null, ty: 'Jeu de données', th: 'Gouvernance', z: 'National', f: `${nb(nGouv)} fiches collectivité-année`, url: null, n: nGouv },
    { t: 'Indicateurs de l’Observatoire', p: 'ONDDL', y: null, ty: 'Jeu de données', th: 'Indicateurs', z: 'National', f: `${nb(nVal)} valeurs publiées`, url: inst('indicateurs/index.json'), n: nVal },
    { t: 'Population de référence', p: 'ANSD', y: null, ty: 'Jeu de données', th: 'Référentiel', z: 'National', f: `${nb(nPop)} observations`, url: null, n: nPop }
  ]

  // Catalogue des indicateurs : libellés et définitions publiés dans vie-publique, complétés par la fiche
  // descriptive tenue dans l'atelier (question, enjeux, facteurs d'influence, grille de lecture)
  const fiches = await fichesIndicateurs()
  const ind: Record<string, any> = Object.fromEntries(indicateurs.map((i) => [i.code, {
    n: i.label, u: i.unit, def: i.definition, lim: i.limits, cat: i.categories, vt: i.value_type,
    src: i.data_source, per: i.periodicity, agg: i.aggregation, th: i.theme
  }]))
  for (const [code, f] of Object.entries(fiches)) {
    const x = (ind[code] ??= { n: f.label, u: f.unit, def: f.formule, lim: f.limites, cat: f.categories, vt: f.value_type,
      src: f.source_visee, per: f.periodicity, agg: f.aggregation, th: f.theme })
    Object.assign(x, { axe: f.axe, type: f.type_indicateur, q: f.question, enj: f.enjeux, fac: f.facteurs_influence,
      gr: f.grille_lecture, mode: f.mode })
  }

  // Pôles territoriaux : regroupements de régions (server/assets/poles.json), seuls les pôles actifs sont publiés
  const poles = (((await useStorage('assets:server').getItem('poles.json')) as any)?.poles ?? []).filter((p: any) => p.actif)

  const D = {
    meta: { genere: manifeste.donnees?.genere_le ?? new Date().toISOString(), annees: ann.length ? ann : [2019, 2020, 2021, 2022, 2023, 2024], anneesGouv: annG, version, origine: manifeste.origine },
    T, O, SRC: SRC.liste, NOTE: NOTE.liste, mapH: geo?.mapH ?? 737.8, geoDep, geoReg, docs, datasets, ind, maires, poles,
    adl: { nom: 'Agence de Développement Local', sigle: 'ADL', adresse: cfg.public.adlAdresse || null, courriel: cfg.public.adlCourriel || null, telephone: cfg.public.adlTelephone || null, site: cfg.public.adlSite || null },
    pilotes: { total: pilotes.length },
    dataUrl: cfg.public.dataUrl
  }
  // ETag calculé sur tout le jeu de données : un changement qui ne touche ni la version ni les effectifs
  // (liens des documents, maires, libellés…) doit invalider la copie du navigateur, sinon il reçoit un 304
  // et garde l'ancienne version (calcul refait au plus toutes les 10 minutes, grâce au cache).
  const etag = '"' + createHash('sha1').update(JSON.stringify(D)).digest('hex').slice(0, 16) + '"'
  cache = { cle: version, t: Date.now(), D, etag }
  return cache
}
