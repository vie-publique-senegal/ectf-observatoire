#!/usr/bin/env node
/**
 * Flows de l'atelier : ils relient l'interface Directus au service de données.
 *
 *   « Traiter un import »            à la création d'un import  -> POST {DONNEES_URL}/imports
 *   « Relancer le traitement »       bouton sur un import         -> même appel, pour l'import sélectionné
 *   « Envoyer à vie-publique »       bouton sur un import         -> POST {DONNEES_URL}/envois (rôle vérifié par le service)
 *   « Publier dans vie-publique »    bouton sur les documents     -> POST {DONNEES_URL}/documents/publier (copie dans documents)
 *   « Synchroniser le référentiel »  bouton sur le miroir         -> POST {DONNEES_URL}/miroir/synchroniser
 *
 * Les URL et le jeton viennent des variables d'environnement de Directus (DONNEES_URL,
 * DONNEES_TOKEN), autorisées par FLOWS_ENV_ALLOW_LIST dans docker-compose.yml.
 *
 * Usage : node --env-file=.env.local atelier/03-flows-atelier.mjs [--update]
 */
import { Directus, options } from '../vie-publique/lib/directus.mjs'
import { configDirectus } from '../vie-publique/lib/env.mjs'

const appel = (chemin, corps) => ({
  type: 'request',
  options: {
    method: 'POST',
    url: `{{$env.DONNEES_URL}}${chemin}`,
    headers: [{ header: 'Authorization', value: 'Bearer {{$env.DONNEES_TOKEN}}' }],
    body: corps,
  },
})

const FLOWS = [
  {
    name: 'Traiter un import', icon: 'upload_file', color: '#2563EB',
    description: 'Lance la lecture et les contrôles dès qu’un fichier est déposé.',
    trigger: 'event', accountability: 'all',
    options: { type: 'action', scope: ['items.create'], collections: ['atelier_imports'] },
    operation: appel('/imports', '{"import_id": "{{$trigger.key}}"}'),
  },
  {
    name: 'Relancer le traitement', icon: 'replay', color: '#2563EB',
    description: 'Relit le fichier de l’import sélectionné (après ajout d’une correspondance, par exemple).',
    trigger: 'manual', accountability: 'all',
    options: { collections: ['atelier_imports'], location: 'item', requireConfirmation: false },
    operation: appel('/imports', '{"import_id": "{{$trigger.body.keys[0]}}"}'),
  },
  {
    name: 'Envoyer à vie-publique', icon: 'send', color: '#9333EA',
    description: 'Envoie les lignes validées de l’import vers vie-publique (validateur ou administrateur).',
    trigger: 'manual', accountability: 'all',
    options: { collections: ['atelier_imports'], location: 'item', requireConfirmation: true,
               confirmationDescription: 'Envoyer à vie-publique les lignes validées de cet import ? Elles y seront publiées.' },
    operation: appel('/envois', '{"import_id": "{{$trigger.body.keys[0]}}", "utilisateur": "{{$accountability.user}}"}'),
  },
  {
    name: 'Calculer les indicateurs', icon: 'calculate', color: '#EA580C',
    description: 'Calcule IND-02 à IND-08 pour la région à partir des finances validées ; le résultat arrive comme un import « indicateurs ».',
    trigger: 'manual', accountability: 'all',
    options: { collections: ['miroir_entites'], location: 'item', requireConfirmation: true,
               confirmationDescription: 'Calculer les indicateurs financiers de la région de cette entité ? Seules les années entièrement validées sont calculées.' },
    operation: appel('/indicateurs/calculer', '{"region": {{$trigger.body.keys[0]}}, "utilisateur": "{{$accountability.user}}"}'),
  },
  {
    name: 'Envoyer le catalogue à vie-publique', icon: 'publish', color: '#9333EA',
    description: 'Publie les indicateurs validés dans obs_indicators (validateur ou administrateur).',
    trigger: 'manual', accountability: 'all',
    options: { collections: ['atelier_indicateurs'], location: 'collection', requireSelection: false, requireConfirmation: true,
               confirmationDescription: 'Publier dans vie-publique tous les indicateurs « Validé » du catalogue ?' },
    operation: appel('/indicateurs/catalogue', '{"utilisateur": "{{$accountability.user}}"}'),
  },
  {
    // Publication, modification ou archivage d'un document : sa copie vie-publique suit. Les mises à
    // jour faites par le service lui-même (champs vp_*) sont ignorées par le service.
    name: 'Copier un nouveau document dans vie-publique', icon: 'cloud_sync', color: '#9333EA',
    description: 'À la création d’un document publié du catalogue : crée sa copie dans vie-publique.',
    trigger: 'event', accountability: 'all',
    options: { type: 'action', scope: ['items.create'], collections: ['contenus_documents'] },
    operation: appel('/documents/publier', '{"ids": [{{$trigger.key}}], "champs": {{$trigger.payload}}, "evenement": true}'),
  },
  {
    name: 'Copier un document modifié dans vie-publique', icon: 'cloud_sync', color: '#9333EA',
    description: 'À la modification d’un document du catalogue : met à jour (ou archive) sa copie dans vie-publique.',
    trigger: 'event', accountability: 'all',
    options: { type: 'action', scope: ['items.update'], collections: ['contenus_documents'] },
    operation: appel('/documents/publier', '{"ids": {{$trigger.keys}}, "champs": {{$trigger.payload}}, "evenement": true}'),
  },
  {
    name: 'Publier dans vie-publique', icon: 'cloud_upload', color: '#9333EA',
    description: 'Crée ou met à jour dans vie-publique la copie des documents sélectionnés (tous les documents publiés si aucune sélection).',
    trigger: 'manual', accountability: 'all',
    options: { collections: ['contenus_documents'], location: 'collection', requireSelection: false, requireConfirmation: true,
               confirmationDescription: 'Publier dans vie-publique la copie des documents sélectionnés (ou de tous les documents publiés) ?' },
    operation: appel('/documents/publier', '{"ids": "{{$trigger.body.keys}}", "utilisateur": "{{$accountability.user}}"}'),
  },
  {
    name: 'Synchroniser le référentiel', icon: 'sync', color: '#16A34A',
    description: 'Recopie les collectivités et graphies de vie-publique dans le miroir.',
    trigger: 'manual', accountability: 'all',
    options: { collections: ['miroir_entites'], location: 'collection', requireConfirmation: true,
               confirmationDescription: 'Recopier le référentiel depuis vie-publique ?' },
    operation: appel('/miroir/synchroniser', '{}'),
  },
]

async function main() {
  const o = options()
  const config = configDirectus({ cible: 'ATELIER' })
  const client = new Directus(config, 'atelier')
  console.log(`Cible : ${config.url} (${o.update ? 'ÉCRITURE' : 'simulation'})`)

  const existants = await client.requete('/flows?limit=-1&fields=id,name,operation')
  for (const f of FLOWS) {
    const ex = existants.find((e) => e.name === f.name)
    const { operation, ...definition } = f
    if (ex) {
      console.log(`  « ${f.name} » : présent (mis à jour)`)
      if (!o.update) continue
      await client.requete(`/flows/${ex.id}`, { method: 'PATCH', body: JSON.stringify({ ...definition, status: 'active' }) })
      if (ex.operation) {
        await client.requete(`/operations/${ex.operation}`, { method: 'PATCH', body: JSON.stringify({ options: operation.options }) })
      }
      continue
    }
    console.log(`  « ${f.name} » : à créer`)
    if (!o.update) continue
    const flow = await client.requete('/flows', { method: 'POST', body: JSON.stringify({ ...definition, status: 'active' }) })
    const op = await client.requete('/operations', { method: 'POST', body: JSON.stringify({
      flow: flow.id, key: 'appel_service', name: 'Appel du service de données', position_x: 19, position_y: 1, ...operation }) })
    await client.requete(`/flows/${flow.id}`, { method: 'PATCH', body: JSON.stringify({ operation: op.id }) })
  }
  if (!o.update) console.log("\nSimulation : rien n'a été écrit. Relancer avec --update.")
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
