#!/usr/bin/env node
/**
 * Crée dans le faux vie-publique LOCAL un document source de démonstration, pour tester l'envoi
 * (obs_* exige un source_document qui existe dans `documents`).
 *
 * Local uniquement (LOCAL_API_URL) : sur les instances réelles, les documents sources sont créés
 * par l'équipe vie-publique. Relançable : le document est retrouvé par son slug.
 *
 * Usage : node --env-file=.env.local vie-publique/12-document-demo-local.mjs [--update]
 * Affiche l'identifiant à saisir dans « source_document » de l'import.
 */
import { Directus, options } from './lib/directus.mjs'
import { configDirectus } from './lib/env.mjs'

const DOCUMENT = {
  status: 'published',
  title: 'Synthèse des finances locales – Région de Kolda (démonstration)',
  slug: 'observatoire-demo-synthese-finances-locales-kolda',
  description: "Document de démonstration créé pour tester l'envoi de l'Observatoire vers vie-publique en local.",
  source_name: 'ONDDL – Agence régionale de développement de Kolda',
}

async function main() {
  const o = options()
  const local = new Directus(configDirectus({ cible: 'LOCAL' }), 'local')
  if (process.env.CMS_API_URL && local.url === process.env.CMS_API_URL.replace(/\/+$/, '')) {
    throw new Error('LOCAL_API_URL désigne l’instance de test : script réservé au faux vie-publique local.')
  }
  const [ex] = await local.requete(`/items/documents?limit=1&fields=id,title&filter[slug][_eq]=${DOCUMENT.slug}`)
  if (ex) return console.log(`Document de démonstration présent : source_document = ${ex.id}`)
  if (!o.update) return console.log("Document de démonstration à créer. Simulation : relancer avec --update.")
  const cree = await local.requete('/items/documents', { method: 'POST', body: JSON.stringify(DOCUMENT) })
  console.log(`Document de démonstration créé : source_document = ${cree.id}`)
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
