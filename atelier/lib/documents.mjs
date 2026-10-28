/**
 * Catalogue des documents de l'Observatoire (contenus_documents) : outils communs aux scripts
 * 06-charger-regions et 07-documents.
 */
import { readFileSync } from 'node:fs'

export const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
export const slug = (s) => norm(s).replace(/ /g, '-').slice(0, 90)

/** Métadonnées du catalogue du POC, retrouvées par nom de fichier (rapports et études de « Tonux ONDDL »). */
export const CATALOGUE_POC = [
  { t: 'Processus et mécanismes de mise en œuvre de l’ONDDL – Rapport général', p: 'MCTDAT / ADL – Direction des systèmes d’information et de l’Observatoire', y: 2021, ty: 'Rapport', th: 'Gouvernance', z: 'National', pg: 85, f: 'Rapport général processus- mécanismes-ONDDL 2021.pdf' },
  { t: 'Présentation ONDDL – coordination MCTDAT (résultats, livrables, perspectives)', p: 'ADL – DSIO', y: 2021, ty: 'Présentation', th: 'Gouvernance', z: 'National', pg: 72, f: 'Présentation ONDDL_ coordination MCTDAT Ocotbre.pdf' },
  { t: 'Rapport thématique 1 – Profil administratif et démographique, Pôle Casamance', p: 'ONDDL / ADL', ty: 'Rapport', th: 'Démographie', z: 'Pôle Casamance', f: 'Rapport Thématique 1  Profil administratif et démographique_Pôle Casamance.pdf' },
  { t: 'Rapport thématique 2 – Chiffres clés de l’information financière et budgétaire', p: 'ONDDL / ADL', ty: 'Rapport', th: 'Finances locales', z: 'Pôle Casamance', f: "Rapport Thématique 2 chiffres clés de l'information financière et budgétaire.pdf" },
  { t: 'Rapport thématique 3 – Chiffres clés des compétences transférées aux CT', p: 'ONDDL / ADL', ty: 'Rapport', th: 'Compétences transférées', z: 'Pôle Casamance', f: 'Rapport Thématique 3 Chiffres clés des compétences transférées aux CT.pdf' },
  { t: 'Rapport thématique 4 – Suivi des services sociaux de base (4SB)', p: 'ONDDL / ADL avec UNICEF', ty: 'Rapport', th: 'Services sociaux de base', z: 'Pôle Casamance', f: 'Rapport thématique 4  Suivi service sociaux de base 4SB UNICEF.pdf' },
  { t: 'Cartographie des interventions dans les collectivités locales – Rapport final', p: 'Non précisé', y: 2015, ty: 'Rapport', th: 'Décentralisation', z: 'National', f: 'CARTO DES INTERVENTIONS DANS LES COLLECTIVITEES LOCALES RAPPORT FINAL_Décembre 2015.pdf' },
  { t: 'Acte III de la décentralisation : une réforme des questions', p: 'Non précisé', ty: 'Analyse', th: 'Décentralisation', z: 'National', f: 'Acte III de la décentralisation Une réforme des questions.pdf' },
  { t: 'Rapport d’activités 2021', p: 'OFNAC', y: 2021, ty: 'Rapport', th: 'Transparence', z: 'National', pg: 100, f: 'Rapport OFNAC 2021.pdf' },
  { t: 'Enquête régionale intégrée sur l’emploi et le secteur informel (ERI-ESI)', p: 'ANSD', y: 2019, ty: 'Enquête', th: 'Économie', z: 'National', pg: 77, f: 'enquéte régionale intégrée sur lemploi et le secteur informel.pdf' },
  { t: 'Analyse des potentialités de création d’emplois verts – Kolda, Matam, Saint-Louis', p: 'BIT (partenariat BIT / PNUD / ENDA)', y: 2011, ty: 'Étude', th: 'Économie', z: 'Kolda, Matam, Saint-Louis', pg: 37, f: 'analyse des potentialités de creation demplois verts dans la region de kolda matam et saint louis.pdf' },
  { t: 'Rapport de plaidoyer – thématiques prioritaires régionales des ANE, région de Kolda', p: 'Programme d’appui aux acteurs non étatiques (UE)', y: 2009, ty: 'Rapport', th: 'Société civile', z: 'Kolda', pg: 23, f: 'rapport de plaidoyer sur letude des thematiques prioritaires regionales des anes de la region de kolda.pdf' },
  { t: 'Répertoire des structures privées de santé', p: 'Non précisé', y: 2019, ty: 'Répertoire', th: 'Santé', z: 'National', pg: 92, f: 'repertoire structures privees en santé.pdf' },
  { t: 'Éléments de réponse au questionnaire du Comité consultatif du CDH sur le gouvernement local et les droits de l’homme', p: 'République du Sénégal', y: 2014, ty: 'Contribution', th: 'Droits humains', z: 'National', pg: 10, f: 'element de reponse de la republique du senegal au questionnaire du comité consultatif du conseil des droits de lhomme sur le gouvernement local et les droits de lhomme.pdf' },
  { t: 'Contribution sur l’élimination des mariages précoces et forcés', p: 'Ministère de la Femme, de la Famille et de l’Enfance', y: 2016, ty: 'Contribution', th: 'Protection de l’enfant', z: 'National', pg: 6, f: 'contribution sur les progrés accomplis en matirère délimination des mariages précoces et des mariages forcés.pdf' },
  { t: 'Programme de développement intégré de Fatick : une dynamique d’animation du territoire', p: 'Revue Dynamiques paysannes', y: 2013, ty: 'Article', th: 'Développement local', z: 'Fatick', pg: 16, f: 'Dynamique paysannes de développemnent intégré de fatick' },
  { t: 'Référentiel des collectivités territoriales', p: 'ADL / MCTDAT', y: 2024, ty: 'Jeu de données', th: 'Référentiel', z: 'National', f: 'Organisatio des CT du Sénégal.xlsx' },
  { t: 'Population 2013 et 2023 par commune', p: 'ANSD', y: 2023, ty: 'Jeu de données', th: 'Démographie', z: 'National', f: 'population2023-2013.xlsx' },
]
export const metaPoc = (nom) => CATALOGUE_POC.find((d) => norm(d.f) === norm(nom))

/** Synthèse régionale reconnue par son nom de fichier : { theme, region } ou null. */
export function syntheseDe(nom) {
  let m = nom.match(/^synth[eè]se[ _]+(.+?)[ _]+fl\.xlsx$/i)
  if (m) return { theme: 'finances', region: m[1] }
  m = nom.match(/^synth[eè]se[ _]+reg(?:ion)?[ _]+(.+?)\.(xlsx|xlsb)$/i)
  if (m) return { theme: 'gouvernance', region: m[1] }
  return null
}
export const LIBELLE_SYNTHESE = { finances: 'Synthèse des finances locales', gouvernance: 'Synthèse de la gouvernance locale' }
export const slugSynthese = (theme, region) => `synthese-${theme}-${slug(region)}`

export async function televerser(atelier, chemin, nom, titre) {
  const form = new FormData()
  if (titre) form.append('title', titre)
  form.append('file', new Blob([readFileSync(chemin)]), nom)
  const r = await fetch(`${atelier.url}/files`, { method: 'POST', headers: { Authorization: `Bearer ${atelier.token}` }, body: form })
  if (!r.ok) throw new Error(`téléversement de ${nom} → ${r.status} ${(await r.text()).slice(0, 300)}`)
  return (await r.json()).data.id
}

/** Document du catalogue retrouvé par son slug, sinon créé (fichier joint). Renvoie { id, cree }. */
export async function assurerDocument(atelier, doc, fichier = null) {
  const [ex] = await atelier.requete(`/items/contenus_documents?limit=1&fields=id,etat,fichier&filter[slug][_eq]=${encodeURIComponent(doc.slug)}`)
  if (ex) {
    if (!ex.fichier && fichier) await atelier.requete(`/items/contenus_documents/${ex.id}`, { method: 'PATCH', body: JSON.stringify({ fichier: await televerser(atelier, fichier.chemin, fichier.nom, doc.titre) }) })
    if (doc.etat === 'publie' && ex.etat === 'brouillon') await atelier.requete(`/items/contenus_documents/${ex.id}`, { method: 'PATCH', body: JSON.stringify({ etat: 'publie' }) })
    return { id: ex.id, cree: false }
  }
  const corps = { ...doc }
  if (fichier) corps.fichier = await televerser(atelier, fichier.chemin, fichier.nom, doc.titre)
  const cree = await atelier.requete('/items/contenus_documents', { method: 'POST', body: JSON.stringify(corps) })
  return { id: cree.id, cree: true }
}

/** Document d'une synthèse régionale (source d'un import). */
export function documentSynthese(theme, regionNom, regionId, nomFichier, etat) {
  return {
    titre: `${LIBELLE_SYNTHESE[theme]} – Région de ${regionNom}`,
    slug: slugSynthese(theme, regionNom),
    type: 'Synthèse régionale', theme: theme === 'finances' ? 'Finances locales' : 'Gouvernance',
    producteur: `ARD de ${regionNom}`,
    zone: regionNom, region: regionId, etat,
    description: `Synthèse régionale transmise par l'ARD (fichier « ${nomFichier} »), source des données ${theme === 'finances' ? 'de finances locales' : 'de gouvernance'} de l'Observatoire.`,
  }
}
