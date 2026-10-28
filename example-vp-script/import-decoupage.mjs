#!/usr/bin/env node
/**
 * Import du découpage administratif du Sénégal dans les collections `geo_*` de Directus.
 *
 * Modes implémentés (`workflow-import-directus.md`) :
 *
 *   `--mode=snapshot`    - amorçage : un CSV de décret déversé intégralement sous un
 *                          unique `geo_events` de type `snapshot_reference` (mode 1).
 *   `--mode=incremental` - décret postérieur appliqué comme un diff daté (mode 2).
 *                          C'est le **diff arbitré** qui pilote les écritures, jamais le
 *                          CSV : les décisions sont lues dans un fichier d'arbitrages
 *                          (`data/arbitrages-diff-<décret>.json`), une entrée par ligne
 *                          du diff. Le CSV du nouveau décret ne sert qu'à deux choses -
 *                          fournir les valeurs cibles et servir de garde-fou : le script
 *                          refuse d'écrire si ce que le fichier d'arbitrages affirme ne
 *                          se retrouve pas dans le CSV.
 *
 * Usage :
 *   node scripts/import-decoupage.mjs --mode=snapshot
 *   node scripts/import-decoupage.mjs --mode=snapshot --update
 *   node scripts/import-decoupage.mjs --mode=incremental
 *   node scripts/import-decoupage.mjs --mode=incremental --update
 *
 * La cible Directus est lue dans `.env` à la racine de ref-geo (voir `.env.example`) :
 * `CMS_API_URL` / `CMS_API_KEY`, ou à défaut `CMS_API_URL` / `CMS_API_KEY`. Une
 * variable déjà présente dans le shell reste prioritaire sur le fichier.
 *
 * Sans `--update`, le script ne fait qu'une simulation (`--dry-run`, comportement par
 * défaut) : il lit Directus, calcule le plan d'écriture et l'affiche, sans rien écrire.
 *
 * Idempotence : upsert sur `geo_entities.slug`, `geo_events.slug` et les clés techniques
 * `uk` des autres collections. Deux exécutions successives produisent le même état, la
 * seconde annonçant 0 création.
 */

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { configDirectus } from './lib/env.mjs'

export const RACINE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
)

// ---------------------------------------------------------------------------
// Paramètres du snapshot 2021-689
// ---------------------------------------------------------------------------

export const SNAPSHOT = {
  csv: 'data/parsed/decret-2021-689.csv',
  evenement: {
    slug: 'snapshot-decret-2021-689',
    type: 'snapshot_reference',
    description:
      'Décret n° 2021-689 fixant le ressort territorial et le chef-lieu des régions, départements et arrondissements',
    effective_date: '2021-05-28',
    signature_date: '2021-05-28',
    // JO n° 7429 du 11 juin 2021, support de publication du décret. Hors du tableau du
    // prompt d'amorçage, renseigné parce que le champ existe et que la date est établie.
    publication_date_jo: '2021-06-11',
    source_document: 8063,
    reason:
      "Amorçage du référentiel : le décret republie l'état complet du découpage. " +
      "Il n'agit sur aucune entité (aucun geo_event_entities), il l'atteste - d'où " +
      'valid_from_precision = borne_superieure sur toutes les versions produites.',
  },
}

// ---------------------------------------------------------------------------
// Paramètres de l'incrément 2021-855
// ---------------------------------------------------------------------------

export const INCREMENT = {
  decret: '2021-855',
  csv: 'data/parsed/decret-2021-855.csv',
  csvPrecedent: SNAPSHOT.csv,
  arbitrages: 'data/arbitrages-diff-2021-855.json',
  // Un `geo_events` par fait administratif atomique, pas un par décret : ces métadonnées
  // sont donc un gabarit, réutilisé par chacun des événements que le décret produit.
  document: 8362,
  effective_date: '2021-06-29',
  signature_date: '2021-06-29',
  publication_date_jo: '2021-07-13', // JO n° 7439
}

export const ARBITRAGES = 'data/arbitrages-chefs-lieux.json'
export const GRAPHIES = 'data/graphies-retenues.json'

// Les données importées sont des faits publiés au Journal officiel : elles entrent
// directement en `published`, pas en `draft` (valeur par défaut du schéma).
const STATUT = 'published'

const PRECISION = 'borne_superieure'
// Une date écrite dans le décret est un fait, pas un constat : les versions créées par
// un incrément sont datées `exacte`, contrairement à celles de l'amorçage.
const PRECISION_EXACTE = 'exacte'
const SOURCE_NOM = 'jo'
export const PAYS = 'SN'

const LOT = 100 // taille des lots d'écriture

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------

/** Forme canonique de comparaison : sans accents, sans ponctuation liante. */
export function norm(s) {
  if (!s) return ''
  return s
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/['’-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Slug : forme normalisée, espaces et caractères parasites repliés en tirets. */
export function slugifier(...parties) {
  return parties
    .map((p) =>
      norm(p)
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, ''),
    )
    .filter(Boolean)
    .join('-')
}

const PREFIXE_VILLE = /^ville\s+de\s+/i
const estVille = (libelle) => PREFIXE_VILLE.test(libelle ?? '')
const sansPrefixeVille = (libelle) => libelle.replace(PREFIXE_VILLE, '').trim()

/** Lecteur CSV minimal (guillemets doubles gérés), première ligne = en-têtes. */
export function lireCsv(texte) {
  const lignes = []
  let champ = ''
  let ligne = []
  let dansGuillemets = false
  const contenu = texte.replace(/^﻿/, '').replace(/\r\n?/g, '\n')
  for (let i = 0; i < contenu.length; i++) {
    const c = contenu[i]
    if (dansGuillemets) {
      if (c === '"') {
        if (contenu[i + 1] === '"') {
          champ += '"'
          i++
        } else dansGuillemets = false
      } else champ += c
    } else if (c === '"') dansGuillemets = true
    else if (c === ',') {
      ligne.push(champ)
      champ = ''
    } else if (c === '\n') {
      ligne.push(champ)
      lignes.push(ligne)
      ligne = []
      champ = ''
    } else champ += c
  }
  if (champ || ligne.length) {
    ligne.push(champ)
    lignes.push(ligne)
  }
  const entetes = lignes.shift()
  return lignes
    .filter((l) => l.some((v) => v.trim() !== ''))
    .map((l) =>
      Object.fromEntries(
        entetes.map((h, i) => [h.trim(), (l[i] ?? '').trim()]),
      ),
    )
}

const pluriel = (n, singulier, plur = singulier + 's') =>
  `${n} ${n > 1 ? plur : singulier}`

/** Durée écoulée depuis `debut`, en secondes avec une décimale. */
const duree = (debut) => `${((Date.now() - debut) / 1000).toFixed(1)} s`

// ---------------------------------------------------------------------------
// Client Directus
// ---------------------------------------------------------------------------

export class Directus {
  constructor(url, token) {
    this.url = url.replace(/\/+$/, '')
    this.token = token
  }

  async requete(chemin, options = {}) {
    const r = await fetch(`${this.url}${chemin}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
        ...(options.headers ?? {}),
      },
    })
    if (!r.ok) {
      throw new Error(
        `${options.method ?? 'GET'} ${chemin} → ${r.status} ${(await r.text()).slice(0, 500)}`,
      )
    }
    if (r.status === 204) return null
    return (await r.json()).data
  }

  /** Lit une collection entière, page par page. */
  async lireTout(collection, champs) {
    const items = []
    for (let page = 1; ; page++) {
      const lot = await this.requete(
        `/items/${collection}?limit=500&page=${page}&fields=${champs.join(',')}&sort=id`,
      )
      items.push(...lot)
      if (lot.length < 500) return items
    }
  }

  async creer(collection, lignes) {
    for (let i = 0; i < lignes.length; i += LOT) {
      await this.requete(`/items/${collection}`, {
        method: 'POST',
        body: JSON.stringify(lignes.slice(i, i + LOT)),
      })
    }
  }

  async modifier(collection, id, donnees) {
    await this.requete(`/items/${collection}/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(donnees),
    })
  }
}

// ---------------------------------------------------------------------------
// Construction du modèle depuis le CSV
// ---------------------------------------------------------------------------

/**
 * Transforme les lignes du CSV en entités et en états, sans toucher à Directus.
 * Retourne { entites, chefsLieux, stats, vigilance } ou lève sur incohérence bloquante.
 */
export function construireModele(lignes, arbitrages, graphies = new Map()) {
  const entites = new Map() // slug -> entité
  const vigilance = []
  const erreurs = []
  const corrections = [] // graphies retenues effectivement appliquées à ce décret

  /**
   * Applique la graphie retenue quand le décret porte une coquille arbitrée.
   * Le nom retenu commande `name_current`, le slug et le nom de version ; la graphie
   * du décret est conservée à part, pour alimenter `geo_entity_names`.
   */
  const corriger = (level, perimetre, libelle) => {
    const cle = `${level}|${norm(perimetre)}|${norm(libelle)}`
    const g = graphies.get(cle)
    if (!g) return { nom: libelle, graphieDecret: null }
    corrections.push({
      cle,
      decret: libelle,
      retenue: g.retenue,
      motif: g.motif,
    })
    return { nom: g.retenue, graphieDecret: libelle }
  }

  // Index de résolution : périmètre normalisé -> nom normalisé -> slug
  const index = {
    communeParRegion: new Map(),
    communeParDept: new Map(),
    villeParRegion: new Map(),
    villeParDept: new Map(),
  }
  const pousser = (carte, portee, cle, slug) => {
    if (!carte.has(portee)) carte.set(portee, new Map())
    carte.get(portee).set(cle, slug)
  }

  const ajouter = (entite) => {
    const existante = entites.get(entite.slug)
    if (!existante) {
      entites.set(entite.slug, entite)
      return entite
    }
    // Même slug : les attributs doivent concorder, sinon deux entités distinctes
    // se retrouveraient confondues.
    for (const champ of ['level', 'name', 'parentSlug']) {
      if (existante[champ] !== entite[champ]) {
        erreurs.push(
          `Slug « ${entite.slug} » porté par deux définitions différentes ` +
            `(${champ} : « ${existante[champ]} » puis « ${entite[champ]} »).`,
        )
      }
    }
    return existante
  }

  // --- Passe 1 : régions, départements, arrondissements, communes et villes ---
  const libelleRegion = new Map() // région normalisée -> libellé casé
  // Slugs calculés ligne à ligne : la passe 2 doit retrouver exactement les entités
  // créées par la passe 1, graphies retenues comprises.
  const slugsParLigne = new Map()

  for (const r of lignes) {
    // Le tableau du JO imprime les régions en capitales, ce qui perd les accents
    // (THIES, KEDOUGOU). Le libellé casé est repris de `chef_lieu_region`, qui désigne
    // le même nom sur la même ligne ; toute divergence est bloquante.
    const nRegion = norm(r.region)
    if (!libelleRegion.has(nRegion)) {
      if (norm(r.chef_lieu_region) !== nRegion) {
        erreurs.push(
          `Région « ${r.region} » : chef-lieu « ${r.chef_lieu_region} » ne porte pas le ` +
            `même nom, impossible d'en déduire la graphie accentuée de la région.`,
        )
        libelleRegion.set(nRegion, r.region)
      } else {
        libelleRegion.set(nRegion, r.chef_lieu_region)
      }
    }
  }

  for (const r of lignes) {
    const nRegion = norm(r.region)
    const nDept = norm(r.departement)

    // Les graphies retenues s'appliquent de haut en bas : le périmètre qui sert de clé
    // est lui-même corrigé, pour que la clé ne dépende pas du décret lu.
    const gRegion = corriger('region', '', libelleRegion.get(nRegion))
    const region = ajouter({
      slug: slugifier('region', gRegion.nom),
      level: 'region',
      name: gRegion.nom,
      graphieDecret: gRegion.graphieDecret,
      parentSlug: null,
    })

    const gDept = corriger('departement', gRegion.nom, r.departement)
    const dept = ajouter({
      slug: slugifier('departement', gDept.nom),
      level: 'departement',
      name: gDept.nom,
      graphieDecret: gDept.graphieDecret,
      parentSlug: region.slug,
    })

    let arrondissement = null
    if (r.arrondissement) {
      const g = corriger('arrondissement', gDept.nom, r.arrondissement)
      arrondissement = ajouter({
        slug: slugifier('arrondissement', g.nom, gDept.nom),
        level: 'arrondissement',
        name: g.nom,
        graphieDecret: g.graphieDecret,
        parentSlug: dept.slug,
      })
    }

    slugsParLigne.set(r, {
      region: region.slug,
      departement: dept.slug,
      arrondissement: arrondissement?.slug ?? null,
    })

    if (!r.commune) continue

    // Rattachement de la commune : son arrondissement, ou directement le département
    // quand le CSV indique un rattachement au préfet (colonne `rattachement`).
    const auPrefet = r.rattachement === 'prefet'
    if (auPrefet !== !r.arrondissement) {
      erreurs.push(
        `Commune « ${r.commune} » (dépt ${r.departement}) : rattachement ` +
          `« ${r.rattachement} » incohérent avec la colonne arrondissement ` +
          `(« ${r.arrondissement} »).`,
      )
    }

    if (estVille(r.commune)) {
      // Les 5 lignes « Ville de X » ne sont pas des communes : ce sont des entités
      // `level: ville`, dont le nom est débarrassé du préfixe.
      const g = corriger('ville', gDept.nom, sansPrefixeVille(r.commune))
      const ville = ajouter({
        slug: slugifier('ville', g.nom),
        level: 'ville',
        name: g.nom,
        graphieDecret: g.graphieDecret,
        parentSlug: dept.slug,
      })
      pousser(index.villeParRegion, nRegion, norm(g.nom), ville.slug)
      pousser(index.villeParDept, nDept, norm(g.nom), ville.slug)
    } else {
      const g = corriger('commune', gDept.nom, r.commune)
      const commune = ajouter({
        slug: slugifier('commune', g.nom, gDept.nom),
        level: 'commune',
        name: g.nom,
        graphieDecret: g.graphieDecret,
        parentSlug: auPrefet ? dept.slug : arrondissement.slug,
      })
      pousser(index.communeParRegion, nRegion, norm(g.nom), commune.slug)
      pousser(index.communeParDept, nDept, norm(g.nom), commune.slug)
    }
  }

  // --- Passe 2 : chefs-lieux ---
  const chefsLieux = { auto: 0, arbitreEntite: 0, arbitreLibelle: 0 }
  const vus = new Set()

  const resoudre = (niveau, portee, chefLieu, communes, villes) => {
    if (!chefLieu) {
      erreurs.push(`Chef-lieu vide pour ${niveau} « ${portee} ».`)
      return { chefLieuSlug: null, chefLieuName: null }
    }
    // Résolution nominale : correspondance exacte sur nom normalisé dans le périmètre.
    // Les villes en sont volontairement exclues - un chef-lieu qui vise une ville doit
    // passer par un arbitrage explicite, pas se résoudre en silence.
    const cible = communes?.get(norm(chefLieu))
    if (cible) {
      chefsLieux.auto++
      return { chefLieuSlug: cible, chefLieuName: null }
    }

    const cle = `${niveau}|${norm(portee)}|${norm(chefLieu)}`
    const arbitrage = arbitrages.get(cle)
    if (!arbitrage) {
      // Jamais de repli silencieux sur chef_lieu_name : c'est précisément le silence
      // que le fichier d'arbitrages existe pour supprimer.
      erreurs.push(
        `Chef-lieu non résolu et absent des arbitrages : ${niveau} « ${portee} », ` +
          `chef-lieu « ${chefLieu} » (clé attendue : « ${cle} »).`,
      )
      return null
    }

    if (arbitrage.decision === 'libelle') {
      chefsLieux.arbitreLibelle++
      return { chefLieuSlug: null, chefLieuName: chefLieu }
    }

    if (arbitrage.decision === 'entite') {
      const nomCible =
        arbitrage.cible_level === 'ville'
          ? sansPrefixeVille(arbitrage.cible)
          : arbitrage.cible
      const source = arbitrage.cible_level === 'ville' ? villes : communes
      // `cible` porte la graphie retenue par l'arbitrage, qui n'est pas toujours celle
      // du CSV en cours : quand l'arbitrage note une `graphie_ecartee`, c'est elle qui
      // figure dans ce décret-ci (Wakhinane Nimzath au 2021-689).
      const parGraphieRetenue = source?.get(norm(nomCible))
      const slug =
        parGraphieRetenue ?? source?.get(norm(arbitrage.graphie_ecartee))
      if (slug && !parGraphieRetenue) {
        vigilance.push(
          `Coquille : ce décret écrit « ${arbitrage.graphie_ecartee} », l'arbitrage retient ` +
            `« ${arbitrage.cible} ». La graphie du décret est importée telle quelle.`,
        )
      }
      if (!slug) {
        erreurs.push(
          `Arbitrage « ${cle} » : cible « ${arbitrage.cible} » ` +
            `(${arbitrage.cible_level}) introuvable dans le périmètre « ${portee} ».`,
        )
        return null
      }
      chefsLieux.arbitreEntite++
      return { chefLieuSlug: slug, chefLieuName: null }
    }

    erreurs.push(
      `Arbitrage « ${cle} » : décision inconnue « ${arbitrage.decision} ».`,
    )
    return null
  }

  for (const r of lignes) {
    const nRegion = norm(r.region)
    const nDept = norm(r.departement)
    const communesRegion = index.communeParRegion.get(nRegion)
    const villesRegion = index.villeParRegion.get(nRegion)
    const communesDept = index.communeParDept.get(nDept)
    const villesDept = index.villeParDept.get(nDept)

    // Le périmètre des clés d'arbitrage reste la graphie brute du CSV : c'est celle
    // avec laquelle `data/arbitrages-chefs-lieux.json` a été produit et arbitré.
    const slugs = slugsParLigne.get(r)
    const cas = [
      [
        'region',
        r.region,
        r.chef_lieu_region,
        slugs.region,
        communesRegion,
        villesRegion,
      ],
      [
        'departement',
        r.departement,
        r.chef_lieu_departement,
        slugs.departement,
        communesDept,
        villesDept,
      ],
    ]
    if (r.arrondissement) {
      cas.push([
        'arrondissement',
        r.departement,
        r.chef_lieu_arrondissement,
        slugs.arrondissement,
        communesDept,
        villesDept,
      ])
    }

    for (const [niveau, portee, chefLieu, slug, communes, villes] of cas) {
      if (vus.has(slug)) continue
      vus.add(slug)
      const resultat = resoudre(niveau, portee, chefLieu, communes, villes)
      if (!resultat) continue
      Object.assign(entites.get(slug), resultat)
    }
  }

  // --- Points de vigilance (non bloquants) ---
  for (const e of entites.values()) {
    if (
      e.name !== e.name.replace(/\s+/g, ' ').trim() ||
      /\s-|-\s/.test(e.name)
    ) {
      vigilance.push(
        `Graphie à espacement irrégulier reprise telle quelle du CSV : « ${e.name} » (${e.level}).`,
      )
    }
  }
  const parNomEtNiveau = new Map()
  for (const e of entites.values()) {
    const k = `${e.level}|${norm(e.name)}`
    parNomEtNiveau.set(k, (parNomEtNiveau.get(k) ?? 0) + 1)
  }
  for (const [k, n] of parNomEtNiveau) {
    if (n > 1) {
      const [level, nom] = k.split('|')
      vigilance.push(
        `Homonymie inter-départements levée par le suffixe départemental du slug : ` +
          `${n} ${level}s « ${nom} ».`,
      )
    }
  }

  if (erreurs.length) {
    const e = new Error(
      `Modèle non constructible - ${pluriel(erreurs.length, 'anomalie bloquante', 'anomalies bloquantes')} :\n` +
        erreurs.map((m) => `  - ${m}`).join('\n'),
    )
    e.bloquant = true
    throw e
  }

  const stats = {
    region: 0,
    departement: 0,
    arrondissement: 0,
    commune: 0,
    ville: 0,
  }
  for (const e of entites.values()) stats[e.level]++

  // Une même entité est rencontrée sur plusieurs lignes du CSV : une correction par clé.
  const appliquees = new Map(corrections.map((c) => [c.cle, c]))
  for (const [cle, g] of graphies) {
    if (!appliquees.has(cle)) {
      vigilance.push(
        `Graphie retenue non utilisée par ce décret : « ${cle} » → « ${g.retenue} » ` +
          `(décidée pour le décret ${g.decret ?? '?'}).`,
      )
    }
  }

  return {
    entites,
    chefsLieux,
    stats,
    vigilance,
    corrections: [...appliquees.values()],
  }
}

// ---------------------------------------------------------------------------
// Plan d'écriture
// ---------------------------------------------------------------------------

const COMPTEUR = () => ({ creations: 0, majs: 0, inchanges: 0 })

/** Vrai si `souhaite` diffère de l'existant sur au moins un champ. */
function difference(existant, souhaite) {
  return Object.keys(souhaite).some((c) => {
    const a = existant[c] ?? null
    const b = souhaite[c] ?? null
    // Directus renvoie les m2o soit en id, soit en objet selon les champs demandés.
    const aa = typeof a === 'object' && a !== null ? a.id : a
    return String(aa) !== String(b)
  })
}

async function planifier(client, modele, evenement) {
  const plan = {
    geo_events: { ...COMPTEUR(), creer: [], modifier: [] },
    geo_entities: { ...COMPTEUR(), creer: [], modifier: [] },
    geo_entity_names: { ...COMPTEUR(), creer: [], modifier: [] },
    geo_entity_versions: { ...COMPTEUR(), creer: [], modifier: [] },
    geo_event_entities: { ...COMPTEUR(), creer: [], modifier: [] },
  }

  // --- geo_events (upsert sur slug) ---
  const evenementsExistants = await client.lireTout('geo_events', [
    'id',
    'slug',
    'type',
    'description',
    'effective_date',
    'signature_date',
    'publication_date_jo',
    'source_document',
    'reason',
    'status',
  ])
  const evExistant = evenementsExistants.find((e) => e.slug === evenement.slug)
  const evSouhaite = { ...evenement, status: STATUT }
  if (!evExistant) {
    plan.geo_events.creer.push(evSouhaite)
    plan.geo_events.creations++
  } else if (difference(evExistant, evSouhaite)) {
    plan.geo_events.modifier.push({ id: evExistant.id, donnees: evSouhaite })
    plan.geo_events.majs++
  } else {
    plan.geo_events.inchanges++
  }

  // --- geo_entities (upsert sur slug) ---
  const entitesExistantes = await client.lireTout('geo_entities', [
    'id',
    'slug',
    'level',
    'country',
    'name_current',
    'status',
  ])
  const idParSlug = new Map(entitesExistantes.map((e) => [e.slug, e.id]))
  const parSlug = new Map(entitesExistantes.map((e) => [e.slug, e]))

  for (const e of modele.entites.values()) {
    const souhaite = {
      slug: e.slug,
      level: e.level,
      country: PAYS,
      name_current: e.name,
      status: STATUT,
    }
    const existante = parSlug.get(e.slug)
    if (!existante) {
      plan.geo_entities.creer.push(souhaite)
      plan.geo_entities.creations++
    } else if (difference(existante, souhaite)) {
      plan.geo_entities.modifier.push({ id: existante.id, donnees: souhaite })
      plan.geo_entities.majs++
    } else {
      plan.geo_entities.inchanges++
    }
  }

  // --- geo_entity_names (upsert sur uk = entity|name_normalized|source) ---
  const nomsExistants = await client.lireTout('geo_entity_names', [
    'id',
    'uk',
    'entity',
    'name',
    'name_normalized',
    'source',
  ])
  const nomParUk = new Map(nomsExistants.map((n) => [n.uk, n]))

  for (const e of modele.entites.values()) {
    const entityId = idParSlug.get(e.slug)
    // La graphie retenue et, le cas échéant, celle que le décret a réellement imprimée :
    // une coquille ne se perd pas, elle devient une graphie connue de l'entité. Deux
    // graphies de même forme normalisée (« Dakar- Plateau » / « Dakar-Plateau ») sont
    // une seule et même entrée - c'est la clé d'unicité uk qui le dit.
    const graphies = [e.name]
    if (e.graphieDecret && norm(e.graphieDecret) !== norm(e.name)) {
      graphies.push(e.graphieDecret)
    }

    for (const nom of graphies) {
      const souhaite = {
        name: nom,
        name_normalized: norm(nom),
        source: SOURCE_NOM,
        _slug: e.slug, // résolu en `entity` au moment de l'écriture
      }
      if (entityId === undefined) {
        // L'entité n'existe pas encore : la ligne de nom est forcément à créer.
        plan.geo_entity_names.creer.push(souhaite)
        plan.geo_entity_names.creations++
        continue
      }
      const uk = `${entityId}|${souhaite.name_normalized}|${SOURCE_NOM}`
      const existant = nomParUk.get(uk)
      if (!existant) {
        plan.geo_entity_names.creer.push(souhaite)
        plan.geo_entity_names.creations++
      } else if (difference(existant, { name: souhaite.name })) {
        plan.geo_entity_names.modifier.push({
          id: existant.id,
          donnees: { name: souhaite.name },
        })
        plan.geo_entity_names.majs++
      } else {
        plan.geo_entity_names.inchanges++
      }
    }
  }

  // --- geo_entity_versions (upsert sur uk = entity|valid_from) ---
  const versionsExistantes = await client.lireTout('geo_entity_versions', [
    'id',
    'uk',
    'open_key',
    'entity',
    'name',
    'parent',
    'chef_lieu',
    'chef_lieu_name',
    'ville',
    'valid_from',
    'valid_to',
    'valid_from_precision',
    'source_event',
    'status',
  ])
  const versionParUk = new Map(versionsExistantes.map((v) => [v.uk, v]))

  for (const e of modele.entites.values()) {
    const entityId = idParSlug.get(e.slug)
    const souhaite = {
      name: e.name,
      chef_lieu_name: e.chefLieuName ?? null,
      ville: null, // la composition des villes vient du décret 2014-830, hors périmètre
      valid_from: evenement.effective_date,
      valid_to: null,
      valid_from_precision: PRECISION,
      status: STATUT,
      _slug: e.slug,
      _parentSlug: e.parentSlug ?? null,
      _chefLieuSlug: e.chefLieuSlug ?? null,
    }
    if (entityId === undefined) {
      plan.geo_entity_versions.creer.push(souhaite)
      plan.geo_entity_versions.creations++
      continue
    }
    const uk = `${entityId}|${evenement.effective_date}`
    const existante = versionParUk.get(uk)
    if (!existante) {
      plan.geo_entity_versions.creer.push(souhaite)
      plan.geo_entity_versions.creations++
      continue
    }
    const comparable = {
      name: souhaite.name,
      parent: e.parentSlug ? (idParSlug.get(e.parentSlug) ?? null) : null,
      chef_lieu: e.chefLieuSlug
        ? (idParSlug.get(e.chefLieuSlug) ?? null)
        : null,
      chef_lieu_name: souhaite.chef_lieu_name,
      ville: null,
      valid_to: null,
      valid_from_precision: PRECISION,
      status: STATUT,
    }
    if (difference(existante, comparable)) {
      plan.geo_entity_versions.modifier.push({
        id: existante.id,
        donnees: comparable,
      })
      plan.geo_entity_versions.majs++
    } else {
      plan.geo_entity_versions.inchanges++
    }
  }

  // --- geo_event_entities : aucune ligne pour un snapshot_reference ---
  // Le lien est porté par geo_entity_versions.source_event ; marquer 745 entités en
  // `resultante` affirmerait à tort que ce décret les a produites.

  return plan
}

// ---------------------------------------------------------------------------
// Écriture
// ---------------------------------------------------------------------------

async function appliquer(client, plan, evenement) {
  // Ordre imposé par les clés étrangères :
  // geo_events -> geo_entities -> geo_entity_names -> geo_entity_versions.
  for (const { id, donnees } of plan.geo_events.modifier) {
    await client.modifier('geo_events', id, donnees)
  }
  await client.creer('geo_events', plan.geo_events.creer)

  for (const { id, donnees } of plan.geo_entities.modifier) {
    await client.modifier('geo_entities', id, donnees)
  }
  await client.creer('geo_entities', plan.geo_entities.creer)

  // Relecture : les identifiants attribués par Directus sont nécessaires pour les
  // clés `uk`, `open_key` et les relations parent / chef_lieu.
  const evenements = await client.lireTout('geo_events', ['id', 'slug'])
  const eventId = evenements.find((e) => e.slug === evenement.slug)?.id
  if (!eventId)
    throw new Error(
      `Événement « ${evenement.slug} » introuvable après écriture.`,
    )

  const entites = await client.lireTout('geo_entities', ['id', 'slug'])
  const idParSlug = new Map(entites.map((e) => [e.slug, e.id]))

  for (const { id, donnees } of plan.geo_entity_names.modifier) {
    await client.modifier('geo_entity_names', id, donnees)
  }
  await client.creer(
    'geo_entity_names',
    plan.geo_entity_names.creer.map(({ _slug, ...n }) => {
      const entity = idParSlug.get(_slug)
      return { ...n, entity, uk: `${entity}|${n.name_normalized}|${n.source}` }
    }),
  )

  for (const { id, donnees } of plan.geo_entity_versions.modifier) {
    await client.modifier('geo_entity_versions', id, donnees)
  }
  await client.creer(
    'geo_entity_versions',
    plan.geo_entity_versions.creer.map(
      ({ _slug, _parentSlug, _chefLieuSlug, ...v }) => {
        const entity = idParSlug.get(_slug)
        return {
          ...v,
          entity,
          parent: _parentSlug ? idParSlug.get(_parentSlug) : null,
          chef_lieu: _chefLieuSlug ? idParSlug.get(_chefLieuSlug) : null,
          source_event: eventId,
          uk: `${entity}|${v.valid_from}`,
          // Version ouverte (valid_to null) : open_key porte l'id de l'entité et
          // interdit qu'une seconde version ouverte coexiste.
          open_key: entity,
        }
      },
    ),
  )
}

// ---------------------------------------------------------------------------
// Mode incrémental : le diff arbitré pilote, le CSV garde-fou
// ---------------------------------------------------------------------------

/** Toutes les valeurs de cellules d'un CSV, telles qu'imprimées. */
export function cellules(lignes) {
  const s = new Set()
  for (const l of lignes) for (const v of Object.values(l)) if (v) s.add(v)
  return s
}

/** Métadonnées du `geo_events` produit par une ligne de diff « rattachement ». */
function evenementRattachement(cfg, a) {
  return {
    slug: slugifier(
      'rattachement',
      a.entite.nom,
      a.parent_apres.nom,
      cfg.decret,
    ),
    type: 'rattachement',
    description:
      `Décret n° ${cfg.decret} : rattachement de ${a.entite.nom} - ` +
      `arrondissement « ${a.parent_avant.nom} » → « ${a.parent_apres.nom} »`,
    effective_date: cfg.effective_date,
    signature_date: cfg.signature_date,
    publication_date_jo: cfg.publication_date_jo,
    source_document: cfg.document,
    reason:
      `Ligne du diff ${cfg.csvPrecedent} → ${cfg.csv} : « ${a.ligne_diff} ». ` +
      `Arbitrage ${a.id} : ${a.motif}`,
  }
}

/**
 * Plan d'écriture d'un incrément. Parcourt le fichier d'arbitrages ligne à ligne - c'est
 * lui le pilote - et n'écrit que ce que chaque décision commande. Toute incohérence entre
 * une décision et les sources (Directus pour l'état d'avant, CSV du décret pour l'état
 * d'après) est bloquante : mieux vaut refuser d'écrire que d'écrire à côté.
 */
async function planifierIncremental(
  client,
  cfg,
  fichier,
  modele,
  cellulesAvant,
  cellulesApres,
) {
  const plan = {
    geo_events: { ...COMPTEUR(), creer: [], modifier: [] },
    geo_entities: { ...COMPTEUR(), creer: [], modifier: [] },
    geo_entity_names: { ...COMPTEUR(), creer: [], modifier: [] },
    geo_entity_versions: { ...COMPTEUR(), creer: [], modifier: [], clore: [] },
    geo_event_entities: { ...COMPTEUR(), creer: [], modifier: [] },
  }
  const erreurs = []
  const journal = [] // une entrée par ligne du diff, pour le rapport

  const D = cfg.effective_date

  const entites = await client.lireTout('geo_entities', [
    'id',
    'slug',
    'level',
    'name_current',
  ])
  const idParSlug = new Map(entites.map((e) => [e.slug, e.id]))
  const evenements = await client.lireTout('geo_events', [
    'id',
    'slug',
    'type',
    'description',
    'effective_date',
    'signature_date',
    'publication_date_jo',
    'source_document',
    'reason',
    'status',
  ])
  const evParSlug = new Map(evenements.map((e) => [e.slug, e]))
  const versions = await client.lireTout('geo_entity_versions', [
    'id',
    'uk',
    'open_key',
    'entity',
    'name',
    'parent',
    'chef_lieu',
    'chef_lieu_name',
    'ville',
    'valid_from',
    'valid_to',
    'valid_from_precision',
    'source_event',
    'status',
  ])
  const versionsParEntite = new Map()
  for (const v of versions) {
    if (!versionsParEntite.has(v.entity)) versionsParEntite.set(v.entity, [])
    versionsParEntite.get(v.entity).push(v)
  }
  const noms = await client.lireTout('geo_entity_names', [
    'id',
    'uk',
    'entity',
    'name',
  ])
  const nomParUk = new Map(noms.map((n) => [n.uk, n]))
  const liens = await client.lireTout('geo_event_entities', [
    'id',
    'uk',
    'event',
    'entity',
    'role',
  ])
  const lienParUk = new Map(liens.map((l) => [l.uk, l]))

  // Directus renvoie un m2o tantôt en id, tantôt en objet : une seule lecture pour tous.
  const ref = (v) => (v && typeof v === 'object' ? v.id : (v ?? null))

  for (const a of fichier.arbitrages) {
    const entityId = idParSlug.get(a.entite.slug)
    if (entityId === undefined) {
      erreurs.push(
        `${a.id} : entité « ${a.entite.slug} » absente du référentiel.`,
      )
      continue
    }
    const mesVersions = versionsParEntite.get(entityId) ?? []
    const ouvertes = mesVersions.filter((v) => v.valid_to === null)

    // --- Décision « omission » : rien à écrire, mais tout à vérifier ---------
    if (a.decision === 'omission') {
      if (modele.entites.has(a.entite.slug)) {
        erreurs.push(
          `${a.id} : « ${a.entite.slug} » est arbitrée en omission, or le CSV du décret ` +
            `${cfg.decret} la contient. L'arbitrage et la source divergent.`,
        )
      }
      if (ouvertes.length !== 1) {
        erreurs.push(
          `${a.id} : « ${a.entite.slug} » devrait avoir exactement une version ouverte, ` +
            `elle en a ${ouvertes.length}.`,
        )
      }
      journal.push({
        id: a.id,
        decision: a.decision,
        entite: a.entite.slug,
        texte: `aucune écriture - reste en vigueur depuis le ${ouvertes[0]?.valid_from ?? '?'}`,
      })
      continue
    }

    // --- Décision « coquille » : une graphie, ni événement ni version --------
    if (a.decision === 'coquille') {
      const source = a.porte_par === cfg.decret ? cellulesApres : cellulesAvant
      if (!source.has(a.graphie_fautive)) {
        erreurs.push(
          `${a.id} : la graphie « ${a.graphie_fautive} » est attribuée au décret ` +
            `${a.porte_par}, mais elle ne figure dans aucune cellule de son CSV.`,
        )
      }
      const normalisee = norm(a.graphie_fautive)
      const uk = `${entityId}|${normalisee}|${SOURCE_NOM}`
      if (nomParUk.has(uk)) {
        plan.geo_entity_names.inchanges++
        journal.push({
          id: a.id,
          decision: a.decision,
          entite: a.entite.slug,
          texte:
            `aucune écriture - graphie « ${a.graphie_fautive} » déjà enregistrée ` +
            `(décret ${a.porte_par})`,
        })
        continue
      }
      // Deux lignes du diff peuvent porter la même graphie sur la même entité
      // (« lda Mouride » en colonne commune et en colonne chef-lieu) : une seule ligne.
      const deja = plan.geo_entity_names.creer.find((n) => n._uk === uk)
      if (deja) {
        journal.push({
          id: a.id,
          decision: a.decision,
          entite: a.entite.slug,
          texte: `aucune écriture en propre - même graphie que ${a.meme_graphie_que ?? 'une ligne précédente'}`,
        })
        continue
      }
      plan.geo_entity_names.creer.push({
        entity: entityId,
        name: a.graphie_fautive,
        name_normalized: normalisee,
        source: SOURCE_NOM,
        uk,
        _uk: uk,
      })
      plan.geo_entity_names.creations++
      journal.push({
        id: a.id,
        decision: a.decision,
        entite: a.entite.slug,
        texte: `1 geo_entity_names « ${a.graphie_fautive} » (source ${SOURCE_NOM})`,
      })
      continue
    }

    // --- Décision « rattachement » : événement + lien + clôture + version ----
    if (a.decision !== 'rattachement') {
      erreurs.push(`${a.id} : décision inconnue « ${a.decision} ».`)
      continue
    }

    const avantControles = erreurs.length
    const idAvant = idParSlug.get(a.parent_avant.slug)
    const idApres = idParSlug.get(a.parent_apres.slug)
    for (const [role, slug, id] of [
      ['parent_avant', a.parent_avant.slug, idAvant],
      ['parent_apres', a.parent_apres.slug, idApres],
    ]) {
      if (id === undefined)
        erreurs.push(`${a.id} : ${role} « ${slug} » absent du référentiel.`)
    }
    // Garde-fou côté source : le CSV du décret doit bien porter le nouveau rattachement.
    const cible = modele.entites.get(a.entite.slug)
    if (!cible) {
      erreurs.push(
        `${a.id} : « ${a.entite.slug} » absente du CSV du décret ${cfg.decret}.`,
      )
    } else if (cible.parentSlug !== a.parent_apres.slug) {
      erreurs.push(
        `${a.id} : le CSV du décret ${cfg.decret} rattache « ${a.entite.slug} » à ` +
          `« ${cible.parentSlug} », l'arbitrage annonce « ${a.parent_apres.slug} ».`,
      )
    }
    if (erreurs.length > avantControles) continue

    const evenement = evenementRattachement(cfg, a)
    const evExistant = evParSlug.get(evenement.slug)
    const evSouhaite = { ...evenement, status: STATUT }
    if (!evExistant) {
      plan.geo_events.creer.push(evSouhaite)
      plan.geo_events.creations++
    } else if (difference(evExistant, evSouhaite)) {
      plan.geo_events.modifier.push({ id: evExistant.id, donnees: evSouhaite })
      plan.geo_events.majs++
    } else {
      plan.geo_events.inchanges++
    }

    // Lien geo_event_entities, rôle `modifiee` : l'entité traverse l'événement en
    // conservant son identité, seul son parent change.
    if (evExistant && lienParUk.has(`${evExistant.id}|${entityId}|modifiee`)) {
      plan.geo_event_entities.inchanges++
    } else {
      plan.geo_event_entities.creer.push({
        entity: entityId,
        role: 'modifiee',
        _slugEvenement: evenement.slug,
      })
      plan.geo_event_entities.creations++
    }

    // Versions. Deux états possibles et deux seulement : l'incrément n'a pas encore été
    // appliqué, ou il l'a été à l'identique. Tout le reste est un état inattendu qu'un
    // humain doit regarder - on ne « répare » pas en silence.
    const versionCible = mesVersions.find((v) => v.valid_from === D)
    if (versionCible) {
      if (ref(versionCible.parent) !== idApres) {
        erreurs.push(
          `${a.id} : une version au ${D} existe déjà pour « ${a.entite.slug} » mais son ` +
            `parent est ${ref(versionCible.parent)}, attendu ${idApres}.`,
        )
      }
      if (versionCible.valid_to !== null) {
        erreurs.push(
          `${a.id} : la version au ${D} de « ${a.entite.slug} » est close.`,
        )
      }
      const precedente = mesVersions.find(
        (v) => v.valid_from < D && ref(v.parent) === idAvant,
      )
      if (precedente && precedente.valid_to !== D) {
        erreurs.push(
          `${a.id} : la version précédente de « ${a.entite.slug} » devrait être close au ` +
            `${D}, elle l'est au ${precedente.valid_to ?? '∞'}.`,
        )
      }
      plan.geo_entity_versions.inchanges++
      journal.push({
        id: a.id,
        decision: a.decision,
        entite: a.entite.slug,
        texte: `déjà appliqué - version au ${D} en place, aucune écriture de version`,
      })
      continue
    }

    if (ouvertes.length !== 1) {
      erreurs.push(
        `${a.id} : « ${a.entite.slug} » a ${ouvertes.length} versions ouvertes, ` +
          `impossible de savoir laquelle clore.`,
      )
      continue
    }
    const courante = ouvertes[0]
    if (courante.valid_from >= D) {
      erreurs.push(
        `${a.id} : la version courante de « ${a.entite.slug} » démarre au ` +
          `${courante.valid_from}, postérieur ou égal à la date d'effet ${D}.`,
      )
      continue
    }
    if (ref(courante.parent) !== idAvant) {
      erreurs.push(
        `${a.id} : la version courante de « ${a.entite.slug} » a pour parent ` +
          `${ref(courante.parent)}, l'arbitrage annonce « ${a.parent_avant.slug} » (${idAvant}).`,
      )
      continue
    }

    // La contrainte open_key (unique, nullable) impose de clore avant de créer :
    // deux versions ouvertes de la même entité ne peuvent pas coexister, même un instant.
    plan.geo_entity_versions.clore.push({
      id: courante.id,
      donnees: { valid_to: D, open_key: null },
      _libelle: `${a.entite.slug} - version #${courante.id} close au ${D}`,
    })
    plan.geo_entity_versions.majs++

    plan.geo_entity_versions.creer.push({
      entity: entityId,
      // Tout ce que l'événement ne change pas est repris tel quel de la version close :
      // un rattachement ne touche que le parent.
      name: courante.name,
      parent: idApres,
      chef_lieu: ref(courante.chef_lieu),
      chef_lieu_name: courante.chef_lieu_name ?? null,
      ville: ref(courante.ville),
      valid_from: D,
      valid_to: null,
      valid_from_precision: PRECISION_EXACTE,
      status: STATUT,
      uk: `${entityId}|${D}`,
      open_key: entityId,
      _slugEvenement: evenement.slug,
      _libelle: `${a.entite.slug} - nouvelle version au ${D}, parent « ${a.parent_apres.slug} »`,
    })
    plan.geo_entity_versions.creations++

    journal.push({
      id: a.id,
      decision: a.decision,
      entite: a.entite.slug,
      texte:
        `1 geo_events « ${evenement.slug} » + 1 geo_event_entities modifiee + ` +
        `clôture de la version #${courante.id} au ${D} + 1 nouvelle version`,
    })
  }

  if (erreurs.length) {
    const e = new Error(
      `Incrément non applicable - ${pluriel(erreurs.length, 'anomalie bloquante', 'anomalies bloquantes')} :\n` +
        erreurs.map((m) => `  - ${m}`).join('\n'),
    )
    e.bloquant = true
    throw e
  }

  return { plan, journal }
}

async function appliquerIncremental(client, plan) {
  // Ordre imposé par les clés étrangères et par open_key :
  // geo_events -> (relecture des id) -> geo_event_entities -> CLÔTURES -> nouvelles versions
  // -> geo_entity_names.
  for (const { id, donnees } of plan.geo_events.modifier) {
    await client.modifier('geo_events', id, donnees)
  }
  await client.creer('geo_events', plan.geo_events.creer)

  const evenements = await client.lireTout('geo_events', ['id', 'slug'])
  const idEvenement = new Map(evenements.map((e) => [e.slug, e.id]))
  const resoudreEvenement = (slug) => {
    const id = idEvenement.get(slug)
    if (!id)
      throw new Error(`Événement « ${slug} » introuvable après écriture.`)
    return id
  }

  await client.creer(
    'geo_event_entities',
    plan.geo_event_entities.creer.map(({ _slugEvenement, ...l }) => {
      const event = resoudreEvenement(_slugEvenement)
      return { ...l, event, uk: `${event}|${l.entity}|${l.role}` }
    }),
  )

  // Clôtures d'abord : open_key est unique, la nouvelle version ne peut pas naître
  // tant que l'ancienne porte encore la clé.
  for (const { id, donnees } of plan.geo_entity_versions.clore) {
    await client.modifier('geo_entity_versions', id, donnees)
  }
  for (const { id, donnees } of plan.geo_entity_versions.modifier) {
    await client.modifier('geo_entity_versions', id, donnees)
  }
  await client.creer(
    'geo_entity_versions',
    plan.geo_entity_versions.creer.map(
      ({ _slugEvenement, _libelle, ...v }) => ({
        ...v,
        source_event: resoudreEvenement(_slugEvenement),
      }),
    ),
  )

  await client.creer(
    'geo_entity_names',
    plan.geo_entity_names.creer.map(({ _uk, ...n }) => n),
  )
}

// ---------------------------------------------------------------------------
// Rapport
// ---------------------------------------------------------------------------

function tableau(entetes, lignes) {
  const cols = entetes.map((h, i) =>
    Math.max(h.length, ...lignes.map((l) => String(l[i]).length)),
  )
  // Les nombres se lisent alignés à droite, les libellés à gauche.
  const ligne = (l) =>
    '  ' +
    l
      .map((v, i) =>
        typeof v === 'number'
          ? String(v).padStart(cols[i])
          : String(v).padEnd(cols[i]),
      )
      .join('  ')
      .trimEnd()
  return [
    ligne(entetes),
    '  ' + cols.map((c) => '-'.repeat(c)).join('  '),
    ...lignes.map(ligne),
  ].join('\n')
}

function rapport({ cible, ecriture, csv, nbLignes, modele, plan }) {
  const l = []
  l.push('')
  l.push('Import du découpage administratif - mode snapshot')
  l.push('='.repeat(64))
  l.push(`Source  : ${csv} (${pluriel(nbLignes, 'ligne')})`)
  l.push(`Cible   : ${cible}`)
  l.push(
    `Mode    : ${ecriture ? 'ÉCRITURE (--update)' : 'SIMULATION (--dry-run) - aucune écriture'}`,
  )
  l.push('')

  l.push('Modèle construit depuis le CSV')
  l.push(
    tableau(
      ['niveau', 'entités'],
      [
        ['régions', modele.stats.region],
        ['départements', modele.stats.departement],
        ['arrondissements', modele.stats.arrondissement],
        ['communes', modele.stats.commune],
        ['villes', modele.stats.ville],
        ['TOTAL', modele.entites.size],
      ],
    ),
  )
  l.push('')

  const cl = modele.chefsLieux
  const totalCl = cl.auto + cl.arbitreEntite + cl.arbitreLibelle
  l.push(`Chefs-lieux (${totalCl})`)
  l.push(
    tableau(
      ['résolution', 'cas'],
      [
        ['correspondance exacte dans le périmètre', cl.auto],
        ['arbitrage « entite » (chef_lieu → entité)', cl.arbitreEntite],
        ['arbitrage « libelle » (chef_lieu_name)', cl.arbitreLibelle],
        ['non résolus', 0],
      ],
    ),
  )
  l.push('')

  if (modele.corrections.length) {
    l.push(`Graphies retenues appliquées (${modele.corrections.length})`)
    l.push(
      tableau(
        ['clé', 'graphie du décret', 'graphie retenue'],
        modele.corrections.map((c) => [
          c.cle,
          `« ${c.decret} »`,
          `« ${c.retenue} »`,
        ]),
      ),
    )
    l.push(
      '  Le nom retenu commande name_current, le slug et le nom de version ; la graphie',
    )
    l.push(
      '  du décret est conservée en geo_entity_names (une ligne supplémentaire chacune).',
    )
    l.push('')
  }

  l.push("Plan d'écriture")
  l.push(
    tableau(
      ['collection', 'créations', 'mises à jour', 'inchangés'],
      Object.entries(plan).map(([nom, p]) => [
        nom,
        p.creations,
        p.majs,
        p.inchanges,
      ]),
    ),
  )
  l.push('')

  const total = Object.values(plan).reduce(
    (n, p) => n + p.creations + p.majs,
    0,
  )
  l.push(
    total === 0
      ? "Aucune écriture nécessaire : l'état de Directus correspond déjà au CSV."
      : `${pluriel(total, 'écriture')} à effectuer.`,
  )
  l.push('')

  if (modele.vigilance.length) {
    const uniques = [...new Set(modele.vigilance)]
    l.push(`Points de vigilance (${uniques.length}) - non bloquants`)
    for (const v of uniques) l.push(`  - ${v}`)
    l.push('')
  }
  return l.join('\n')
}

function rapportIncremental({
  cible,
  ecriture,
  cfg,
  fichier,
  nbLignes,
  modele,
  plan,
  journal,
}) {
  const l = []
  l.push('')
  l.push(
    `Import du découpage administratif - mode incrémental, décret ${cfg.decret}`,
  )
  l.push('='.repeat(72))
  l.push(
    `Pilote  : ${cfg.arbitrages} (${pluriel(fichier.arbitrages.length, 'ligne de diff', 'lignes de diff')})`,
  )
  l.push(
    `Source  : ${cfg.csv} (${pluriel(nbLignes, 'ligne')}, ${pluriel(modele.entites.size, 'entité')}) - valeurs cibles et garde-fou`,
  )
  l.push(
    `Document: ${cfg.document} - effet ${cfg.effective_date}, signature ${cfg.signature_date}, JO ${cfg.publication_date_jo}`,
  )
  l.push(`Cible   : ${cible}`)
  l.push(
    `Mode    : ${ecriture ? 'ÉCRITURE (--update)' : 'SIMULATION (--dry-run) - aucune écriture'}`,
  )
  l.push('')

  // Le journal est le cœur du rapport : chaque ligne du diff y figure, y compris celles
  // qui ne produisent rien. C'est la seule façon de vérifier qu'une décision « ne rien
  // écrire » a bien été prise, et non oubliée.
  l.push('Journal des décisions (une ligne de diff = une ligne)')
  l.push(
    tableau(
      ['id', 'décision', 'entité', 'écriture'],
      journal.map((j) => [j.id, j.decision, j.entite, j.texte]),
    ),
  )
  l.push('')

  l.push("Plan d'écriture")
  l.push(
    tableau(
      ['collection', 'créations', 'clôtures', 'mises à jour', 'inchangés'],
      Object.entries(plan).map(([nom, p]) => [
        nom,
        p.creations,
        (p.clore ?? []).length,
        p.majs - (p.clore ?? []).length,
        p.inchanges,
      ]),
    ),
  )
  l.push('')

  for (const c of plan.geo_events.creer)
    l.push(`  + geo_events  ${c.slug}  (${c.type})`)
  for (const c of plan.geo_entity_versions.clore)
    l.push(`  ~ clôture    ${c._libelle}`)
  for (const c of plan.geo_entity_versions.creer)
    l.push(`  + version    ${c._libelle}`)
  for (const c of plan.geo_entity_names.creer)
    l.push(`  + nom        « ${c.name} » sur l'entité ${c.entity}`)
  if (plan.geo_events.creer.length || plan.geo_entity_versions.creer.length)
    l.push('')

  const total = Object.values(plan).reduce(
    (n, p) => n + p.creations + p.majs,
    0,
  )
  l.push(
    total === 0
      ? "Aucune écriture nécessaire : l'incrément est déjà appliqué."
      : `${pluriel(total, 'écriture')} à effectuer.`,
  )
  l.push('')
  return l.join('\n')
}

// ---------------------------------------------------------------------------
// Programme principal
// ---------------------------------------------------------------------------

function options(argv) {
  const o = { mode: 'snapshot', update: false, dryRun: false }
  for (const a of argv) {
    if (a.startsWith('--mode=')) o.mode = a.slice(7)
    else if (a === '--update') o.update = true
    else if (a === '--dry-run') o.dryRun = true
    // `--env=` et `--yes-prod` sont lus par lib/env.mjs, qui inspecte process.argv
    // lui-même : ce parseur les laisse passer plutôt que de les rejeter. Sans ça, le
    // script ne peut tourner qu'avec un `.env` de module — donc sans cible explicite.
    else if (a.startsWith('--env=') || a === '--yes-prod') continue
    else throw new Error(`Option inconnue : ${a}`)
  }
  if (o.update && o.dryRun)
    throw new Error('--update et --dry-run sont exclusifs.')
  return o
}

/** Lit un CSV du dossier du projet et le passe par les règles de transformation. */
export async function chargerCsv(fichier) {
  const lignes = lireCsv(await readFile(path.join(RACINE, fichier), 'utf8'))
  const fichierArbitrages = JSON.parse(
    await readFile(path.join(RACINE, ARBITRAGES), 'utf8'),
  )
  const fichierGraphies = JSON.parse(
    await readFile(path.join(RACINE, GRAPHIES), 'utf8'),
  )
  const modele = construireModele(
    lignes,
    new Map(fichierArbitrages.arbitrages.map((a) => [a.cle, a])),
    new Map(fichierGraphies.graphies.map((g) => [g.cle, g])),
  )
  return { lignes, modele }
}

async function main() {
  const debut = Date.now()
  const o = options(process.argv.slice(2))
  if (o.mode !== 'snapshot' && o.mode !== 'incremental') {
    throw new Error(
      `Mode « ${o.mode} » inconnu (--mode=snapshot ou --mode=incremental).`,
    )
  }

  // La cible est celle de l'environnement : c'est le .env qui décide où on écrit.
  const { url, token } = configDirectus()
  const client = new Directus(url, token)

  if (o.mode === 'incremental') {
    const cfg = INCREMENT
    const fichier = JSON.parse(
      await readFile(path.join(RACINE, cfg.arbitrages), 'utf8'),
    )
    const { lignes, modele } = await chargerCsv(cfg.csv)
    const { lignes: lignesAvant } = await chargerCsv(cfg.csvPrecedent)

    const { plan, journal } = await planifierIncremental(
      client,
      cfg,
      fichier,
      modele,
      cellules(lignesAvant),
      cellules(lignes),
    )

    process.stdout.write(
      rapportIncremental({
        cible: url,
        ecriture: o.update,
        cfg,
        fichier,
        nbLignes: lignes.length,
        modele,
        plan,
        journal,
      }) + '\n',
    )

    if (!o.update) {
      process.stdout.write(
        `Rien n'a été écrit. Relancer avec --update pour appliquer.  (durée : ${duree(debut)})\n\n`,
      )
      return
    }
    await appliquerIncremental(client, plan)
    process.stdout.write(`Écriture terminée.  (durée : ${duree(debut)})\n\n`)
    return
  }

  const { lignes, modele } = await chargerCsv(SNAPSHOT.csv)
  const plan = await planifier(client, modele, SNAPSHOT.evenement)

  process.stdout.write(
    rapport({
      cible: url,
      ecriture: o.update,
      csv: SNAPSHOT.csv,
      nbLignes: lignes.length,
      modele,
      plan,
    }) + '\n',
  )

  if (!o.update) {
    process.stdout.write(
      `Rien n'a été écrit. Relancer avec --update pour appliquer.  (durée : ${duree(debut)})\n\n`,
    )
    return
  }

  await appliquer(client, plan, SNAPSHOT.evenement)
  process.stdout.write(`Écriture terminée.  (durée : ${duree(debut)})\n\n`)
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((e) => {
    process.stderr.write(`\nÉCHEC - ${e.message}\n\n`)
    process.exit(1)
  })
}
