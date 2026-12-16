#!/usr/bin/env node
/**
 * Rôles et droits de l'atelier (Directus 11 : une policy + un rôle par profil).
 *
 * Profils humains (accès à l'interface, utilisateurs invités ensuite par l'administrateur) :
 *   Analyste        dépose les fichiers, corrige les lignes et les anomalies, propose « À valider ».
 *                   Ne peut ni valider, ni supprimer.
 *   Validateur      tout ce que voit l'analyste ; valide ou rejette (motif obligatoire) ;
 *                   publie les contenus et les indicateurs.
 *   Administrateur  tous droits sur les collections de l'atelier, suppression comprise.
 *                   N'est PAS administrateur Directus (pas de droits sur le schéma ni les réglages).
 *
 * Comptes techniques (sans interface, jeton statique généré à la création, affiché une fois) :
 *   service-donnees  import, contrôles, miroir, envois         -> DIRECTUS_SERVICE_TOKEN
 *   front            lecture des contenus publiés, des lignes validées et du miroir -> FRONT_ATELIER_TOKEN
 *
 * Usage :
 *   node --env-file=.env.local atelier/02-roles-atelier.mjs [--update] [--rotation]
 */
import { randomBytes } from 'node:crypto'

import { Directus, options } from '../vie-publique/lib/directus.mjs'
import { configDirectus } from '../vie-publique/lib/env.mjs'

const LIGNES = ['atelier_lignes_finances', 'atelier_lignes_gouvernance', 'atelier_lignes_valeurs']
const MIROIR = ['miroir_entites', 'miroir_noms']
const CONTENUS = ['contenus_pages', 'contenus_publications', 'contenus_documents']
const CIRCUIT = ['atelier_imports', ...LIGNES, 'atelier_anomalies', 'atelier_correspondances', 'atelier_envois', 'atelier_indicateurs']
const TOUT = [...CIRCUIT, ...MIROIR, ...CONTENUS]

const EN_COURS = { etat: { _in: ['brouillon', 'a_valider'] } }
const MOTIF_SI_REJET = { _or: [{ etat: { _neq: 'rejete' } }, { motif_rejet: { _nnull: true } }] }
const p = (collection, action, extra = {}) => ({ collection, action, ...extra })
const lire = (collections, extra = {}) => collections.map((collection) => ({ collection, action: 'read', ...extra }))
// Boutons des flows (Relancer, Envoyer, Calculer…) : l'interface Directus et l'espace de gestion
// doivent pouvoir lire les flows ; le service de données revérifie le rôle avant tout envoi.
// Signalements du site public : le courriel du signalant n'est visible que des validateurs et administrateurs
const SIGNALEMENTS = 'atelier_signalements'
const CHAMPS_SIGNALEMENT_SANS_COURRIEL = ['id', 'type', 'entity', 'objet', 'indicateur', 'message', 'proposition', 'statut', 'reponse', 'date_created', 'date_updated', 'user_updated']
const SUIVI_SIGNALEMENT = p(SIGNALEMENTS, 'update', { fields: ['statut', 'reponse'],
  validation: { _or: [{ statut: { _neq: 'non_retenu' } }, { reponse: { _nnull: true } }] } })
// Journal : activité et révisions des collections de l'atelier, noms des auteurs
const JOURNAL = [
  p('directus_activity', 'read', { fields: ['id', 'action', 'user', 'timestamp', 'collection', 'item', 'revisions'], permissions: { collection: { _starts_with: 'atelier_' } } }),
  p('directus_revisions', 'read', { fields: ['id', 'activity', 'collection', 'item', 'delta'], permissions: { collection: { _starts_with: 'atelier_' } } }),
  p('directus_users', 'read', { fields: ['id', 'first_name', 'last_name', 'email'] }),
]
const FLOWS = { collection: 'directus_flows', action: 'read', fields: ['id', 'name', 'icon', 'color', 'description', 'status', 'trigger', 'options'], permissions: { trigger: { _eq: 'manual' } } }

const ACCES = [
  {
    nom: 'Atelier – Analyste', app: true,
    description: 'Dépose les fichiers, corrige lignes et anomalies, propose à la validation.',
    permissions: [
      FLOWS,
      ...lire(TOUT), p('directus_files', 'read'), p('directus_files', 'create'),
      p('atelier_imports', 'create', { fields: ['fichier', 'theme', 'region', 'document', 'source_document', 'source_edition'] }),
      ...LIGNES.flatMap((c) => [
        p(c, 'create', { validation: { etat: { _eq: 'brouillon' } } }),
        p(c, 'update', { permissions: EN_COURS, validation: EN_COURS }),
      ]),
      p('atelier_anomalies', 'update', { fields: ['statut', 'note'] }),
      p('atelier_correspondances', 'create'), p('atelier_correspondances', 'update'),
      p(SIGNALEMENTS, 'read', { fields: CHAMPS_SIGNALEMENT_SANS_COURRIEL }), SUIVI_SIGNALEMENT, ...JOURNAL,
      p('atelier_indicateurs', 'create', { validation: { etat: { _eq: 'brouillon' } } }),
      p('atelier_indicateurs', 'update', { permissions: { etat: { _eq: 'brouillon' } }, validation: { etat: { _eq: 'brouillon' } } }),
      ...CONTENUS.flatMap((c) => [
        p(c, 'create', { validation: { etat: { _eq: 'brouillon' } } }),
        p(c, 'update', { permissions: { etat: { _eq: 'brouillon' } }, validation: { etat: { _eq: 'brouillon' } } }),
      ]),
    ],
  },
  {
    nom: 'Atelier – Validateur', app: true,
    description: 'Valide ou rejette les lignes (motif obligatoire), publie contenus et indicateurs.',
    permissions: [
      FLOWS,
      ...lire(TOUT), p('directus_files', 'read'), p('directus_files', 'create'),
      p('atelier_imports', 'create', { fields: ['fichier', 'theme', 'region', 'document', 'source_document', 'source_edition'] }),
      ...LIGNES.flatMap((c) => [p(c, 'create'), p(c, 'update', { validation: MOTIF_SI_REJET })]),
      p('atelier_imports', 'update', { fields: ['motif_retour'] }),
      p('atelier_anomalies', 'update', { fields: ['statut', 'note'] }),
      p('atelier_correspondances', 'create'), p('atelier_correspondances', 'update'),
      p(SIGNALEMENTS, 'read'), SUIVI_SIGNALEMENT, ...JOURNAL,
      p('atelier_indicateurs', 'create'), p('atelier_indicateurs', 'update'),
      ...CONTENUS.flatMap((c) => [p(c, 'create'), p(c, 'update')]),
    ],
  },
  {
    nom: 'Atelier – Administrateur', app: true,
    description: "Tous droits sur les collections de l'atelier. Pas d'accès au schéma ni aux réglages Directus.",
    permissions: [
      FLOWS,
      ...[...TOUT, SIGNALEMENTS].flatMap((c) => ['create', 'read', 'update', 'delete'].map((a) => p(c, a))),
      ...['create', 'read', 'update', 'delete'].map((a) => p('directus_files', a)),
      ...JOURNAL,
    ],
  },
  {
    nom: 'Atelier – service de données', app: false, utilisateur: 'service-donnees@observatoire.example.com', variable: 'DIRECTUS_SERVICE_TOKEN',
    description: 'Compte technique du service de données : import, contrôles, miroir, envois.',
    permissions: [
      p('directus_files', 'read'), p('directus_files', 'create'),   // classeur du calcul des indicateurs
      // contrôle du rôle de l'utilisateur qui demande un envoi vers vie-publique
      p('directus_users', 'read', { fields: ['id', 'role'] }), p('directus_roles', 'read', { fields: ['id', 'name'] }),
      ...[...CIRCUIT, ...MIROIR].flatMap((c) => ['create', 'read', 'update'].map((a) => p(c, a))),
      ...['atelier_anomalies', ...MIROIR].map((c) => p(c, 'delete')),
      // lignes que le fichier ne contient plus, tant qu'elles ne sont ni validées ni rejetées
      ...LIGNES.map((c) => p(c, 'delete', { permissions: EN_COURS })),
      // catalogue des documents : lecture, et copie vie-publique notée à la publication
      p('contenus_documents', 'read'), p('contenus_documents', 'update', { fields: ['vp_document', 'vp_publie_le', 'vp_lien', 'vp_fichier', 'vp_fichier_source'] }),
    ],
  },
  {
    nom: 'Atelier – front', app: false, utilisateur: 'front@observatoire.example.com', variable: 'FRONT_ATELIER_TOKEN',
    description: 'Compte technique du site : contenus publiés, lignes validées (secours), miroir, dépôt des signalements.',
    permissions: [
      ...lire(CONTENUS, { permissions: { etat: { _eq: 'publie' } } }),
      ...lire(LIGNES, { permissions: { etat: { _eq: 'valide' } } }),
      ...lire(['atelier_indicateurs'], { permissions: { etat: { _eq: 'valide' } } }),
      ...lire(MIROIR),
      p('directus_files', 'read'),
      // dépôt des signalements du site public (jamais relus : seul l'identifiant revient)
      p(SIGNALEMENTS, 'create', { fields: ['type', 'entity', 'objet', 'indicateur', 'message', 'proposition', 'courriel'], presets: { statut: 'recu' } }),
      p(SIGNALEMENTS, 'read', { fields: ['id'] }),
    ],
  },
]

const memeValeur = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const eq = (champ, valeur) => `&filter[${champ}][_eq]=${encodeURIComponent(valeur)}`
const trouver = async (client, chemin, champ, valeur) =>
  (await client.requete(`${chemin}?limit=1&fields=*${eq(champ, valeur)}`))[0] ?? null

async function main() {
  const o = options()
  const config = configDirectus({ cible: 'ATELIER' })
  const client = new Directus(config, 'atelier')
  const ecrire = o.update
  const jetons = []
  console.log(`Cible : ${config.url} (${ecrire ? 'ÉCRITURE' : 'simulation'})\n`)

  for (const a of ACCES) {
    console.log(`« ${a.nom} »`)
    let policy = await trouver(client, '/policies', 'name', a.nom)
    if (!policy) {
      console.log('  policy : à créer')
      if (ecrire) policy = await client.requete('/policies', { method: 'POST', body: JSON.stringify({
        name: a.nom, icon: a.app ? 'badge' : 'smart_toy', description: a.description, admin_access: false, app_access: a.app, enforce_tfa: false }) })
    } else if (policy.app_access !== a.app) {
      console.log('  policy : accès interface à corriger')
      if (ecrire) await client.requete(`/policies/${policy.id}`, { method: 'PATCH', body: JSON.stringify({ app_access: a.app }) })
    }

    const existantes = policy?.id ? await client.requete(`/permissions?limit=-1&fields=*${eq('policy', policy.id)}`) : []
    let creees = 0, modifiees = 0
    for (const perm of a.permissions) {
      const voulue = { fields: perm.fields ?? ['*'], permissions: perm.permissions ?? null, validation: perm.validation ?? null, presets: perm.presets ?? null }
      const ex = existantes.find((e) => e.collection === perm.collection && e.action === perm.action)
      if (!ex) {
        creees++
        if (ecrire) await client.requete('/permissions', { method: 'POST', body: JSON.stringify({ policy: policy.id, collection: perm.collection, action: perm.action, ...voulue }) })
      } else if (!memeValeur([...(ex.fields ?? [])].sort(), [...voulue.fields].sort()) || !memeValeur(ex.permissions, voulue.permissions) || !memeValeur(ex.validation, voulue.validation) || !memeValeur(ex.presets, voulue.presets)) {
        modifiees++
        if (ecrire) await client.requete(`/permissions/${ex.id}`, { method: 'PATCH', body: JSON.stringify(voulue) })
      }
    }
    console.log(`  permissions : ${creees} à créer, ${modifiees} à mettre à jour, ${a.permissions.length - creees - modifiees} à jour`)

    let role = await trouver(client, '/roles', 'name', a.nom)
    if (!role) {
      console.log('  rôle : à créer')
      if (ecrire) role = await client.requete('/roles', { method: 'POST', body: JSON.stringify({ name: a.nom, icon: a.app ? 'badge' : 'smart_toy', description: a.description }) })
    }
    if (role?.id && policy?.id) {
      const lien = await client.requete(`/access?limit=1&fields=id${eq('role', role.id)}${eq('policy', policy.id)}`)
      if (!lien.length && ecrire) await client.requete('/access', { method: 'POST', body: JSON.stringify({ role: role.id, policy: policy.id }) })
    }

    if (a.utilisateur) {
      let user = await trouver(client, '/users', 'email', a.utilisateur)
      const jeton = randomBytes(32).toString('hex')
      if (!user) {
        console.log(`  utilisateur ${a.utilisateur} : à créer, avec jeton`)
        if (ecrire) {
          await client.requete('/users', { method: 'POST', body: JSON.stringify({ email: a.utilisateur, first_name: 'Compte technique', last_name: a.nom, role: role.id, status: 'active', token: jeton }) })
          jetons.push([a.variable, jeton])
        }
      } else if (ecrire && (user.role !== role.id || o.rotation)) {
        await client.requete(`/users/${user.id}`, { method: 'PATCH', body: JSON.stringify({ role: role.id, ...(o.rotation ? { token: jeton } : {}) }) })
        if (o.rotation) jetons.push([a.variable, jeton])
      }
    }
    console.log('')
  }

  if (!ecrire) return console.log("Simulation : rien n'a été écrit. Relancer avec --update.")
  if (jetons.length) {
    console.log('Jetons à reporter (affichés une seule fois) :')
    for (const [v, j] of jetons) console.log(`  ${v}=${j}`)
  }
  console.log('Utilisateurs humains : les inviter dans l’atelier (Paramètres > Utilisateurs) avec le rôle voulu.')
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
