#!/usr/bin/env node
/**
 * Charge dans l'atelier les synthèses régionales (finances FL et gouvernance GL) d'un dossier,
 * comme le ferait un analyste depuis l'espace gestion : un fichier = un import, traité par le
 * service de données (rattachement, contrôles), lignes en brouillon avec leurs anomalies.
 *
 * Fichiers reconnus (recherche récursive dans --dossier) :
 *   finances     « SYNTHESE <REGION> FL.xlsx »
 *   gouvernance  « Synthese_Reg_<Region>.xlsx », « Synthese_Region_<Region>.xlsx », « synthese_reg_<region>.xlsb »
 * Un fichier déjà importé (même nom, même thème, import non en erreur) n'est pas redéposé : le
 * script reprend l'import existant. Les fichiers vides (copies tronquées de moins de 1 Ko) sont ignorés.
 *
 * Document source : chaque import cite un document du catalogue de l'Observatoire (Contenus ›
 * Documents). Le script crée au besoin le document de la synthèse (fichier joint), comme
 * 07-documents.mjs : « publié » avec --demo-valider, sinon « brouillon » (un validateur le publie
 * avant l'envoi). Sa copie dans vie-publique est créée à l'envoi des données.
 *
 * Circuit :
 *   par défaut      dépôt et traitement seulement : la validation se fait dans l'espace gestion ;
 *   --proposer      lignes sans anomalie bloquante passées « à valider » (étape Contrôlé) ;
 *   --demo-valider  LOCAL UNIQUEMENT : propose, valide et envoie à vie-publique avec le jeton
 *                   administrateur, puis calcule, valide et envoie les indicateurs financiers de
 *                   chaque région (démonstration : contourne la règle des quatre yeux). Les lignes
 *                   portant un écart anormal entre exercices restent « à valider » pour un humain.
 *
 * Usage (depuis le dossier du dépôt) :
 *   node --env-file=.env.local atelier/06-charger-regions.mjs                       simulation
 *   node --env-file=.env.local atelier/06-charger-regions.mjs --update              dépôt et traitement
 *   node --env-file=.env.local atelier/06-charger-regions.mjs --update --demo-valider
 * Options : --dossier="../Tonux ONDDL"  --regions=Fatick,Kaffrine  --themes=finances,gouvernance
 *           --mention="données fictives" : ajoutée au libellé de la source et au titre du document
 *           --relancer : relit aussi les fichiers déjà importés (contrôles ou correspondances modifiés)
 * Ensuite : make instantanes
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { Directus, options, pluriel, duree } from '../vie-publique/lib/directus.mjs'
import { assurerDocument, documentSynthese } from './lib/documents.mjs'
import { configDirectus } from '../vie-publique/lib/env.mjs'

const o = options()
const DOSSIER = resolve(typeof o.dossier === 'string' ? o.dossier : '../Tonux ONDDL')
const THEMES = typeof o.themes === 'string' ? o.themes.split(',') : ['finances', 'gouvernance']
const DEMO = Boolean(o['demo-valider'])
const MENTION = typeof o.mention === 'string' ? o.mention : ''
const PROPOSER = DEMO || Boolean(o.proposer)
const LIGNES = { finances: 'atelier_lignes_finances', gouvernance: 'atelier_lignes_gouvernance', indicateurs: 'atelier_lignes_valeurs' }
const LIBELLE = { finances: 'Synthèse des finances locales', gouvernance: 'Synthèse de la gouvernance locale' }
const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const attendre = (ms) => new Promise((r) => setTimeout(r, ms))

// --- fichiers -----------------------------------------------------------------------------------
function fichiers(dossier) {
  const out = []
  const parcourir = (d) => {
    for (const nom of readdirSync(d)) {
      const p = join(d, nom)
      const s = statSync(p)
      if (s.isDirectory()) parcourir(p)
      else out.push({ chemin: p, nom, taille: s.size })
    }
  }
  parcourir(dossier)
  return out.flatMap((f) => {
    let m = f.nom.match(/^synth[eè]se[ _]+(.+?)[ _]+fl\.xlsx$/i)
    if (m) return [{ ...f, theme: 'finances', region: m[1] }]
    m = f.nom.match(/^synth[eè]se[ _]+reg(?:ion)?[ _]+(.+?)\.(xlsx|xlsb)$/i)
    if (m) return [{ ...f, theme: 'gouvernance', region: m[1] }]
    return []
  })
}

// --- clients ------------------------------------------------------------------------------------
const atelier = new Directus(configDirectus({ cible: 'ATELIER' }), 'atelier')
let vpLocal = null
try { vpLocal = new Directus(configDirectus({ cible: 'LOCAL' }), 'vie-publique local') } catch {}
if (vpLocal && process.env.CMS_API_URL && vpLocal.url === process.env.CMS_API_URL.replace(/\/+$/, '')) vpLocal = null

async function televerser(f) {
  const form = new FormData()
  form.append('file', new Blob([readFileSync(f.chemin)]), f.nom)
  const r = await fetch(`${atelier.url}/files`, { method: 'POST', headers: { Authorization: `Bearer ${atelier.token}` }, body: form })
  if (!r.ok) throw new Error(`téléversement de ${f.nom} → ${r.status} ${(await r.text()).slice(0, 300)}`)
  return (await r.json()).data.id
}

let flows = null
async function declencher(nom, collection, keys) {
  flows ??= await atelier.requete('/flows?fields=id,name&limit=-1')
  const f = flows.find((x) => x.name === nom)
  if (!f) throw new Error(`Flow « ${nom} » introuvable : lancer make schema.`)
  await atelier.requete(`/flows/trigger/${f.id}`, { method: 'POST', body: JSON.stringify({ collection, keys }) })
}

async function suivreImport(id, maxMs = 15 * 60_000) {
  const debut = Date.now()
  let relance = false
  for (;;) {
    const i = await atelier.requete(`/items/atelier_imports/${id}?fields=id,statut,lignes_lues,lignes_ecrites,anomalies_bloquantes,rapport`)
    if (!['depose', 'en_traitement'].includes(i.statut)) return i
    // Toujours « déposé » après une minute : le flow n'a pas joint le service de données ; une relance
    if (i.statut === 'depose' && !relance && Date.now() - debut > 60_000) {
      relance = true
      process.stdout.write('(relance du traitement) ')
      await declencher('Relancer le traitement', 'atelier_imports', [id])
    }
    if (Date.now() - debut > maxMs) {
      throw new Error(`import #${id} : toujours « ${i.statut} » après ${maxMs / 60000} min. ` +
        (i.statut === 'depose'
          ? 'Le service de données n’a jamais reçu la demande : vérifier DONNEES_URL / DONNEES_TOKEN de Directus et les journaux (make logs s=directus).'
          : 'Le service de données a commencé sans finir : voir ses journaux (make logs s=donnees).'))
    }
    await attendre(3000)
  }
}

async function ids(collection, filtre) {
  const out = []
  for (let page = 1; ; page++) {
    const lot = await atelier.requete(`/items/${collection}?fields=id&limit=500&page=${page}${filtre}`)
    out.push(...lot.map((x) => x.id))
    if (lot.length < 500) return out
  }
}
async function passer(collection, liste, etat) {
  for (let i = 0; i < liste.length; i += 500) {
    await atelier.requete(`/items/${collection}`, { method: 'PATCH', body: JSON.stringify({ keys: liste.slice(i, i + 500), data: { etat } }) })
  }
}

/** Fait avancer un import dans le circuit ; renvoie un résumé. */
async function circuit(imp, theme) {
  const col = LIGNES[theme]
  const res = { proposees: 0, validees: 0, envoi: null }
  if (!PROPOSER) return res
  const bloquees = new Set((await atelier.lireTout('atelier_anomalies', ['ligne_id'],
    `&filter[import][_eq]=${imp.id}&filter[gravite][_eq]=bloquante&filter[statut][_eq]=ouverte&filter[ligne_id][_nnull]=true`)).map((a) => a.ligne_id))
  const brouillons = (await ids(col, `&filter[import][_eq]=${imp.id}&filter[etat][_eq]=brouillon`)).filter((i) => !bloquees.has(i))
  await passer(col, brouillons, 'a_valider')
  res.proposees = brouillons.length
  res.bloquees = bloquees.size
  if (!DEMO) return res
  // Écart anormal d'un exercice à l'autre : laissé « à valider », un validateur doit confirmer le montant
  const aConfirmer = new Set((await atelier.lireTout('atelier_anomalies', ['ligne_id'],
    `&filter[import][_eq]=${imp.id}&filter[code][_eq]=ECART_ANORMAL&filter[statut][_eq]=ouverte&filter[ligne_id][_nnull]=true`)).map((a) => a.ligne_id))
  const aValider = (await ids(col, `&filter[import][_eq]=${imp.id}&filter[etat][_eq]=a_valider`)).filter((i) => !aConfirmer.has(i))
  await passer(col, aValider, 'valide')
  res.validees = aValider.length
  res.aConfirmer = aConfirmer.size
  const aEnvoyer = await ids(col, `&filter[import][_eq]=${imp.id}&filter[etat][_eq]=valide&filter[envoye_le][_null]=true`)
  if (!aEnvoyer.length) return res
  const [avant] = await atelier.requete(`/items/atelier_envois?fields=id&sort=-id&limit=1&filter[import][_eq]=${imp.id}`)
  await declencher('Envoyer à vie-publique', 'atelier_imports', [imp.id])
  const debut = Date.now()
  for (;;) {
    await attendre(3000)
    const [e] = await atelier.requete(`/items/atelier_envois?fields=id,statut,creees,mises_a_jour,inchangees,erreurs&sort=-id&limit=1&filter[import][_eq]=${imp.id}`)
    if (e && e.id !== avant?.id && e.statut !== 'en_cours') { res.envoi = e; break }
    if (Date.now() - debut > 15 * 60_000) { res.envoi = { statut: 'délai dépassé' }; break }
  }
  return res
}

const resume = (i, c) => [
  `${pluriel(i.lignes_ecrites ?? 0, 'ligne écrite', 'lignes écrites')}`,
  i.anomalies_bloquantes ? `${i.anomalies_bloquantes} anomalie(s) bloquante(s)` : null,
  c.proposees ? `${c.proposees} proposées` : null,
  c.validees ? `${c.validees} validées` : null,
  c.aConfirmer ? `${c.aConfirmer} à confirmer par un validateur (écart anormal)` : null,
  c.envoi ? `envoi ${c.envoi.statut} (${c.envoi.creees ?? 0} créées, ${c.envoi.mises_a_jour ?? 0} mises à jour)` : null,
].filter(Boolean).join(' · ')

// --- programme ----------------------------------------------------------------------------------
async function main() {
  if (DEMO && !vpLocal) throw new Error('--demo-valider est réservé au faux vie-publique local (LOCAL_API_URL).')
  console.log(`Atelier : ${atelier.url} (${o.update ? 'ÉCRITURE' : 'simulation'}${DEMO ? ', validation de démonstration' : PROPOSER ? ', proposition' : ''})`)
  console.log(`Dossier : ${DOSSIER}`)
  const regions = await atelier.lireTout('miroir_entites', ['id', 'name_current'], '&filter[level][_eq]=region')
  const regionDe = (nom) => regions.find((r) => norm(r.name_current) === norm(nom))
  const filtreRegions = typeof o.regions === 'string' ? o.regions.split(',').map(norm) : null

  const liste = fichiers(DOSSIER).filter((f) => THEMES.includes(f.theme))
    .filter((f) => !filtreRegions || filtreRegions.includes(norm(f.region)))
    .sort((a, b) => a.theme.localeCompare(b.theme) || a.region.localeCompare(b.region))
  if (!liste.length) throw new Error(`Aucune synthèse reconnue dans ${DOSSIER}`)

  const existants = await atelier.lireTout('atelier_imports', ['id', 'theme', 'statut', 'region', 'fichier.filename_download'], '&filter[statut][_neq]=erreur')
  const regionsFinances = new Map()
  const vus = new Set()

  for (const f of liste) {
    const region = regionDe(f.region)
    const titre = `${f.theme.padEnd(11)} ${f.nom}`
    if (f.taille < 1024) { console.log(`- ${titre} : ignoré (fichier vide, ${f.taille} octets)`); continue }
    if (!region) { console.log(`- ${titre} : région « ${f.region} » inconnue du miroir, ignoré`); continue }
    if (vus.has(`${f.theme}|${region.id}`)) { console.log(`- ${titre} : autre fichier de la même région déjà retenu, ignoré`); continue }
    vus.add(`${f.theme}|${region.id}`)
    const debut = Date.now()
    // Import existant : même fichier, sinon même thème et même région (fichier renommé depuis)
    let imp = existants.find((i) => i.theme === f.theme && i.fichier?.filename_download === f.nom)
      ?? existants.filter((i) => i.theme === f.theme && i.region === region.id).sort((a, b) => b.id - a.id)[0]
    if (!imp && !o.update) { console.log(`- ${titre} : à importer (${region.name_current})`); continue }
    if (!imp) {
      const doc = documentSynthese(f.theme, region.name_current, region.id, f.nom, DEMO ? 'publie' : 'brouillon')
      if (MENTION) Object.assign(doc, { titre: `${doc.titre} (${MENTION})`, producteur: `Observatoire ONDDL, ${MENTION}`, description: `Fichier « ${f.nom} » : ${MENTION}.` })
      const { id: document } = await assurerDocument(atelier, doc, f)
      const fichier = await televerser(f)
      imp = await atelier.requete('/items/atelier_imports', { method: 'POST', body: JSON.stringify({
        fichier, theme: f.theme, region: region.id, document,
        source_edition: `${LIBELLE[f.theme]} – ARD ${region.name_current}${MENTION ? `, ${MENTION}` : ''} (${f.nom})` }) })
      process.stdout.write(`- ${titre} : import #${imp.id} déposé, traitement… `)
    } else {
      process.stdout.write(`- ${titre} : import #${imp.id} existant… `)
      if (!o.update) { console.log('(simulation)'); continue }
      if (o.relancer) {
        // Nouvelle lecture du fichier (après une évolution des contrôles ou des correspondances)
        await declencher('Relancer le traitement', 'atelier_imports', [imp.id])
        for (let n = 0; n < 10; n++) {
          await attendre(1000)
          const { statut } = await atelier.requete(`/items/atelier_imports/${imp.id}?fields=statut`)
          if (statut === 'en_traitement') break
        }
        process.stdout.write('relu… ')
      }
    }
    const fini = await suivreImport(imp.id)
    if (fini.statut === 'erreur') { console.log(`ERREUR de lecture : ${fini.rapport?.erreur ?? ''}`); continue }
    const c = await circuit(fini, f.theme)
    console.log(`${resume(fini, c)} (${duree(debut)})`)
    // Indicateurs à calculer seulement s'il existe des lignes de finances (ex. Ziguinchor : fichier sans montant)
    if (f.theme === 'finances' && (await atelier.requete(`/items/${LIGNES.finances}?fields=id&limit=1&filter[import][_eq]=${imp.id}`)).length) {
      regionsFinances.set(region.id, region.name_current)
    }
  }

  // Indicateurs financiers calculés par région, à partir des finances validées
  if (DEMO && regionsFinances.size) {
    console.log('\nIndicateurs financiers (IND-02 à IND-08)')
    for (const [id, nom] of regionsFinances) {
      const debut = Date.now()
      const edition = `Calcul ONDDL – indicateurs financiers – ${nom}`
      const [avant] = await atelier.requete(`/items/atelier_imports?fields=id&sort=-id&limit=1&filter[theme][_eq]=indicateurs&filter[source_edition][_eq]=${encodeURIComponent(edition)}`)
      await declencher('Calculer les indicateurs', 'miroir_entites', [id])
      let imp = null
      for (let n = 0; n < 100 && !imp; n++) {
        await attendre(3000)
        const [d] = await atelier.requete(`/items/atelier_imports?fields=id&sort=-id&limit=1&filter[theme][_eq]=indicateurs&filter[source_edition][_eq]=${encodeURIComponent(edition)}`)
        if (d && d.id !== avant?.id) imp = d
      }
      if (!imp) { console.log(`- ${nom} : calcul sans résultat (voir les journaux du service de données)`); continue }
      const fini = await suivreImport(imp.id)
      const c = await circuit(fini, 'indicateurs')
      console.log(`- ${nom} : import #${imp.id} · ${resume(fini, c)} (${duree(debut)})`)
    }
  }
  if (o.update) console.log(DEMO ? '\nTerminé. Lancer « make instantanes » pour mettre le site à jour.' : '\nTerminé. Suite dans l’espace gestion › Validation.')
  else console.log('\nSimulation : relancer avec --update.')
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
