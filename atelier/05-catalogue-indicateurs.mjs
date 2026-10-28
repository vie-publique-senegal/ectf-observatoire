#!/usr/bin/env node
/**
 * Catalogue des indicateurs du premier lot (cahier des charges, § 6) dans atelier_indicateurs.
 *
 * Mode de production :
 *   calcule    valeurs calculées par le service de données à partir des lignes de finances
 *              validées (bouton « Calculer les indicateurs » sur une région du miroir) ;
 *   saisi      valeurs saisies dans l'atelier ou importées avec le gabarit indicateurs ;
 *   reference  valeurs déjà dans vie-publique (population : geo_demographic_observations) :
 *              l'indicateur est décrit, aucune valeur n'est produite ici.
 *
 * Relançable : un indicateur existant (même code) voit sa description mise à jour, jamais son
 * état. Les indicateurs arrivent en « brouillon » : un validateur les passe en « Validé », ce
 * qui permet leur envoi à vie-publique (obs_indicators).
 *
 * Usage : node --env-file=.env.local atelier/05-catalogue-indicateurs.mjs [--update]
 */
import { Directus, options } from '../vie-publique/lib/directus.mjs'
import { configDirectus } from '../vie-publique/lib/env.mjs'

const PUBLICATION = [
  { value: 'oui', label: 'Accessible' },
  { value: 'non_verifie', label: 'Non vérifié' },
  { value: 'indisponible', label: 'Indisponible' },
]

export const CATALOGUE = [
  { code: 'IND-01', label: 'Population de référence', theme: 'demographie', unit: 'habitants', mode: 'reference', aggregation: 'sum',
    formule: 'Effectif et année de référence ; conserver la méthode de projection lorsqu’elle existe. Lu dans vie-publique (geo_demographic_observations : RGPH-5 2023, projections ANSD).',
    source_visee: 'ANSD', periodicity: 'Recensement, projections annuelles' },
  { code: 'IND-02', label: 'Recettes réalisées', theme: 'finances', unit: 'FCFA', mode: 'calcule', aggregation: 'sum', borne_min: 0,
    formule: 'Recettes réalisées de fonctionnement + d’investissement, hors reports (chapitre 12). Détail fonctionnement / investissement dans la note de la valeur.',
    limites: 'Dépend de la complétude du compte administratif saisi dans la synthèse régionale.', source_visee: 'Comptes locaux', periodicity: 'Annuelle' },
  { code: 'IND-03', label: 'Ressources propres', theme: 'finances', unit: 'FCFA', mode: 'calcule', aggregation: 'sum', borne_min: 0,
    formule: 'Somme des chapitres 70 à 74 des recettes de fonctionnement réalisées.',
    limites: 'Nomenclature des ressources propres à faire valider (chapitres 70 à 74 retenus provisoirement).', source_visee: 'Comptes locaux', periodicity: 'Annuelle' },
  { code: 'IND-04', label: 'Transferts reçus', theme: 'finances', unit: 'FCFA', mode: 'calcule', aggregation: 'sum', borne_min: 0,
    formule: 'Chapitre 75 des recettes de fonctionnement (FDD) + chapitre 10 des recettes d’investissement (FECT), réalisés.',
    limites: 'Montants réalisés au compte administratif, distincts des notifications ; les fonds de concours hors chapitre 10 ne sont pas comptés.',
    source_visee: 'Comptes et états de transfert', periodicity: 'Annuelle' },
  { code: 'IND-05', label: 'Part des transferts dans les recettes', theme: 'finances', unit: '%', mode: 'calcule', aggregation: 'ratio', borne_min: 0, seuil_alerte: 100,
    formule: 'Transferts reçus (IND-04) / recettes réalisées (IND-02) × 100, même périmètre.', source_visee: 'Données financières validées', periodicity: 'Annuelle' },
  { code: 'IND-06', label: 'Taux de réalisation des recettes', theme: 'finances', unit: '%', mode: 'calcule', aggregation: 'ratio', borne_min: 0, seuil_alerte: 150,
    formule: 'Recettes réalisées / prévisions de recettes × 100, hors reports.',
    limites: 'Prévisions lues dans la synthèse régionale (budget voté ; budget définitif si la synthèse le reprend).', source_visee: 'Budget et comptes', periodicity: 'Annuelle' },
  { code: 'IND-07', label: 'Taux d’exécution des dépenses', theme: 'finances', unit: '%', mode: 'calcule', aggregation: 'ratio', borne_min: 0, seuil_alerte: 110,
    formule: 'Dépenses exécutées / crédits ouverts × 100, fonctionnement + investissement.',
    limites: 'Stade d’exécution (engagé, mandaté, payé) non précisé dans les synthèses régionales.', source_visee: 'Budget et comptes', periodicity: 'Annuelle' },
  { code: 'IND-08', label: 'Investissement par habitant', theme: 'finances', unit: 'FCFA/hab', mode: 'calcule', aggregation: 'ratio', borne_min: 0,
    formule: 'Dépenses d’investissement exécutées / population de référence. L’année de la population retenue figure dans la note.',
    limites: 'Population la plus proche disponible (RGPH-5 2023 le plus souvent) : à lire avec l’année affichée.', source_visee: 'Comptes et ANSD', periodicity: 'Annuelle' },
  { code: 'IND-09', label: 'Publication du budget', theme: 'gouvernance', unit: null, mode: 'saisi', aggregation: 'none', value_type: 'category', categories: PUBLICATION,
    formule: 'Budget de l’exercice accessible au public : accessible, non vérifié ou indisponible ; preuve (lien) et date obligatoires si accessible.',
    source_visee: 'Site et pièces de la collectivité', periodicity: 'Annuelle' },
  { code: 'IND-10', label: 'Publication des comptes', theme: 'gouvernance', unit: null, mode: 'saisi', aggregation: 'none', value_type: 'category', categories: PUBLICATION,
    formule: 'Compte administratif de l’exercice accessible au public ; nature de la pièce (note) et date de publication.',
    source_visee: 'Collectivité ou dépositaire', periodicity: 'Annuelle' },
  { code: 'IND-11', label: 'Participation citoyenne documentée', theme: 'gouvernance', unit: 'concertations', mode: 'saisi', aggregation: 'sum', borne_min: 0,
    formule: 'Nombre de concertations publiques tenues sur l’année avec compte rendu disponible ; couverture déclarée en note.',
    limites: 'Les sessions du conseil (obs_governance.council_sessions_held) ne sont pas des concertations.', source_visee: 'PV et comptes rendus', periodicity: 'Annuelle' },
  { code: 'IND-12', label: 'Équipements de proximité fonctionnels', theme: 'services', unit: 'équipements', mode: 'saisi', aggregation: 'sum', borne_min: 0,
    formule: 'Nombre d’équipements de proximité au statut fonctionnel connu ; écoles et structures de santé détaillées en note.',
    limites: 'Un décompte ne renseigne pas sur la qualité du service.', source_visee: 'Sources sectorielles et ADL', periodicity: 'Selon les inventaires sectoriels' },
]

const DESCRIPTIFS = ['label', 'theme', 'unit', 'mode', 'aggregation', 'value_type', 'categories', 'formule', 'limites',
  'source_visee', 'periodicity', 'borne_min', 'seuil_alerte']

async function main() {
  const o = options()
  const config = configDirectus({ cible: 'ATELIER' })
  const client = new Directus(config, 'atelier')
  console.log(`Cible : ${config.url} (${o.update ? 'ÉCRITURE' : 'simulation'})`)
  const existants = new Map((await client.lireTout('atelier_indicateurs', ['id', 'code', 'etat', ...DESCRIPTIFS])).map((i) => [i.code, i]))
  for (const ind of CATALOGUE) {
    const voulu = Object.fromEntries(DESCRIPTIFS.map((k) => [k, ind[k] ?? (k === 'value_type' ? 'number' : null)]))
    const ex = existants.get(ind.code)
    if (!ex) {
      console.log(`  ${ind.code} ${ind.label} : à créer (${ind.mode})`)
      if (o.update) await client.creer('atelier_indicateurs', [{ code: ind.code, etat: 'brouillon', ...voulu }])
      continue
    }
    const diff = DESCRIPTIFS.filter((k) => JSON.stringify(ex[k] ?? null) !== JSON.stringify(voulu[k]) && !(typeof voulu[k] === 'number' && Number(ex[k]) === voulu[k]))
    console.log(`  ${ind.code} ${ind.label} : ${diff.length ? `à mettre à jour (${diff.join(', ')})` : 'à jour'} – ${ex.etat}`)
    if (diff.length && o.update) await client.modifier('atelier_indicateurs', ex.id, Object.fromEntries(diff.map((k) => [k, voulu[k]])))
  }
  if (!o.update) console.log("\nSimulation : rien n'a été écrit. Relancer avec --update.")
  else console.log('\nCatalogue à jour. Un validateur passe les indicateurs en « Validé » avant tout envoi.')
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
