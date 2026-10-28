#!/usr/bin/env node
/**
 * Import des données de population de l'ANSD dans `geo_demographic_observations`.
 *
 * Source : répertoire des localités du RGPH-5 (2023), 25 317 lignes infra-communales
 * (quartier / village / hameau). Le référentiel ne modélise pas ce niveau : les
 * localités sont **agrégées à la commune**, seul niveau que ce fichier permet de
 * rattacher à une entité.
 *
 * Ce que le script écrit, et ce qu'il n'écrit pas :
 *
 *   - il écrit une observation par commune (553), portant exactement ce que l'ANSD
 *     publie : population, hommes, femmes, ménages, concessions ;
 *   - il n'écrit **aucun agrégat** de niveau supérieur. Le total d'un département est
 *     une somme, et une somme se calcule à la lecture, en suivant la hiérarchie en
 *     vigueur à la date de l'observation - c'est la demande de l'expression de besoin.
 *     L'inscrire en base sous une source ANSD ferait passer notre calcul pour une
 *     publication, et il faudrait le refaire à chaque changement de découpage ;
 *   - il écrit aussi les 553 graphies ANSD en `geo_entity_names` (source `rgph5`).
 *     C'est la fonction même de cette table : rapprocher « M'BACKE » et « Mbacké ».
 *     Une fois ces graphies en base, l'appariement des publications ANSD suivantes
 *     ne dépend plus du code de normalisation.
 *
 * Appariement (aucun code d'identification dans les données ANSD, rien que des
 * libellés) : couple **département + commune**, résolu en trois temps -
 *   1. forme normalisée (`norm`) ;
 *   2. seconde forme, apostrophes supprimées : `norm` replie l'apostrophe en espace,
 *      donc « M'BACKE » donne « m backe » et ne rejoint pas « mbacke ». Cette seule
 *      parade résout les départements M'BACKE et M'BOUR, soit 32 communes ;
 *   3. fichier d'arbitrages `data/appariement-ansd.json` pour le reliquat.
 * Le département est résolu avant ses communes : corriger « KOUPENTOUM » en
 * « Koumpentoum » apparie du même coup ses 10 communes.
 *
 * Tout libellé non résolu ou ambigu est **bloquant** : mieux vaut refuser d'écrire
 * que d'attribuer une population à la mauvaise commune.
 *
 * Usage :
 *   node scripts/import-population.mjs
 *   node scripts/import-population.mjs --update
 *
 * La cible Directus est lue dans `.env` à la racine de ref-geo (voir `.env.example`) :
 * `CMS_API_URL` / `CMS_API_KEY`, ou à défaut `CMS_API_URL` / `CMS_API_KEY`.
 *
 * Sans `--update`, le script ne fait qu'une simulation (comportement par défaut) :
 * il lit Directus, calcule le plan d'écriture et l'affiche, sans rien écrire.
 *
 * Idempotence : upsert sur les clés techniques `uk` -
 *   geo_demographic_observations : entity|year|observation_type|source_edition
 *   geo_entity_names             : entity|name_normalized|source
 * Deux exécutions successives produisent le même état, la seconde annonçant 0 création.
 */

import { readFile } from 'node:fs/promises'
import path from 'node:path'

import {
  Directus,
  RACINE,
  lireCsv,
  norm,
  slugifier,
} from './import-decoupage.mjs'
import { configDirectus } from './lib/env.mjs'

// ---------------------------------------------------------------------------
// Paramètres de la publication importée
// ---------------------------------------------------------------------------

export const RGPH5 = {
  csv: 'data/repertoire_localites_senegal_2023.csv',
  appariements: 'data/appariement-ansd.json',
  corrections: 'data/corrections-ansd.json',
  year: 2023,
  observation_type: 'census',
  source_edition: 'RGPH-5 (2023) - répertoire des localités',
  // La publication ANSD n'est pas (encore) référencée dans la collection `documents` :
  // le champ est nullable par conception. Le jour où l'item existera, un PATCH de masse
  // sur les 553 observations suffira - l'`uk` ne dépend pas de `source_document`.
  source_document: null,
  source_nom: 'rgph5',
}

const STATUT = 'published'

/** Colonnes chiffrées du répertoire, dans l'ordre du schéma de la collection. */
const MESURES = {
  population: 'POPULATION',
  male: 'HOMMES',
  female: 'FEMMES',
  households: 'MENAGE',
  compounds: 'CONCESSION',
}

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------

/**
 * Seconde forme de comparaison, apostrophes supprimées au lieu d'être repliées en
 * espace. Volontairement distincte de `norm` : la forme stockée en base ne change pas,
 * c'est seulement la tentative de rapprochement qui est retentée.
 */
export const normSansApostrophe = (s) =>
  norm(String(s ?? '').replace(/['’]/g, ''))

/**
 * Clé d'identité d'une observation.
 *
 * `source_edition` est un libellé humain, donc typographiquement instable : un tiret
 * cadratin remplacé par un trait d'union suffirait à faire de la même observation une
 * observation différente, et un second import créerait 553 doublons au lieu d'en mettre
 * 553 à jour. La clé passe donc par une forme sluggifiée de l'édition, insensible à
 * l'accentuation et à la ponctuation — le libellé, lui, reste affiché tel quel dans le
 * champ `source_edition`.
 */
export const cleObservation = (entity, year, type, edition) =>
  `${entity}|${year}|${type}|${slugifier(edition)}`

const pluriel = (n, singulier, plur = singulier + 's') =>
  `${n} ${n > 1 ? plur : singulier}`
const duree = (debut) => `${((Date.now() - debut) / 1000).toFixed(1)} s`
const nombre = (n) => n.toLocaleString('fr-FR')

/** Entier d'une cellule ANSD ; une cellule vide vaut 0, une cellule illisible lève. */
function entier(valeur, contexte) {
  const brut = String(valeur ?? '').replace(/[\s ]/g, '')
  if (brut === '') return 0
  if (!/^-?\d+$/.test(brut))
    throw new Error(`Valeur non entière « ${valeur} » ${contexte}`)
  return Number(brut)
}

// ---------------------------------------------------------------------------
// Agrégation du CSV
// ---------------------------------------------------------------------------

/**
 * Agrège les localités par commune, sans toucher à Directus.
 *
 * La colonne COMMUNE est la seule utilisable : COM_ARRT_VILLE est de niveau **mixte**
 * (commune ou ville en zone urbaine, arrondissement en zone rurale), y figurer ne
 * prouve donc pas qu'un libellé est une commune.
 *
 * Les corrections de `data/corrections-ansd.json` sont appliquées ici, à la cellule,
 * avant sommation : le CSV reste la photographie de la publication, la décision vit
 * dans son fichier. Chaque correction est vérifiée contre la valeur réellement présente
 * dans la cellule ; une correction qui ne retrouve pas sa cible est bloquante.
 *
 * Les blocs de lignes que la publication imprime deux fois sont écartés de la même
 * façon, sur déclaration et sous garde-fou (voir `ecarterRepetitions`).
 *
 * Retourne { communes, total, alertes, corrections, ecartees }.
 */
export function agregerLocalites(
  lignes,
  corrections = new Map(),
  repetitions = [],
) {
  const communes = new Map() // "dept normalisé|commune normalisée" -> agrégat
  const alertes = []
  const appliquees = []

  const { retenues, ecartees } = ecarterRepetitions(lignes, repetitions)

  retenues.forEach(({ ligne: l, numero }) => {
    const contexte = `(ligne ${numero} du CSV)`
    const region = l.Region?.trim()
    const dept = l.Departement?.trim()
    const commune = l.COMMUNE?.trim()
    if (!region || !dept || !commune) {
      throw new Error(`Région, département ou commune manquant ${contexte}`)
    }

    const cle = `${norm(dept)}|${norm(commune)}`
    if (!communes.has(cle)) {
      communes.set(cle, {
        cle,
        region,
        dept,
        commune,
        graphies: new Map(), // graphie brute -> nombre de localités, pour départager
        localites: 0,
        mesures: Object.fromEntries(Object.keys(MESURES).map((m) => [m, 0])),
      })
    }
    const a = communes.get(cle)
    a.localites++
    a.graphies.set(commune, (a.graphies.get(commune) ?? 0) + 1)
    const prefixe = `${norm(region)}|${norm(dept)}|${norm(commune)}|${norm(l.QUARTIER_VILLAGE_HAMEAU)}`
    for (const [champ, colonne] of Object.entries(MESURES)) {
      let valeur = entier(l[colonne], contexte)
      const correction = corrections.get(`${prefixe}|${champ}`)
      if (correction) {
        // Garde-fou : la correction doit retrouver exactement la valeur qu'elle annonce
        // corriger. Sinon la publication a changé sous nos pieds et la décision, prise
        // sur une autre valeur, n'est plus la même décision.
        if (valeur !== correction.valeur_source) {
          throw new Error(
            `Correction « ${correction.cle} » : la cellule porte ${valeur}, ` +
              `alors que le fichier de corrections annonce ${correction.valeur_source}. ` +
              "La source a changé - reprendre l'arbitrage avant de relancer.",
          )
        }
        valeur = correction.valeur_retenue
        appliquees.push({
          ...correction,
          contexte: `${dept} / ${commune} / ${l.QUARTIER_VILLAGE_HAMEAU}`,
        })
      }
      a.mesures[champ] += valeur
    }
  })

  const inutilisees = [...corrections.keys()].filter(
    (c) => !appliquees.some((a) => a.cle === c),
  )
  if (inutilisees.length) {
    throw new Error(
      `Correction sans cible dans le CSV : ${inutilisees.join(', ')}. ` +
        "Une décision qui ne s'applique à rien est une décision fausse ou périmée.",
    )
  }

  for (const a of communes.values()) {
    // La graphie retenue est celle que le fichier imprime le plus souvent. Les variantes
    // de casse ou d'espacement au sein d'une même commune sont signalées, non bloquantes.
    const graphies = [...a.graphies.entries()].sort((x, y) => y[1] - x[1])
    a.commune = graphies[0][0]
    if (graphies.length > 1) {
      alertes.push(
        `${a.dept} : la commune est écrite de ${graphies.length} façons dans le répertoire ` +
          `(${graphies.map(([g, n]) => `« ${g} » ×${n}`).join(', ')}) - graphie retenue : « ${a.commune} ».`,
      )
    }
    // Cohérence interne de la source : hommes + femmes doit redonner la population.
    const somme = a.mesures.male + a.mesures.female
    if (somme !== a.mesures.population) {
      alertes.push(
        `${a.dept} / ${a.commune} : hommes + femmes (${nombre(somme)}) ` +
          `≠ population (${nombre(a.mesures.population)}), écart ${nombre(somme - a.mesures.population)}.`,
      )
    }
  }

  // Contrôle général : deux lignes retenues strictement identiques sur toutes leurs
  // colonnes. C'est bloquant, parce que les deux issues possibles demandent une
  // décision humaine — soit la publication répète un bloc et il faut le déclarer, soit
  // ce sont deux localités homonymes distinctes et leurs chiffres ne peuvent pas
  // coïncider par accident. Ne rien faire reviendrait à compter deux fois en silence.
  const vues = new Map()
  const identiques = []
  for (const { ligne, numero } of retenues) {
    const empreinte = Object.values(ligne).join('|')
    if (vues.has(empreinte))
      identiques.push({ numero, premiere: vues.get(empreinte), ligne })
    else vues.set(empreinte, numero)
  }
  if (identiques.length) {
    const apercu = identiques
      .slice(0, 5)
      .map(
        (d) =>
          `ligne ${d.numero} identique à la ligne ${d.premiere} ` +
          `(${d.ligne.COMMUNE} / ${d.ligne.QUARTIER_VILLAGE_HAMEAU}, ${d.ligne.POPULATION} hab.)`,
      )
    throw new Error(
      `${pluriel(identiques.length, 'ligne strictement dupliquée', 'lignes strictement dupliquées')} ` +
        `dans le CSV : ${apercu.join(' ; ')}${identiques.length > 5 ? ' …' : ''}. ` +
        'Des localités distinctes ne coïncident pas sur les cinq colonnes chiffrées : ' +
        `déclarer le bloc répété en « lignes_ecartees » dans ${RGPH5.corrections}, ` +
        "ou établir qu'il s'agit d'homonymes réels avant de relancer.",
    )
  }

  const total = [...communes.values()].reduce(
    (s, a) => s + a.mesures.population,
    0,
  )
  return { communes, total, alertes, corrections: appliquees, ecartees }
}

/**
 * Écarte les blocs de lignes que la publication imprime deux fois, sur déclaration.
 *
 * Une répétition ne peut être identifiée que par sa position : son contenu est, par
 * définition, celui du bloc d'origine. D'où le garde-fou — la plage écartée doit être,
 * ligne pour ligne, l'exacte répétition de la plage déclarée d'origine. Si le fichier
 * a changé, on refuse d'écrire plutôt que d'écarter des données au petit bonheur.
 *
 * Les numéros de ligne sont ceux du fichier, en-tête compris : la première ligne de
 * données porte le numéro 2.
 */
export function ecarterRepetitions(lignes, repetitions) {
  const numeroDe = (index) => index + 2
  const indexDe = (numero) => numero - 2
  const exclus = new Set()

  for (const r of repetitions) {
    const [debut, fin] = r.plage
    const [origineDebut, origineFin] = r.repetition_de
    const taille = fin - debut + 1
    if (taille !== origineFin - origineDebut + 1) {
      throw new Error(
        `Répétition déclarée ${debut}-${fin} : la plage d'origine ${origineDebut}-${origineFin} ` +
          "n'a pas la même longueur.",
      )
    }
    if (indexDe(fin) >= lignes.length) {
      throw new Error(
        `Répétition déclarée ${debut}-${fin} : le CSV ne compte que ` +
          `${lignes.length} lignes de données (jusqu'à la ligne ${numeroDe(lignes.length - 1)}).`,
      )
    }
    for (let k = 0; k < taille; k++) {
      const copie = lignes[indexDe(debut + k)]
      const origine = lignes[indexDe(origineDebut + k)]
      if (Object.values(copie).join('|') !== Object.values(origine).join('|')) {
        throw new Error(
          `Répétition déclarée ${debut}-${fin} : la ligne ${debut + k} n'est pas identique ` +
            `à la ligne ${origineDebut + k} (« ${copie.COMMUNE} / ${copie.QUARTIER_VILLAGE_HAMEAU} » ` +
            `contre « ${origine.COMMUNE} / ${origine.QUARTIER_VILLAGE_HAMEAU} »). ` +
            "La source a changé - reprendre l'arbitrage avant de relancer.",
        )
      }
      exclus.add(indexDe(debut + k))
    }
  }

  const retenues = []
  for (let i = 0; i < lignes.length; i++) {
    if (!exclus.has(i)) retenues.push({ ligne: lignes[i], numero: numeroDe(i) })
  }
  const ecartees = repetitions.map((r) => ({
    ...r,
    lignes: r.plage[1] - r.plage[0] + 1,
    population: Array.from({ length: r.plage[1] - r.plage[0] + 1 }, (_, k) =>
      entier(lignes[indexDe(r.plage[0] + k)].POPULATION, ''),
    ).reduce((s, n) => s + n, 0),
  }))
  return { retenues, ecartees }
}

// ---------------------------------------------------------------------------
// Appariement au référentiel
// ---------------------------------------------------------------------------

/**
 * Rapproche chaque commune agrégée d'une entité du référentiel.
 * Retourne { apparies, echecs, resolutions, deptsResolus }.
 * Aucun écrit ici : la décision d'écrire ou de refuser appartient à l'appelant.
 */
export function apparier(communes, referentiel, appariements) {
  const { entites, courantes, noms } = referentiel
  const parId = new Map(entites.map((e) => [e.id, e]))

  /** Remonte la chaîne des parents jusqu'au département. */
  const departementDe = (id) => {
    let courant = id
    for (let garde = 0; garde < 8 && courant != null; garde++) {
      const e = parId.get(courant)
      if (!e) return null
      if (e.level === 'departement') return e
      courant = courantes.get(courant)?.parent ?? null
    }
    return null
  }

  // Index des communes : département -> graphie -> entités. Deux espaces de clés
  // (normalisée, puis apostrophes supprimées) interrogés dans cet ordre.
  const index = { norm: new Map(), sansApostrophe: new Map() }
  const pousser = (espace, portee, cle, id) => {
    if (!espace.has(portee)) espace.set(portee, new Map())
    const m = espace.get(portee)
    if (!m.has(cle)) m.set(cle, new Set())
    m.get(cle).add(id)
  }
  const nomsParEntite = new Map()
  for (const n of noms) {
    if (!nomsParEntite.has(n.entity)) nomsParEntite.set(n.entity, [])
    nomsParEntite.get(n.entity).push(n.name)
  }

  const communesRef = entites.filter((e) => e.level === 'commune')
  const orphelines = []
  for (const e of communesRef) {
    const d = departementDe(e.id)
    if (!d) {
      orphelines.push(e.slug)
      continue
    }
    for (const graphie of [
      e.name_current,
      ...(nomsParEntite.get(e.id) ?? []),
    ]) {
      pousser(index.norm, norm(d.name_current), norm(graphie), e.id)
      pousser(
        index.sansApostrophe,
        normSansApostrophe(d.name_current),
        normSansApostrophe(graphie),
        e.id,
      )
    }
  }
  if (orphelines.length) {
    throw new Error(
      `Référentiel incohérent : ${pluriel(orphelines.length, 'commune')} sans département ` +
        `(${orphelines.slice(0, 5).join(', ')}). L'appariement ne peut pas être fiable.`,
    )
  }

  // Index des départements, mêmes deux espaces de clés.
  const deptsRef = entites.filter((e) => e.level === 'departement')
  const deptParNorm = new Map(deptsRef.map((e) => [norm(e.name_current), e]))
  const deptParSansApostrophe = new Map(
    deptsRef.map((e) => [normSansApostrophe(e.name_current), e]),
  )
  const regionDe = (dept) => {
    const p = courantes.get(dept.id)?.parent
    return p != null ? (parId.get(p) ?? null) : null
  }

  const resolutions = { exact: 0, apostrophe: 0, arbitrage: 0 }
  const deptResolutions = new Map() // graphie ANSD normalisée -> { dept, voie }
  // Départements dont la graphie ANSD ne s'apparie pas telle quelle : à afficher, parce
  // qu'ils n'apparaissent nulle part dans le compte des communes (une fois le département
  // résolu, ses communes s'apparient par la voie exacte).
  const deptsNonTriviaux = new Map()
  // Clés d'arbitrage effectivement empruntées. Une clé peut légitimement devenir
  // dormante : dès qu'un premier import a versé les graphies ANSD en `geo_entity_names`,
  // l'appariement les retrouve par la voie exacte et n'a plus besoin de la décision.
  // C'est l'effet recherché — mais il faut le dire, sinon un rapport affichant
  // « arbitrage : 0 » laisserait croire que le fichier de décisions est inutile.
  const clesUtilisees = new Set()
  const apparies = []
  const echecs = []

  /** Résout un département ANSD, en mémorisant la voie empruntée. */
  const resoudreDept = (a) => {
    const cleAnsd = norm(a.dept)
    if (deptResolutions.has(cleAnsd)) return deptResolutions.get(cleAnsd)
    let resolution = null
    const exact = deptParNorm.get(cleAnsd)
    if (exact) resolution = { dept: exact, voie: 'exact' }
    else {
      const relache = deptParSansApostrophe.get(normSansApostrophe(a.dept))
      if (relache) resolution = { dept: relache, voie: 'apostrophe' }
      else {
        const cle = `departement|${norm(a.region)}|${cleAnsd}`
        const arbitrage = appariements.get(cle)
        if (arbitrage) {
          const cible = deptParNorm.get(norm(arbitrage.cible))
          if (!cible) {
            throw new Error(
              `Arbitrage « ${cle} » : la cible « ${arbitrage.cible} » n'existe pas au référentiel.`,
            )
          }
          resolution = { dept: cible, voie: 'arbitrage', cle }
          clesUtilisees.add(cle)
        }
      }
    }
    deptResolutions.set(cleAnsd, resolution)
    return resolution
  }

  for (const a of communes.values()) {
    const rd = resoudreDept(a)
    if (!rd) {
      echecs.push({
        ...a,
        raison: `département « ${a.dept} » inconnu du référentiel`,
      })
      continue
    }
    const portee = norm(rd.dept.name_current)

    let candidats = index.norm.get(portee)?.get(norm(a.commune))
    let voie = 'exact'
    if (!candidats) {
      candidats = index.sansApostrophe
        .get(normSansApostrophe(rd.dept.name_current))
        ?.get(normSansApostrophe(a.commune))
      voie = 'apostrophe'
    }
    let cleArbitrage = null
    if (!candidats) {
      cleArbitrage = `commune|${portee}|${norm(a.commune)}`
      const arbitrage = appariements.get(cleArbitrage)
      if (arbitrage) {
        candidats = index.norm.get(portee)?.get(norm(arbitrage.cible))
        voie = 'arbitrage'
        clesUtilisees.add(cleArbitrage)
        if (!candidats) {
          throw new Error(
            `Arbitrage « ${cleArbitrage} » : la cible « ${arbitrage.cible} » n'est pas une ` +
              `commune du département de ${rd.dept.name_current}.`,
          )
        }
      }
    }

    if (!candidats) {
      echecs.push({
        ...a,
        raison: `aucune commune « ${a.commune} » dans le département de ${rd.dept.name_current}`,
        cleAttendue: cleArbitrage,
      })
      continue
    }
    if (candidats.size > 1) {
      echecs.push({
        ...a,
        raison:
          `libellé ambigu : ${candidats.size} communes candidates ` +
          `(${[...candidats].map((i) => parId.get(i).slug).join(', ')})`,
      })
      continue
    }
    resolutions[voie]++
    if (rd.voie !== 'exact')
      deptsNonTriviaux.set(norm(a.dept), { ...rd, graphie: a.dept })
    // Le département de rattachement n'est pas retenu comme donnée : il n'a servi qu'à
    // lever l'homonymie. Ce que l'on écrit est rattaché à l'entité commune elle-même.
    apparies.push({ ...a, entity: [...candidats][0], voie, cleArbitrage })
  }

  // Une même entité appariée deux fois voudrait dire que deux libellés ANSD distincts
  // ont été versés au même endroit : les populations s'écraseraient l'une l'autre.
  const parEntite = new Map()
  for (const a of apparies) {
    if (parEntite.has(a.entity)) {
      const autre = parEntite.get(a.entity)
      echecs.push({
        ...a,
        raison:
          `appariement non bijectif : « ${a.dept} / ${a.commune} » et ` +
          `« ${autre.dept} / ${autre.commune} » visent la même entité ${parId.get(a.entity).slug}`,
      })
    }
    parEntite.set(a.entity, a)
  }

  const nonCouvertes = communesRef.filter((e) => !parEntite.has(e.id))
  const dormants = [...appariements.keys()].filter((c) => !clesUtilisees.has(c))
  return {
    apparies,
    echecs,
    resolutions,
    nonCouvertes,
    communesRef,
    parId,
    deptsNonTriviaux,
    dormants,
  }
}

// ---------------------------------------------------------------------------
// Lecture du référentiel
// ---------------------------------------------------------------------------

export async function lireReferentiel(client) {
  const entites = await client.lireTout('geo_entities', [
    'id',
    'slug',
    'level',
    'name_current',
  ])
  const versions = await client.lireTout('geo_entity_versions', [
    'id',
    'entity',
    'parent',
    'valid_from',
    'valid_to',
  ])
  const noms = await client.lireTout('geo_entity_names', [
    'id',
    'entity',
    'name',
    'name_normalized',
    'source',
  ])
  // La version courante (`valid_to` null) suffit : le répertoire 2023 est postérieur aux
  // deux décrets importés, la hiérarchie en vigueur est donc celle d'aujourd'hui.
  const courantes = new Map()
  for (const v of versions) if (v.valid_to === null) courantes.set(v.entity, v)
  return { entites, versions, courantes, noms }
}

// ---------------------------------------------------------------------------
// Plan d'écriture
// ---------------------------------------------------------------------------

const COMPTEUR = () => ({ creations: 0, majs: 0, inchanges: 0 })

function difference(existant, souhaite) {
  return Object.keys(souhaite).some((c) => {
    const a = existant[c] ?? null
    const b = souhaite[c] ?? null
    const aa = typeof a === 'object' && a !== null ? a.id : a
    return String(aa) !== String(b)
  })
}

export function planifier(apparies, referentiel) {
  const plan = {
    geo_entity_names: { ...COMPTEUR(), creer: [], modifier: [] },
    geo_demographic_observations: { ...COMPTEUR(), creer: [], modifier: [] },
  }

  const nomParUk = new Map(
    referentiel.noms.map((n) => [
      `${n.entity}|${n.name_normalized}|${n.source}`,
      n,
    ]),
  )
  const dejaVus = new Set()

  for (const a of apparies) {
    // --- geo_entity_names : la graphie ANSD devient une graphie connue de l'entité ---
    const normalise = norm(a.commune)
    const uk = `${a.entity}|${normalise}|${RGPH5.source_nom}`
    if (!dejaVus.has(uk)) {
      dejaVus.add(uk)
      const souhaite = {
        entity: a.entity,
        name: a.commune,
        name_normalized: normalise,
        source: RGPH5.source_nom,
        uk,
      }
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

    // --- geo_demographic_observations ---
    plan.geo_demographic_observations.creer.push({
      entity: a.entity,
      year: RGPH5.year,
      observation_type: RGPH5.observation_type,
      source_edition: RGPH5.source_edition,
      source_document: RGPH5.source_document,
      ...a.mesures,
      // Nombre de localités additionnées : c'est la traçabilité de l'agrégation, la
      // seule façon de savoir en base d'où sort un chiffre qui n'est pas publié tel quel.
      extra_indicators: [{ label: 'localites_agregees', value: a.localites }],
      status: STATUT,
      uk: cleObservation(
        a.entity,
        RGPH5.year,
        RGPH5.observation_type,
        RGPH5.source_edition,
      ),
    })
  }

  return plan
}

/** Confronte les observations souhaitées à celles déjà en base (upsert sur `uk`). */
export async function confronter(client, plan) {
  const existantes = await client.lireTout('geo_demographic_observations', [
    'id',
    'uk',
    'entity',
    'year',
    'observation_type',
    'source_edition',
    'source_document',
    'population',
    'male',
    'female',
    'households',
    'compounds',
    'status',
  ])
  // Les lignes existantes sont indexées sur la clé **recalculée depuis leurs propres
  // champs**, jamais sur la chaîne `uk` qu'elles portent : sinon un `uk` écrit par une
  // version antérieure du script (typographie différente de `source_edition`, par
  // exemple) ne serait plus reconnu, et l'observation serait recréée au lieu d'être
  // mise à jour. La colonne `uk` reste ce qui protège l'unicité en base ; c'est la clé
  // fonctionnelle qui décide de l'identité.
  const parUk = new Map(
    existantes.map((o) => [
      cleObservation(o.entity, o.year, o.observation_type, o.source_edition),
      o,
    ]),
  )
  const p = plan.geo_demographic_observations
  const creer = []
  for (const souhaite of p.creer) {
    const existante = parUk.get(souhaite.uk)
    if (!existante) {
      creer.push(souhaite)
      p.creations++
      continue
    }
    // `extra_indicators` est exclu de la comparaison : Directus renvoie le JSON tel quel
    // et la comparaison chaîne à chaîne y produirait de faux écarts.
    const { extra_indicators, ...comparable } = souhaite
    if (difference(existante, comparable)) {
      p.modifier.push({
        id: existante.id,
        donnees: { ...comparable, extra_indicators },
      })
      p.majs++
    } else {
      p.inchanges++
    }
  }
  p.creer = creer
  return plan
}

// ---------------------------------------------------------------------------
// Écriture
// ---------------------------------------------------------------------------

async function appliquer(client, plan) {
  // geo_entity_names d'abord : sans intérêt fonctionnel ici, mais l'ordre reste celui
  // des dépendances, comme dans import-decoupage.mjs.
  for (const { id, donnees } of plan.geo_entity_names.modifier) {
    await client.modifier('geo_entity_names', id, donnees)
  }
  await client.creer('geo_entity_names', plan.geo_entity_names.creer)

  for (const { id, donnees } of plan.geo_demographic_observations.modifier) {
    await client.modifier('geo_demographic_observations', id, donnees)
  }
  await client.creer(
    'geo_demographic_observations',
    plan.geo_demographic_observations.creer,
  )
}

// ---------------------------------------------------------------------------
// Rapport
// ---------------------------------------------------------------------------

function tableau(entetes, lignes) {
  const cols = entetes.map((h, i) =>
    Math.max(h.length, ...lignes.map((l) => String(l[i]).length)),
  )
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

function rapport({ cible, ecriture, nbLignes, agregat, appariement, plan }) {
  const l = []
  l.push('')
  l.push('Import des populations ANSD - RGPH-5 (2023)')
  l.push('='.repeat(64))
  const ecartees = agregat.ecartees.reduce((s, e) => s + e.lignes, 0)
  l.push(`Source  : ${RGPH5.csv} (${pluriel(nbLignes, 'ligne')})`)
  l.push(`Cible   : ${cible}`)
  l.push(
    `Mode    : ${ecriture ? 'ÉCRITURE (--update)' : 'SIMULATION - aucune écriture'}`,
  )
  l.push(
    `Édition : ${RGPH5.source_edition} - année ${RGPH5.year}, type ${RGPH5.observation_type}` +
      (RGPH5.source_document
        ? `, document ${RGPH5.source_document}`
        : ', source_document non renseigné'),
  )
  l.push('')

  l.push('Agrégation des localités à la commune')
  l.push(
    tableau(
      ['indicateur', 'total'],
      [
        ['lignes du fichier', nbLignes],
        ['lignes écartées (blocs répétés)', ecartees],
        ['localités agrégées', nbLignes - ecartees],
        ['communes ANSD', agregat.communes.size],
        ['population', nombre(agregat.total)],
        ['hommes', nombre(somme(agregat, 'male'))],
        ['femmes', nombre(somme(agregat, 'female'))],
        ['ménages', nombre(somme(agregat, 'households'))],
        ['concessions', nombre(somme(agregat, 'compounds'))],
      ],
    ),
  )
  l.push('')

  if (agregat.ecartees.length) {
    l.push(
      `Blocs répétés écartés (${agregat.ecartees.length}) — ${RGPH5.corrections}`,
    )
    l.push(
      tableau(
        ['plage écartée', 'répétition de', 'lignes', 'population retirée'],
        agregat.ecartees.map((e) => [
          `${e.plage[0]}-${e.plage[1]}`,
          `${e.repetition_de[0]}-${e.repetition_de[1]}`,
          e.lignes,
          nombre(e.population),
        ]),
      ),
    )
    l.push(
      '  Vérifié ligne pour ligne avant écartement : une plage qui ne serait plus',
    )
    l.push("  l'exacte répétition de son origine est bloquante.")
    l.push('')
  }

  if (agregat.corrections.length) {
    l.push(
      `Corrections de source appliquées (${agregat.corrections.length}) - ${RGPH5.corrections}`,
    )
    l.push(
      tableau(
        ['localité', 'colonne', 'publié', 'retenu'],
        agregat.corrections.map((c) => [
          c.contexte,
          c.cle.split('|').pop(),
          nombre(c.valeur_source),
          nombre(c.valeur_retenue),
        ]),
      ),
    )
    l.push(
      "  Le CSV n'est pas modifié : la correction est appliquée à l'agrégation.",
    )
    l.push('')
  }

  l.push('Appariement au référentiel (département + commune)')
  l.push(
    tableau(
      ['voie de résolution', 'communes'],
      [
        ['forme normalisée', appariement.resolutions.exact],
        [
          'seconde forme, apostrophes supprimées',
          appariement.resolutions.apostrophe,
        ],
        [
          `arbitrage (${RGPH5.appariements})`,
          appariement.resolutions.arbitrage,
        ],
        ['non résolues', appariement.echecs.length],
      ],
    ),
  )
  l.push(
    `  ${appariement.apparies.length} communes ANSD appariées sur ${agregat.communes.size} ; ` +
      `${appariement.communesRef.length - appariement.nonCouvertes.length} communes du ` +
      `référentiel couvertes sur ${appariement.communesRef.length}.`,
  )
  l.push('')

  if (appariement.dormants.length) {
    l.push(`Arbitrages devenus dormants (${appariement.dormants.length})`)
    for (const c of appariement.dormants) l.push(`  - ${c}`)
    l.push(
      "  Ces décisions ne servent plus : les graphies ANSD qu'elles visent sont déjà en",
    )
    l.push(
      "  base (geo_entity_names, source rgph5), et l'appariement les retrouve directement.",
    )
    l.push(
      "  C'est l'effet recherché — ne pas les supprimer : elles redeviendraient",
    )
    l.push('  nécessaires sur une base repartie à blanc.')
    l.push('')
  }

  if (appariement.deptsNonTriviaux.size) {
    l.push(
      `Départements résolus autrement que par égalité (${appariement.deptsNonTriviaux.size})`,
    )
    l.push(
      tableau(
        ['graphie ANSD', 'département du référentiel', 'voie'],
        [...appariement.deptsNonTriviaux.values()].map((d) => [
          d.graphie,
          d.dept.name_current,
          d.voie === 'apostrophe'
            ? 'apostrophes supprimées'
            : `arbitrage « ${d.cle} »`,
        ]),
      ),
    )
    l.push(
      '  Un département résolu apparie du même coup toutes ses communes : celles-ci',
    )
    l.push(
      '  comptent ensuite dans la voie « forme normalisée » du tableau ci-dessus.',
    )
    l.push('')
  }

  const parArbitrage = appariement.apparies.filter(
    (a) => a.voie === 'arbitrage',
  )
  if (parArbitrage.length) {
    l.push(`Arbitrages appliqués (${parArbitrage.length})`)
    l.push(
      tableau(
        ['graphie ANSD', 'entité du référentiel'],
        parArbitrage.map((a) => [
          `${a.dept} / ${a.commune}`,
          appariement.parId.get(a.entity).slug,
        ]),
      ),
    )
    l.push(
      "  La graphie du Journal officiel reste name_current ; celle de l'ANSD est",
    )
    l.push('  conservée en geo_entity_names (source rgph5).')
    l.push('')
  }

  if (appariement.nonCouvertes.length) {
    l.push(
      `Communes du référentiel sans donnée ANSD (${appariement.nonCouvertes.length})`,
    )
    for (const e of appariement.nonCouvertes)
      l.push(`  - ${e.slug} (« ${e.name_current} »)`)
    l.push('')
  }

  if (appariement.echecs.length) {
    l.push(`ÉCHECS D'APPARIEMENT (${appariement.echecs.length}) - bloquants`)
    for (const e of appariement.echecs) {
      l.push(
        `  - ${e.dept} / ${e.commune} (pop. ${nombre(e.mesures.population)}) : ${e.raison}`,
      )
      if (e.cleAttendue)
        l.push(`      clé d'arbitrage attendue : « ${e.cleAttendue} »`)
    }
    l.push('')
    return l.join('\n')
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
      ? 'Aucune écriture nécessaire : Directus porte déjà cette édition.'
      : `${pluriel(total, 'écriture')} à effectuer.`,
  )
  l.push('')

  if (agregat.alertes.length) {
    l.push(
      `Points de vigilance sur la source (${agregat.alertes.length}) - non bloquants`,
    )
    for (const a of agregat.alertes) l.push(`  - ${a}`)
    l.push('')
  }
  return l.join('\n')
}

const somme = (agregat, champ) =>
  [...agregat.communes.values()].reduce((s, a) => s + a.mesures[champ], 0)

// ---------------------------------------------------------------------------
// Programme principal
// ---------------------------------------------------------------------------

function options(argv) {
  const o = { update: false, dryRun: false }
  for (const a of argv) {
    if (a === '--update') o.update = true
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

export async function chargerSource() {
  const lignes = lireCsv(await readFile(path.join(RACINE, RGPH5.csv), 'utf8'))
  const fichier = JSON.parse(
    await readFile(path.join(RACINE, RGPH5.appariements), 'utf8'),
  )
  const appariements = new Map(fichier.appariements.map((a) => [a.cle, a]))
  const fichierCorrections = JSON.parse(
    await readFile(path.join(RACINE, RGPH5.corrections), 'utf8'),
  )
  const corrections = new Map(
    fichierCorrections.corrections.map((c) => [c.cle, c]),
  )
  const repetitions = fichierCorrections.lignes_ecartees ?? []
  return {
    lignes,
    agregat: agregerLocalites(lignes, corrections, repetitions),
    appariements,
  }
}

async function main() {
  const debut = Date.now()
  const o = options(process.argv.slice(2))

  // La cible est celle de l'environnement : c'est le .env qui décide où on écrit.
  const { url, token } = configDirectus()
  const client = new Directus(url, token)
  const { lignes, agregat, appariements } = await chargerSource()
  const referentiel = await lireReferentiel(client)
  const appariement = apparier(agregat.communes, referentiel, appariements)

  let plan = {
    geo_entity_names: COMPTEUR(),
    geo_demographic_observations: COMPTEUR(),
  }
  if (!appariement.echecs.length) {
    plan = await confronter(
      client,
      planifier(appariement.apparies, referentiel),
    )
  }

  console.log(
    rapport({
      cible: url,
      ecriture: o.update,
      nbLignes: lignes.length,
      agregat,
      appariement,
      plan,
    }),
  )

  if (appariement.echecs.length) {
    throw new Error(
      `${pluriel(appariement.echecs.length, 'libellé ANSD non apparié', 'libellés ANSD non appariés')} : ` +
        'aucune écriture. Compléter ' +
        RGPH5.appariements +
        ' puis relancer.',
    )
  }

  if (o.update) {
    await appliquer(client, plan)
    console.log(`Écriture terminée en ${duree(debut)}.`)
  } else {
    console.log(
      `Simulation terminée en ${duree(debut)}. Ajouter --update pour écrire.`,
    )
  }
}

if (
  import.meta.url === `file://${process.argv[1]}` ||
  process.argv[1]?.endsWith('import-population.mjs')
) {
  main().catch((e) => {
    console.error(`\nÉchec : ${e.message}\n`)
    process.exitCode = 1
  })
}
