#!/usr/bin/env node
/**
 * Catalogue des documents de l'Observatoire (Contenus › Documents), géré dans l'atelier.
 *
 * 1. Chargement des fichiers d'un dossier (par défaut « ../Tonux ONDDL ») :
 *      - synthèses régionales FL et GL (sources des imports) ;
 *      - rapports, études et jeux de données (métadonnées du catalogue du POC, sinon tirées du nom).
 *    Un document existant (même slug) n'est pas modifié. Les fichiers sont joints aux documents.
 * 2. Reprise : les imports qui citaient directement un document de vie-publique (champ
 *    source_document) sont rattachés au document du catalogue correspondant (synthèse de la même
 *    région et du même thème, sinon document créé d'après le document vie-publique). La copie
 *    vie-publique existante est adoptée : les données déjà envoyées ne changent pas de version.
 *
 * 3. Copie dans vie-publique : la fiche et le fichier de chaque document publié y sont créés ou mis
 *    à jour ; le lien vie-publique est celui qu'affiche le site.
 *
 * Usage :
 *   node --env-file=.env.local atelier/07-documents.mjs                 simulation
 *   node --env-file=.env.local atelier/07-documents.mjs --update        écriture (documents « publiés »)
 *   options : --dossier="../Tonux ONDDL"  --brouillon (documents créés en brouillon, à publier par un validateur)
 */
import { readdirSync, statSync } from 'node:fs'
import { basename, extname, join, resolve, relative } from 'node:path'
import { Directus, options, pluriel } from '../vie-publique/lib/directus.mjs'
import { configDirectus } from '../vie-publique/lib/env.mjs'
import { assurerDocument, documentSynthese, metaPoc, norm, slug, slugSynthese, syntheseDe } from './lib/documents.mjs'

const o = options()
const DOSSIER = resolve(typeof o.dossier === 'string' ? o.dossier : '../Tonux ONDDL')
const ETAT = o.brouillon ? 'brouillon' : 'publie'
// Dossiers du catalogue documentaire (les autres fichiers de « Tonux ONDDL » sont des pièces du projet)
const SOUS_DOSSIERS = ['Rapport ONDDL_ ADL', 'Document sur le net ONDDL', 'DONNES', 'SYNTHESE FINANCE LOCALE', 'SYNTHESES GOUVENANCE', 'SYNTHESES GOUVERNANCE']
const EXTENSIONS = new Set(['.pdf', '.xlsx', '.xls', '.xlsb', '.docx', '.doc', ''])

const atelier = new Directus(configDirectus({ cible: 'ATELIER' }), 'atelier')
let vp = null
for (const c of ['LOCAL', 'CMS']) { try { vp = new Directus(configDirectus({ cible: c }), 'vie-publique'); break } catch {} }

function fichiers() {
  const out = []
  const parcourir = (d) => {
    for (const nom of readdirSync(d)) {
      if (nom.startsWith('.') || nom.startsWith('~$')) continue
      const p = join(d, nom)
      const s = statSync(p)
      if (s.isDirectory()) parcourir(p)
      else if (s.size >= 1024 && EXTENSIONS.has(extname(nom).toLowerCase())) out.push({ chemin: p, nom, taille: s.size })
    }
  }
  for (const sd of readdirSync(DOSSIER)) if (SOUS_DOSSIERS.some((x) => norm(x) === norm(sd))) parcourir(join(DOSSIER, sd))
  return out
}

async function reprise() {
  const imports = await atelier.lireTout('atelier_imports', ['id', 'source_document', 'source_edition', 'theme', 'region'], '&filter[document][_null]=true&filter[source_document][_nnull]=true')
  if (!imports.length) return console.log('\nReprise : aucun import à rattacher.')
  console.log(`\nReprise : ${pluriel(imports.length, 'import')} cite(nt) directement un document de vie-publique.`)
  const regions = new Map((await atelier.lireTout('miroir_entites', ['id', 'name_current'], '&filter[level][_eq]=region')).map((r) => [r.id, r.name_current]))
  const docs = await atelier.lireTout('contenus_documents', ['id', 'slug', 'titre', 'vp_document'])
  for (const i of imports) {
    // 1. la synthèse régionale du catalogue (les indicateurs calculés citent la synthèse des finances)
    const theme = i.theme === 'gouvernance' ? 'gouvernance' : 'finances'
    let doc = i.region ? docs.find((d) => d.slug === slugSynthese(theme, regions.get(i.region) ?? '')) : null
    // 2. sinon un document déjà repris pour la même copie vie-publique, 3. sinon un document créé d'après elle
    doc ??= docs.find((d) => d.vp_document === i.source_document)
    if (!doc) {
      let d = null
      try { d = vp ? await vp.requete(`/items/documents/${i.source_document}?fields=id,title,description,source_name,publish_date`) : null } catch {}
      const titre = d?.title ?? i.source_edition
      doc = { id: null, slug: `vp-${i.source_document}-${slug(titre).slice(0, 60)}`, titre, vp_document: i.source_document }
      if (o.update) {
        doc.id = (await atelier.requete('/items/contenus_documents', { method: 'POST', body: JSON.stringify({
          titre, slug: doc.slug, type: 'Synthèse régionale', theme: theme === 'finances' ? 'Finances locales' : 'Gouvernance',
          producteur: d?.source_name ?? null, annee: d?.publish_date ? Number(String(d.publish_date).slice(0, 4)) : null,
          description: d?.description ?? null, zone: 'National', etat: 'publie', vp_document: i.source_document }) })).id
      }
      docs.push(doc)
    }
    // La copie vie-publique existante est adoptée par le document : pas de nouvelle copie, pas de nouvelle version des données
    // (une seule fois : une copie déjà adoptée par un autre document n'est pas partagée)
    if (!doc.vp_document && !docs.some((d) => d.vp_document === i.source_document)) {
      doc.vp_document = i.source_document
      if (o.update) await atelier.requete(`/items/contenus_documents/${doc.id}`, { method: 'PATCH', body: JSON.stringify({ vp_document: i.source_document }) })
    }
    console.log(`  import #${i.id} (${i.source_edition}) → « ${doc.titre} »`)
    if (!o.update) continue
    await atelier.requete(`/items/atelier_imports/${i.id}`, { method: 'PATCH', body: JSON.stringify({ document: doc.id }) })
    const col = { finances: 'atelier_lignes_finances', gouvernance: 'atelier_lignes_gouvernance', indicateurs: 'atelier_lignes_valeurs' }[i.theme]
    if (col) {
      await atelier.requete(`/items/${col}`, { method: 'PATCH', body: JSON.stringify({
        query: { filter: { import: { _eq: i.id }, document: { _null: true } }, limit: -1 }, data: { document: doc.id } }) })
    }
  }
}

async function catalogue() {
  const regions = await atelier.lireTout('miroir_entites', ['id', 'name_current'], '&filter[level][_eq]=region')
  const liste = fichiers()
  console.log(`\nCatalogue : ${pluriel(liste.length, 'fichier')} dans ${relative(process.cwd(), DOSSIER) || DOSSIER}`)
  let crees = 0, presents = 0
  const vus = new Set()
  for (const f of liste) {
    const s = syntheseDe(f.nom)
    let doc
    if (s) {
      const region = regions.find((r) => norm(r.name_current) === norm(s.region))
      if (!region) { console.log(`  ? ${f.nom} : région « ${s.region} » inconnue, ignoré`); continue }
      doc = documentSynthese(s.theme, region.name_current, region.id, f.nom, ETAT)
    } else {
      const m = metaPoc(f.nom)
      const titre = m?.t ?? basename(f.nom, extname(f.nom)).replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim()
      const region = m?.z ? regions.find((r) => norm(r.name_current) === norm(m.z)) : null
      doc = { titre, slug: slug(titre), type: m?.ty ?? (/\.xls/i.test(f.nom) ? 'Jeu de données' : 'Rapport'), theme: m?.th ?? null,
              producteur: m?.p ?? null, annee: m?.y ?? null, zone: m?.z ?? 'National', region: region?.id ?? null, pages: m?.pg ?? null,
              description: m ? null : `Fichier « ${f.nom} » du fonds documentaire de l'ONDDL ; métadonnées à compléter.`, etat: ETAT }
    }
    if (vus.has(doc.slug)) continue
    vus.add(doc.slug)
    if (!o.update) {
      const [ex] = await atelier.requete(`/items/contenus_documents?limit=1&fields=id&filter[slug][_eq]=${encodeURIComponent(doc.slug)}`)
      console.log(`  ${ex ? '=' : '+'} ${doc.titre}`)
      ex ? presents++ : crees++
      continue
    }
    const r = await assurerDocument(atelier, doc, f)
    console.log(`  ${r.cree ? '+' : '='} ${doc.titre}`)
    r.cree ? crees++ : presents++
  }
  console.log(`  ${crees} ${o.update ? 'créés' : 'à créer'}, ${presents} déjà présents`)
}

async function main() {
  console.log(`Atelier : ${atelier.url} (${o.update ? 'ÉCRITURE' : 'simulation'})`)
  await catalogue()
  await reprise()
  if (o.update) {
    // Copie dans vie-publique (fiche et fichier) de tous les documents publiés : les nouveaux sont
    // copiés dès leur création, ceci rattrape ceux qui existaient déjà
    const flows = await atelier.requete('/flows?fields=id,name&limit=-1')
    const f = flows.find((x) => x.name === 'Publier dans vie-publique')
    if (f) {
      await atelier.requete(`/flows/trigger/${f.id}`, { method: 'POST', body: JSON.stringify({ collection: 'contenus_documents' }) })
      console.log('\nCopie des documents publiés dans vie-publique lancée (quelques secondes à quelques minutes).')
    } else console.log('\nFlow « Publier dans vie-publique » absent : lancer make schema.')
  }
  if (!o.update) console.log('\nSimulation : relancer avec --update.')
  else console.log('\nTerminé. Le catalogue est dans l’espace gestion › Documents (et Contenus › Documents dans Directus).')
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
