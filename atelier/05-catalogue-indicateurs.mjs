#!/usr/bin/env node
/**
 * Catalogue des indicateurs dans atelier_indicateurs : premier lot (cahier des charges, § 6), puis ratios
 * de structure IND-13 à IND-17 (étude de faisabilité ONDDL 2014, annexe 7). Chaque indicateur porte sa
 * fiche descriptive publique (question, enjeux, facteurs d'influence, grille de lecture).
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
    limites: 'Un décompte ne renseigne pas sur la qualité du service. Premier lot : écoles élémentaires + établissements moyen-secondaire + postes de santé (IND-18 + IND-19 + IND-20) ; centres de santé, hôpitaux et cases de santé non comptés.', source_visee: 'Sources sectorielles et ADL', periodicity: 'Selon les inventaires sectoriels' },
  // Équipements scolaires et sanitaires (backlog P2 n° 16) : inventaires des ARD (« DONNEES GOUVERNANCE CT »)
  { code: 'IND-18', label: 'Écoles élémentaires publiques', theme: 'services', unit: 'écoles', mode: 'saisi', aggregation: 'sum', borne_min: 0,
    formule: 'Nombre d’écoles élémentaires publiques de la collectivité, à la date de l’inventaire.',
    limites: 'Écoles privées exclues quand l’ARD les distingue ; préscolaire et daaras non comptés. Ne renseigne ni sur les effectifs ni sur l’état des bâtiments.',
    source_visee: 'Inventaires ARD ; carte scolaire de l’Éducation nationale', periodicity: 'Selon les inventaires' },
  { code: 'IND-19', label: 'Établissements moyen-secondaire', theme: 'services', unit: 'établissements', mode: 'saisi', aggregation: 'sum', borne_min: 0,
    formule: 'Nombre de collèges d’enseignement moyen (CEM) et de lycées publics de la collectivité.',
    limites: 'Un CEM et un lycée sur le même site comptent pour deux ; centres de formation professionnelle non comptés.',
    source_visee: 'Inventaires ARD ; carte scolaire de l’Éducation nationale', periodicity: 'Selon les inventaires' },
  { code: 'IND-20', label: 'Postes de santé fonctionnels', theme: 'services', unit: 'postes', mode: 'saisi', aggregation: 'sum', borne_min: 0,
    formule: 'Nombre de postes de santé publics fonctionnels de la collectivité ; centres de santé et hôpitaux détaillés en note quand l’ARD les donne.',
    limites: 'Cases de santé et structures privées non comptées. Un poste non fonctionnel déclaré comme tel est exclu.',
    source_visee: 'Inventaires ARD ; carte sanitaire du ministère de la Santé', periodicity: 'Selon les inventaires' },
  { code: 'IND-21', label: 'Habitants par poste de santé', theme: 'services', unit: 'hab./poste', mode: 'saisi', aggregation: 'ratio', borne_min: 0,
    formule: 'Population de référence RGPH-5 2023 (IND-01) / postes de santé fonctionnels (IND-20). Non calculé si aucun poste.',
    limites: 'Ne tient pas compte des centres de santé, des hôpitaux ni des postes des communes voisines. Population 2023 rapportée à un inventaire de date différente.',
    source_visee: 'ANSD et inventaires ARD', periodicity: 'Selon les inventaires' },
  // Ratios de structure budgétaire (étude de faisabilité ONDDL 2014, annexe 7), calculés sur les mêmes lignes que IND-02 à IND-08
  { code: 'IND-13', label: 'Taux d’équipement', theme: 'finances', unit: '%', mode: 'calcule', aggregation: 'ratio', borne_min: 0, seuil_alerte: 400,
    formule: 'Dépenses d’investissement exécutées / recettes réelles de fonctionnement réalisées (hors reports, chapitre 12) × 100.',
    limites: 'L’investissement d’une année dépend des projets en cours et des transferts d’équipement : une année isolée se lit avec les précédentes.',
    source_visee: 'Comptes locaux', periodicity: 'Annuelle' },
  { code: 'IND-14', label: 'Part de l’investissement dans les dépenses', theme: 'finances', unit: '%', mode: 'calcule', aggregation: 'ratio', borne_min: 0, seuil_alerte: 100,
    formule: 'Dépenses d’investissement exécutées / dépenses exécutées (fonctionnement + investissement) × 100.',
    limites: 'Stade d’exécution (engagé, mandaté, payé) non précisé dans les synthèses régionales.', source_visee: 'Comptes locaux', periodicity: 'Annuelle' },
  { code: 'IND-15', label: 'Part du fonctionnement dans les dépenses', theme: 'finances', unit: '%', mode: 'calcule', aggregation: 'ratio', borne_min: 0, seuil_alerte: 100,
    formule: 'Dépenses de fonctionnement exécutées / dépenses exécutées (fonctionnement + investissement) × 100. Complément de IND-14.',
    limites: 'Stade d’exécution (engagé, mandaté, payé) non précisé dans les synthèses régionales.', source_visee: 'Comptes locaux', periodicity: 'Annuelle' },
  { code: 'IND-16', label: 'Part du FDD dans les recettes', theme: 'finances', unit: '%', mode: 'calcule', aggregation: 'ratio', borne_min: 0, seuil_alerte: 100,
    formule: 'Fonds de dotation de la décentralisation reçu (chapitre 75) / recettes réalisées hors reports (IND-02) × 100.',
    limites: 'Montant reçu au compte administratif, qui peut différer de la notification de l’année.', source_visee: 'Comptes locaux et états de transfert', periodicity: 'Annuelle' },
  { code: 'IND-17', label: 'Part des ressources propres dans les recettes', theme: 'finances', unit: '%', mode: 'calcule', aggregation: 'ratio', borne_min: 0, seuil_alerte: 100,
    formule: 'Ressources propres réalisées (chapitres 70 à 74, IND-03) / recettes réalisées hors reports (IND-02) × 100.',
    limites: 'Nomenclature des ressources propres à faire valider (chapitres 70 à 74 retenus provisoirement). N’est pas la capacité d’autofinancement au sens de l’épargne brute.',
    source_visee: 'Comptes locaux', periodicity: 'Annuelle' },
]

// Fiche descriptive publique (étude de faisabilité ONDDL 2014, ch. II § 2). La grille de lecture
// décrit des situations, jamais un classement : l'Observatoire décrit, il ne juge pas.
const FICHES = {
  'IND-01': { axe: 'developpement_local', type_indicateur: 'contexte',
    question: 'Combien d’habitants compte la collectivité ?',
    enjeux: 'Dénominateur commun des indicateurs par habitant et repère pour comparer des collectivités de taille proche.',
    facteurs_influence: 'Croissance naturelle, migrations, changements de découpage territorial, méthode de projection entre deux recensements.',
    grille_lecture: 'Une population de recensement (2013, 2023) est un dénombrement ; une population des autres années est une projection de l’ANSD.' },
  'IND-02': { axe: 'decentralisation', type_indicateur: 'suivi',
    question: 'Combien la collectivité a-t-elle effectivement encaissé sur l’exercice ?',
    enjeux: 'Mesurer les moyens dont la collectivité a réellement disposé pour exercer ses compétences.',
    facteurs_influence: 'Rendement de la fiscalité locale, montant et calendrier des transferts de l’État, emprunts et subventions d’investissement.',
    grille_lecture: 'Montant absolu : se lit avec la population (IND-08) et la structure des recettes (IND-05, IND-17).' },
  'IND-03': { axe: 'decentralisation', type_indicateur: 'suivi',
    question: 'Quelle part de ses recettes la collectivité mobilise-t-elle elle-même ?',
    enjeux: 'Suivre l’autonomie financière, condition de la libre administration des collectivités.',
    facteurs_influence: 'Assiette fiscale (marchés, foncier, activités), qualité du recensement fiscal, effort de recouvrement.',
    grille_lecture: 'Montant absolu, à rapporter aux recettes réalisées (IND-17) pour comparer des collectivités.' },
  'IND-04': { axe: 'decentralisation', type_indicateur: 'suivi',
    question: 'Combien l’État a-t-il effectivement transféré à la collectivité ?',
    enjeux: 'Vérifier que les transferts de compétences s’accompagnent des moyens correspondants.',
    facteurs_influence: 'Montant national du FDD et du FECT, clés de répartition, délais de mise à disposition.',
    grille_lecture: 'Montant absolu ; la part des transferts dans les recettes est donnée par IND-05.' },
  'IND-05': { axe: 'decentralisation', type_indicateur: 'contexte',
    question: 'Dans quelle mesure la collectivité dépend-elle des transferts de l’État ?',
    enjeux: 'Situer la dépendance financière et son évolution.',
    facteurs_influence: 'Étroitesse de la base fiscale locale, hausse ou baisse des dotations, recettes exceptionnelles.',
    grille_lecture: 'Au-dessus de 50 %, les transferts sont la première ressource. Une part élevée décrit une base fiscale étroite, pas une gestion.' },
  'IND-06': { axe: 'decentralisation', type_indicateur: 'suivi',
    question: 'Les recettes prévues au budget ont-elles été encaissées ?',
    enjeux: 'Mesurer le réalisme des prévisions budgétaires et la mobilisation effective des recettes.',
    facteurs_influence: 'Prévisions ambitieuses ou prudentes, retards de transferts, recouvrement fiscal.',
    grille_lecture: 'Proche de 100 % : prévisions et encaissements concordent. Au-dessus de 100 % : recettes non prévues au budget. Très en dessous : prévisions non réalisées.' },
  'IND-07': { axe: 'decentralisation', type_indicateur: 'suivi',
    question: 'Les crédits votés ont-ils été dépensés ?',
    enjeux: 'Suivre la capacité d’exécution du budget, notamment des investissements.',
    facteurs_influence: 'Recettes effectivement disponibles, délais de passation des marchés, crédits reportés.',
    grille_lecture: 'Proche de 100 % : budget exécuté comme voté. Bas : crédits ouverts mais non consommés, souvent faute de recettes encaissées.' },
  'IND-08': { axe: 'developpement_local', type_indicateur: 'suivi',
    question: 'Combien la collectivité a-t-elle investi par habitant ?',
    enjeux: 'Rapporter l’effort d’équipement à la population servie.',
    facteurs_influence: 'Projets en cours, transferts d’équipement, taille de la population.',
    grille_lecture: 'Varie fortement d’une année à l’autre selon les projets : lire la série plutôt qu’une année.' },
  'IND-09': { axe: 'decentralisation', type_indicateur: 'suivi',
    question: 'Le budget de l’exercice est-il accessible au public ?',
    enjeux: 'Transparence budgétaire et redevabilité envers les habitants.',
    facteurs_influence: 'Obligations légales d’affichage, moyens de diffusion de la collectivité.',
    grille_lecture: '« Accessible » exige une preuve datée ; « Non vérifié » signifie que la vérification n’a pas encore eu lieu.' },
  'IND-10': { axe: 'decentralisation', type_indicateur: 'suivi',
    question: 'Les comptes de l’exercice sont-ils accessibles au public ?',
    enjeux: 'Permettre de comparer le budget voté et son exécution.',
    facteurs_influence: 'Adoption du compte administratif dans les délais, moyens de diffusion.',
    grille_lecture: 'Comme IND-09 : une modalité, une preuve, une date.' },
  'IND-11': { axe: 'decentralisation', type_indicateur: 'suivi',
    question: 'Combien de concertations publiques documentées la collectivité a-t-elle tenues ?',
    enjeux: 'Suivre la participation des habitants aux décisions locales.',
    facteurs_influence: 'Calendrier électoral, budget participatif, appui des partenaires.',
    grille_lecture: 'En attendant les comptes rendus, le site affiche les sessions du conseil déclarées, qui ne sont pas des concertations.' },
  'IND-12': { axe: 'developpement_local', type_indicateur: 'contexte',
    question: 'De combien d’équipements de proximité fonctionnels la collectivité dispose-t-elle ?',
    enjeux: 'Décrire l’accès des habitants aux services sociaux de base.',
    facteurs_influence: 'Investissements de l’État et des partenaires, entretien, découpage territorial.',
    grille_lecture: 'Un décompte : à rapporter à la population pour comparer des collectivités.' },
  'IND-13': { axe: 'decentralisation', type_indicateur: 'suivi',
    question: 'Quel effort d’équipement la collectivité fait-elle au regard de ses recettes courantes ?',
    enjeux: 'Mesurer l’effort d’investissement rapporté à la richesse de fonctionnement (annexe 7 de l’étude de 2014).',
    facteurs_influence: 'Projets financés par des transferts d’investissement (FECT, partenaires), emprunts, recettes de fonctionnement.',
    grille_lecture: 'Au-dessus de 100 % : l’investissement de l’année dépasse les recettes courantes, en général grâce à des financements extérieurs.' },
  'IND-14': { axe: 'decentralisation', type_indicateur: 'contexte',
    question: 'Quelle part des dépenses va à l’investissement ?',
    enjeux: 'Décrire la répartition du budget exécuté entre équipement et fonctionnement courant.',
    facteurs_influence: 'Projets de l’année, masse salariale, charges de fonctionnement obligatoires.',
    grille_lecture: 'Se lit avec IND-15 (les deux font 100 %) et avec la série des années précédentes.' },
  'IND-15': { axe: 'decentralisation', type_indicateur: 'contexte',
    question: 'Quelle part des dépenses va au fonctionnement courant ?',
    enjeux: 'Décrire le poids des charges courantes (personnel, entretien, services) dans le budget exécuté.',
    facteurs_influence: 'Effectifs, compétences exercées, niveau d’investissement de l’année.',
    grille_lecture: 'Complément de IND-14. Une part élevée peut refléter une année sans grand projet d’investissement.' },
  'IND-16': { axe: 'decentralisation', type_indicateur: 'contexte',
    question: 'Quel poids le fonds de dotation de la décentralisation a-t-il dans les recettes ?',
    enjeux: 'Suivre la contribution du FDD, destiné à compenser les charges des compétences transférées.',
    facteurs_influence: 'Montant national du FDD et sa répartition, niveau des autres recettes.',
    grille_lecture: 'Se lit avec IND-05 : le FDD est une partie des transferts, avec le FECT et les fonds de concours.' },
  'IND-18': { axe: 'developpement_local', type_indicateur: 'contexte',
    question: 'Combien d’écoles élémentaires publiques la collectivité compte-t-elle ?',
    enjeux: 'Décrire l’offre scolaire de proximité, compétence partagée avec l’État depuis l’Acte III.',
    facteurs_influence: 'Taille et dispersion des villages, investissements de l’État, des partenaires et de la collectivité.',
    grille_lecture: 'Un décompte : à rapporter à la population et à la superficie pour comparer des collectivités.' },
  'IND-19': { axe: 'developpement_local', type_indicateur: 'contexte',
    question: 'Combien de collèges et de lycées publics la collectivité compte-t-elle ?',
    enjeux: 'Décrire la poursuite d’études possible sans quitter la commune.',
    facteurs_influence: 'Statut urbain ou rural, carte scolaire nationale.',
    grille_lecture: 'Zéro décrit une commune dont les élèves rejoignent un établissement voisin.' },
  'IND-20': { axe: 'developpement_local', type_indicateur: 'contexte',
    question: 'Combien de postes de santé fonctionnels la collectivité compte-t-elle ?',
    enjeux: 'Décrire l’accès aux soins de premier niveau, compétence transférée (santé).',
    facteurs_influence: 'Carte sanitaire, personnel affecté, entretien des bâtiments.',
    grille_lecture: 'Se lit avec IND-21 : le nombre seul ne dit rien de la population desservie.' },
  'IND-21': { axe: 'developpement_local', type_indicateur: 'contexte',
    question: 'Combien d’habitants un poste de santé dessert-il en moyenne ?',
    enjeux: 'Rapporter l’offre de soins de premier niveau à la population.',
    facteurs_influence: 'Croissance démographique, ouverture de postes, présence d’un centre de santé ou d’un hôpital.',
    grille_lecture: 'Une valeur élevée décrit une forte charge par poste ; elle peut être compensée par un centre de santé indiqué en note.' },
  'IND-17': { axe: 'decentralisation', type_indicateur: 'contexte',
    question: 'Quelle part des recettes provient des ressources propres de la collectivité ?',
    enjeux: 'Situer l’autonomie financière (annexe 7 de l’étude de 2014).',
    facteurs_influence: 'Assiette et recouvrement de la fiscalité locale, niveau des transferts.',
    grille_lecture: 'Complément de la dépendance aux transferts (IND-05) ; une part faible décrit une base fiscale étroite.' },
}
for (const ind of CATALOGUE) Object.assign(ind, FICHES[ind.code] ?? {})

const DESCRIPTIFS = ['label', 'theme', 'unit', 'mode', 'aggregation', 'value_type', 'categories', 'formule', 'limites',
  'source_visee', 'periodicity', 'borne_min', 'seuil_alerte', 'axe', 'type_indicateur', 'question', 'enjeux',
  'facteurs_influence', 'grille_lecture']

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
