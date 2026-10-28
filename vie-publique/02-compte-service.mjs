#!/usr/bin/env node
/**
 * Crée dans vie-publique les deux accès techniques de l'Observatoire (Directus 11 : policies).
 *
 *   « Observatoire – envoi »   écriture des données validées
 *       obs_indicators, obs_indicator_values, obs_finances, obs_governance : lecture, création, modification
 *       (pas de suppression : une ligne retirée passe en status « archived »)
 *       référentiel geo_* : lecture seule ; documents : lecture, et création / modification des
 *       copies des documents du catalogue de l’Observatoire (slug « onddl-… »)
 *
 *   « Observatoire – lecture » lecture publique utilisée par le service de données et le site
 *       obs_* : lignes « published » ; geo_* ; documents (champs de citation) ;
 *       maires (public_person_appointments rattachés à une commune, champs publics de la personne)
 *
 * Aucun droit sur les autres collections de vie-publique, aucun accès à l'interface d'administration.
 *
 * Chaque accès = une policy, un rôle, un utilisateur technique avec jeton statique.
 * Les jetons ne sont générés qu'à la création (ou avec --rotation) et affichés une seule fois :
 * les reporter dans .env.local (VP_WRITE_TOKEN, VP_READ_TOKEN) ou dans Coolify.
 *
 * Usage :
 *   node --env-file=.env.local vie-publique/02-compte-service.mjs                    # local, simulation
 *   node --env-file=.env.local vie-publique/02-compte-service.mjs --update           # local, écriture
 *   node --env-file=.env.local vie-publique/02-compte-service.mjs --cible=test --update
 *   ... --rotation    régénère les deux jetons (les anciens cessent de fonctionner)
 *
 * Adresses des utilisateurs techniques : OBS_EMAIL_ENVOI / OBS_EMAIL_LECTURE
 * (défaut : observatoire-envoi@vie-publique.sn, observatoire-lecture@vie-publique.sn).
 */
import { randomBytes } from 'node:crypto'

import { Directus, options } from './lib/directus.mjs'
import { cible } from './lib/env.mjs'

const OBS = ['obs_indicators', 'obs_indicator_values', 'obs_finances', 'obs_governance']
const GEO = ['geo_entities', 'geo_entity_versions', 'geo_entity_names', 'geo_events', 'geo_event_entities', 'geo_demographic_observations']
const PUBLIE = { status: { _eq: 'published' } }

const DOC_CHAMPS = ['status', 'title', 'slug', 'description', 'source_name', 'publish_date', 'source_url', 'file']
const DOC_OBSERVATOIRE = { _or: [{ slug: { _starts_with: 'onddl-' } }, { slug: { _starts_with: 'observatoire-' } }] }
const ACCES = [
  {
    cle: 'envoi',
    nom: 'Observatoire – envoi',
    description: "Compte de service de l'Observatoire : dépôt des données validées dans obs_*. Aucun autre droit d'écriture.",
    email: process.env.OBS_EMAIL_ENVOI ?? 'observatoire-envoi@vie-publique.sn',
    variable: 'VP_WRITE_TOKEN',
    permissions: [
      ...OBS.flatMap((collection) => ['read', 'create', 'update'].map((action) => ({ collection, action, fields: ['*'] }))),
      ...GEO.map((collection) => ({ collection, action: 'read', fields: ['*'] })),
      // Copie des documents du catalogue de l'Observatoire (slug « onddl-… ») ; les copies de
      // démonstration locales (« observatoire-… ») restent modifiables pour être reprises
      { collection: 'documents', action: 'read', fields: ['id', 'title', 'slug', 'type', 'publish_date', 'source_name', 'source_url', 'status', 'description', 'file'] },
      { collection: 'documents', action: 'create', fields: DOC_CHAMPS, validation: { slug: { _starts_with: 'onddl-' } } },
      { collection: 'documents', action: 'update', fields: DOC_CHAMPS, permissions: DOC_OBSERVATOIRE, validation: { slug: { _starts_with: 'onddl-' } } },
      // fichier joint à la copie d'un document (dépôt seulement)
      { collection: 'directus_files', action: 'create', fields: ['*'] },
      { collection: 'directus_files', action: 'read', fields: ['id', 'title', 'filename_download', 'type', 'filesize'] },
    ],
  },
  {
    cle: 'lecture',
    nom: 'Observatoire – lecture',
    description: "Lecture des données publiées par le service de données et le site de l'Observatoire.",
    email: process.env.OBS_EMAIL_LECTURE ?? 'observatoire-lecture@vie-publique.sn',
    variable: 'VP_READ_TOKEN',
    permissions: [
      ...OBS.map((collection) => ({ collection, action: 'read', fields: ['*'], permissions: PUBLIE })),
      ...GEO.map((collection) => ({ collection, action: 'read', fields: ['*'] })),
      { collection: 'documents', action: 'read', fields: ['id', 'title', 'slug', 'type', 'publish_date', 'source_name', 'source_url', 'file'], permissions: PUBLIE },
      { collection: 'public_person_appointments', action: 'read',
        fields: ['id', 'person', 'municipality', 'position_title', 'position_category', 'category', 'appointment_date', 'end_date', 'is_current'],
        permissions: { _and: [PUBLIE, { municipality: { _nnull: true } }] } },
      { collection: 'public_persons', action: 'read', fields: ['id', 'full_name', 'slug', 'sexe', 'photo'], permissions: PUBLIE },
      { collection: 'public_position_categories', action: 'read', fields: ['id', 'slug', 'label', 'mandate_type'] },
    ],
  },
]

const memeValeur = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const filtreEgal = (champ, valeur) => `&filter[${champ}][_eq]=${encodeURIComponent(valeur)}`

async function trouver(client, chemin, champ, valeur) {
  const r = await client.requete(`${chemin}?limit=1&fields=*${filtreEgal(champ, valeur)}`)
  return r[0] ?? null
}

async function main() {
  const o = options()
  const config = cible(o)
  const client = new Directus(config, config.nom)
  const ecrire = o.update
  const jetons = []

  console.log(`Cible : ${config.nom} – ${config.url} (${ecrire ? 'ÉCRITURE' : 'simulation'})\n`)

  const collections = new Set((await client.collections()).map((c) => c.collection))
  const manquantes = [...new Set(ACCES.flatMap((a) => a.permissions.map((p) => p.collection)))].filter((c) => !c.startsWith('directus_') && !collections.has(c))
  if (manquantes.length) throw new Error(`Collections absentes de la cible : ${manquantes.join(', ')} (lancer 01-obs-collections.mjs).`)

  for (const a of ACCES) {
    console.log(`« ${a.nom} »`)

    // --- policy ---
    let policy = await trouver(client, '/policies', 'name', a.nom)
    if (!policy) {
      console.log('  policy : à créer')
      if (ecrire) policy = await client.requete('/policies', { method: 'POST', body: JSON.stringify({
        name: a.nom, icon: 'monitoring', description: a.description, admin_access: false, app_access: false, enforce_tfa: false }) })
    } else console.log('  policy : présente')

    // --- permissions ---
    const existantes = policy?.id
      ? await client.requete(`/permissions?limit=-1&fields=*${filtreEgal('policy', policy.id)}`)
      : []
    let creees = 0, modifiees = 0
    for (const p of a.permissions) {
      const voulue = { collection: p.collection, action: p.action, fields: p.fields, permissions: p.permissions ?? null, validation: p.validation ?? null, presets: null }
      const ex = existantes.find((e) => e.collection === p.collection && e.action === p.action)
      if (!ex) {
        creees++
        if (ecrire) await client.requete('/permissions', { method: 'POST', body: JSON.stringify({ ...voulue, policy: policy.id }) })
      } else if (!memeValeur([...(ex.fields ?? [])].sort(), [...p.fields].sort()) || !memeValeur(ex.permissions, voulue.permissions) || !memeValeur(ex.validation, voulue.validation)) {
        modifiees++
        if (ecrire) await client.requete(`/permissions/${ex.id}`, { method: 'PATCH', body: JSON.stringify({ fields: p.fields, permissions: voulue.permissions, validation: voulue.validation }) })
      }
    }
    const enTrop = existantes.filter((e) => !a.permissions.some((p) => p.collection === e.collection && p.action === e.action))
    console.log(`  permissions : ${creees} à créer, ${modifiees} à mettre à jour, ${a.permissions.length - creees - modifiees} à jour`)
    for (const e of enTrop) console.log(`  ⚠ permission non prévue (laissée en place) : ${e.collection} / ${e.action}`)

    // --- rôle + lien rôle -> policy ---
    let role = await trouver(client, '/roles', 'name', a.nom)
    if (!role) {
      console.log('  rôle : à créer')
      if (ecrire) role = await client.requete('/roles', { method: 'POST', body: JSON.stringify({ name: a.nom, icon: 'smart_toy', description: a.description }) })
    } else console.log('  rôle : présent')
    if (role?.id && policy?.id) {
      const lien = await client.requete(`/access?limit=1&fields=id${filtreEgal('role', role.id)}${filtreEgal('policy', policy.id)}`)
      if (!lien.length) {
        console.log('  rattachement rôle → policy : à créer')
        if (ecrire) await client.requete('/access', { method: 'POST', body: JSON.stringify({ role: role.id, policy: policy.id }) })
      }
    } else if (!ecrire) console.log('  rattachement rôle → policy : à créer')

    // --- utilisateur technique + jeton ---
    let user = await trouver(client, '/users', 'email', a.email)
    const jeton = randomBytes(32).toString('hex')
    if (!user) {
      console.log(`  utilisateur ${a.email} : à créer, avec jeton`)
      if (ecrire) {
        user = await client.requete('/users', { method: 'POST', body: JSON.stringify({
          email: a.email, first_name: 'Observatoire', last_name: a.cle, role: role.id, status: 'active', token: jeton }) })
        jetons.push([a.variable, jeton])
      }
    } else {
      const aCorriger = user.role !== role?.id
      console.log(`  utilisateur ${a.email} : présent${aCorriger ? ', rôle à corriger' : ''}${o.rotation ? ', jeton à régénérer' : ''}`)
      if (ecrire && (aCorriger || o.rotation)) {
        await client.requete(`/users/${user.id}`, { method: 'PATCH', body: JSON.stringify({
          role: role.id, ...(o.rotation ? { token: jeton } : {}) }) })
        if (o.rotation) jetons.push([a.variable, jeton])
      }
    }
    console.log('')
  }

  if (!ecrire) {
    console.log("Simulation : rien n'a été écrit. Relancer avec --update.")
    return
  }
  if (jetons.length) {
    console.log('Jetons à reporter (affichés une seule fois) :')
    for (const [variable, valeur] of jetons) console.log(`  ${variable}=${valeur}`)
  } else {
    console.log('Aucun nouveau jeton : les comptes existaient déjà (--rotation pour en générer).')
  }
}

// Faux vie-publique local uniquement : champ « file » des documents (absent du schéma répliqué) et
// fichiers lisibles sans jeton, comme les documents publiés de vie-publique, pour que les liens du
// site de l'Observatoire s'ouvrent.
async function fichiersPublicsLocal() {
  const o = options()
  const config = cible(o)
  if (config.nom !== 'local') return
  const client = new Directus(config, config.nom)
  // Le schéma répliqué ne reprend pas le fichier joint des documents (documents.file -> directus_files)
  const champs = (await client.champs('documents')).map((f) => f.field)
  console.log(`\nChamp documents.file (local) : ${champs.includes('file') ? 'présent' : o.update ? 'ajouté' : 'à ajouter'}`)
  if (!champs.includes('file') && o.update) {
    await client.requete('/fields/documents', { method: 'POST', body: JSON.stringify({
      field: 'file', type: 'uuid', meta: { interface: 'file', display: 'file', special: ['file'], note: 'Fichier du document.' }, schema: { is_nullable: true } }) })
    await client.requete('/relations', { method: 'POST', body: JSON.stringify({
      collection: 'documents', field: 'file', related_collection: 'directus_files', schema: { on_delete: 'SET NULL' } }) })
  }
  const publique = (await client.requete('/policies?limit=-1&fields=id,name')).find((p) => p.name === '$t:public_label')
  if (!publique) return console.log('Policy publique introuvable : fichiers non ouverts au public.')
  const [ex] = await client.requete(`/permissions?limit=1&fields=id${filtreEgal('policy', publique.id)}${filtreEgal('collection', 'directus_files')}${filtreEgal('action', 'read')}`)
  console.log(`\nAccès public aux fichiers (local) : ${ex ? 'présent' : o.update ? 'ajouté' : 'à ajouter'}`)
  if (!ex && o.update) {
    await client.requete('/permissions', { method: 'POST', body: JSON.stringify({ policy: publique.id, collection: 'directus_files', action: 'read', fields: ['*'] }) })
  }
}

main().then(fichiersPublicsLocal).catch((e) => {
  console.error(e.message)
  process.exit(1)
})
