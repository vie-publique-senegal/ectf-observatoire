#!/usr/bin/env node
/**
 * Remplit l'environnement de démonstration avec des données fictives, sans aucun accès privé :
 * schéma du faux vie-publique, territoires, schéma et rôles de l'atelier, puis import, validation et
 * publication des classeurs de demo/synthese par le circuit habituel.
 *
 * Lancé par « make demo » dans le conteneur « demo » (docker-compose.demo.yml). Relançable : ce qui
 * existe déjà est conservé. Refuse toute adresse qui n'est pas locale.
 */
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { Directus } from '../vie-publique/lib/directus.mjs'
import { configDirectus } from '../vie-publique/lib/env.mjs'

const ICI = path.dirname(fileURLToPath(import.meta.url))
const RACINE = path.join(ICI, '..')
const env = (nom, defaut) => process.env[nom] || defaut
const DONNEES_URL = env('DONNEES_URL', 'http://donnees:8000')
const FICHIERS_URL = env('FICHIERS_URL', 'http://fichiers')
const FRONT_URL = env('FRONT_URL', 'http://front:3000')
const MOT_DE_PASSE = env('DEMO_MOT_DE_PASSE', 'demo-local')
const COMPTES = [
  { email: 'analyste@example.com', first_name: 'Awa', last_name: 'Analyste (démo)', role: 'Atelier – Analyste' },
  { email: 'validateur@example.com', first_name: 'Omar', last_name: 'Validateur (démo)', role: 'Atelier – Validateur' },
]
const SOURCE = 'Données fictives de démonstration'

const LOCALES = new Set(['localhost', '127.0.0.1', 'vp', 'directus', 'donnees', 'fichiers', 'front'])
const verifierLocale = (nom, url) => {
  if (!LOCALES.has(new URL(url).hostname)) throw new Error(`${nom} (${url}) n'est pas une adresse locale : la démonstration ne s'installe jamais sur une vraie instance.`)
}

const attendre = (ms) => new Promise((r) => setTimeout(r, ms))
const slug = (s) => s.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
/** Nombre stable tiré d'un texte : une commune garde la même population d'une exécution à l'autre. */
const tirage = (texte, min, max) => {
  let h = 2166136261
  for (const c of texte) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0
  return min + (h % (max - min + 1))
}

let numero = 0
const ETAPES = 8
const etape = (texte) => console.log(`[${++numero}/${ETAPES}] ${texte}`)

/**
 * Lance un script du dépôt ; sa sortie n'est montrée qu'en cas d'échec. Attente non bloquante : sinon Node
 * ne voit pas Directus fermer ses connexions inactives, et la requête suivante échoue (« fetch failed »).
 */
function script(chemin, ...args) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [path.join(RACINE, chemin), ...args], { cwd: RACINE, env: process.env })
    let sortie = ''
    p.stdout.setEncoding('utf8').on('data', (d) => { sortie += d })
    p.stderr.setEncoding('utf8').on('data', (d) => { sortie += d })
    p.on('error', reject)
    p.on('close', (code) => (code === 0 ? resolve(sortie) : reject(new Error(`${chemin} a échoué :\n${sortie}`))))
  })
}

/** Une lecture coupée par le réseau est retentée ; une écriture ne l'est pas (risque de doublon). */
const fetchNatif = globalThis.fetch
globalThis.fetch = async (url, options = {}) => {
  for (let essai = 1; ; essai++) {
    try {
      return await fetchNatif(url, options)
    } catch (e) {
      const lecture = (options.method ?? 'GET') === 'GET'
      if (!lecture || essai === 4) throw new Error(`${options.method ?? 'GET'} ${url} : ${e.cause?.code ?? e.cause?.message ?? e.message}`)
      await attendre(1000 * essai)
    }
  }
}

async function jusqua(quoi, essai, maxMs = 180_000) {
  const fin = Date.now() + maxMs
  let derniere = ''
  for (;;) {
    try {
      const r = await essai()
      if (r) return r
    } catch (e) { derniere = e.message }
    if (Date.now() > fin) throw new Error(`${quoi} : toujours rien après ${maxMs / 1000} s. ${derniere}\nVoir les journaux : make demo-logs`)
    await attendre(1500)
  }
}

const json = async (url, options = {}) => {
  const r = await fetch(url, { ...options, signal: AbortSignal.timeout(30_000) })
  if (!r.ok) throw new Error(`${url} → ${r.status}`)
  return r.json()
}
const donnees = (chemin) => json(`${DONNEES_URL}${chemin}`, {
  method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.DONNEES_TOKEN}` },
})

/** Ligne retrouvée par un champ unique, sinon créée. */
async function assurer(client, collection, champ, corps) {
  const [ex] = await client.requete(`/items/${collection}?limit=1&fields=id&filter[${champ}][_eq]=${encodeURIComponent(corps[champ])}`)
  if (ex) return ex.id
  return (await client.requete(`/items/${collection}`, { method: 'POST', body: JSON.stringify({ status: 'published', ...corps }) })).id
}

async function territoires(vp) {
  const { regions, annees_population: annees } = JSON.parse(readFileSync(path.join(ICI, 'territoires.json'), 'utf8'))
  const document = await assurer(vp, 'documents', 'slug', { slug: 'demo-donnees-fictives', title: SOURCE, source_name: SOURCE,
    description: "Source fictive des données de démonstration de l'Observatoire." })
  const evenement = await assurer(vp, 'geo_events', 'slug', { slug: 'demo-referentiel', type: 'snapshot_reference', description: SOURCE,
    effective_date: '2010-01-01', source_document: document })
  const categorie = await assurer(vp, 'public_position_categories', 'slug', { slug: 'maire', label: 'Maire' })

  const entite = async (level, nom, parent, prefixe) => {
    const s = `${prefixe}-${slug(nom)}`
    const id = await assurer(vp, 'geo_entities', 'slug', { slug: s, level, name_current: nom, country: 'SN', notes: SOURCE })
    await assurer(vp, 'geo_entity_versions', 'uk', { uk: `${id}|2010-01-01`, entity: id, name: nom, parent, valid_from: '2010-01-01',
      valid_from_precision: 'day', source_event: evenement })
    return { id, slug: s }
  }
  let communes = 0
  for (const r of regions) {
    const region = await entite('region', r.nom, null, 'region')
    for (const d of r.departements) {
      const departement = await entite('departement', d.nom, region.id, 'departement')
      for (const nom of d.communes) {
        const c = await entite('commune', nom, departement.id, 'commune')
        communes++
        const derniere = tirage(nom, 9_000, 62_000)
        for (const [i, an] of [...annees].reverse().entries()) {
          await assurer(vp, 'geo_demographic_observations', 'uk', { uk: `demo|${c.id}|${an}`, entity: c.id, year: an, observation_type: 'census',
            source_edition: SOURCE, source_document: document, population: Math.round(derniere * 0.76 ** i) })
        }
        const personne = await assurer(vp, 'public_persons', 'slug', { slug: `demo-maire-${c.slug}`, full_name: `Personne fictive – ${nom}` })
        const [mandat] = await vp.requete(`/items/public_person_appointments?limit=1&fields=id&filter[municipality][_eq]=${c.id}`)
        if (!mandat) {
          await vp.creer('public_person_appointments', [{ status: 'published', person: personne, municipality: c.id, position_title: 'Maire',
            appointment_date: '2022-02-01', is_current: true, category: categorie, source_document: document }])
        }
      }
    }
  }
  return { communes, entites: communes + regions.length + regions.reduce((n, r) => n + r.departements.length, 0) }
}

async function comptes(atelier) {
  for (const { role, ...compte } of COMPTES) {
    const [ex] = await atelier.requete(`/users?limit=1&fields=id&filter[email][_eq]=${encodeURIComponent(compte.email)}`)
    if (ex) continue
    const [r] = await atelier.requete(`/roles?limit=1&fields=id&filter[name][_eq]=${encodeURIComponent(role)}`)
    if (!r) throw new Error(`Rôle « ${role} » introuvable.`)
    await atelier.requete('/users', { method: 'POST', body: JSON.stringify({ ...compte, role: r.id, password: MOT_DE_PASSE, status: 'active' }) })
  }
}

async function main() {
  const vp = new Directus(configDirectus({ cible: 'LOCAL' }), 'faux vie-publique')
  const atelier = new Directus(configDirectus({ cible: 'ATELIER' }), 'atelier')
  for (const [nom, url] of [['LOCAL_API_URL', vp.url], ['ATELIER_API_URL', atelier.url], ['DONNEES_URL', DONNEES_URL], ['FICHIERS_URL', FICHIERS_URL], ['FRONT_URL', FRONT_URL]]) verifierLocale(nom, url)

  etape('Attente des services')
  await jusqua('Faux vie-publique', () => vp.requete('/users/me'))
  await jusqua('Atelier', () => atelier.requete('/users/me'))
  await jusqua('Service de données', () => json(`${DONNEES_URL}/health`))

  etape('Faux vie-publique : schéma')
  await script('vie-publique/10-repliquer-schema-local.mjs', '--update')
  await script('vie-publique/01-obs-collections.mjs', '--update')

  etape('Territoires, population et maires fictifs')
  const t = await territoires(vp)

  etape('Atelier : schéma, rôles, automatisations, comptes')
  for (const s of ['01-schema-atelier', '02-roles-atelier', '03-flows-atelier', '05-catalogue-indicateurs']) await script(`atelier/${s}.mjs`, '--update')
  await comptes(atelier)
  const brouillons = await atelier.lireTout('atelier_indicateurs', ['id'], '&filter[etat][_eq]=brouillon')
  if (brouillons.length) {
    await atelier.requete('/items/atelier_indicateurs', { method: 'PATCH', body: JSON.stringify({ keys: brouillons.map((i) => i.id), data: { etat: 'valide' } }) })
  }

  etape('Copie du référentiel dans l’atelier')
  await donnees('/miroir/synchroniser')
  await jusqua('Référentiel de l’atelier', async () =>
    (await atelier.lireTout('miroir_entites', ['id', 'level', 'parent'])).filter((e) => e.level === 'region' || e.parent).length >= t.entites)

  etape('Import, validation et publication des classeurs fictifs (une à deux minutes)')
  const sortie = await script('atelier/06-charger-regions.mjs', '--update', '--demo-valider', `--dossier=${path.join(ICI, 'synthese')}`, '--mention=données fictives')
  if (/ERREUR|sans résultat|délai dépassé|envoi (echec|partiel)/.test(sortie)) throw new Error(`Chargement incomplet :\n${sortie}`)

  etape('Génération des fichiers du site')
  const avant = await json(`${FICHIERS_URL}/instantanes/manifest.json`).catch(() => ({}))
  await donnees('/instantanes/regenerer')
  await jusqua('Fichiers du site', async () => {
    const m = await json(`${FICHIERS_URL}/instantanes/manifest.json`)
    return m.portee === 'complete' && m.genere_le !== avant.genere_le
  })

  etape('Contrôle du site')
  const site = await jusqua('Site public', async () => {
    const d = await json(`${FRONT_URL}/api/public/portail`)
    return d.T.filter((c) => c.t === 'commune').length === t.communes && Object.keys(d.O).length ? d : null
  })
  const avecFinances = Object.values(site.O).filter((o) => o['IND-02']).length

  console.log(`
Démonstration prête : ${t.communes} communes fictives, dont ${avecFinances} avec des finances.

  Site public       ${env('DEMO_URL_SITE', 'http://localhost:3000')}
  Espace gestion    ${env('DEMO_URL_SITE', 'http://localhost:3000')}/gestion
                    analyste@example.com ou validateur@example.com, mot de passe ${MOT_DE_PASSE}
  Atelier Directus  ${env('DEMO_URL_ATELIER', 'http://localhost:8055')}  (${env('DIRECTUS_ADMIN_EMAIL', 'admin@example.com')}, mot de passe ${env('DIRECTUS_ADMIN_PASSWORD', 'admin-local')})

Pour essayer un import : déposer « demo/a-importer/SYNTHESE KAFFRINE FL.xlsx » dans l'espace gestion.`)
}

main().catch((e) => {
  console.error(`\nÉchec de la démonstration : ${e.message}`)
  process.exit(1)
})
