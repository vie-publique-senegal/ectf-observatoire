// Outils de l'espace de gestion : utilisateur connecté, appels à l'atelier (via la passerelle
// serveur), déclenchement des flows par leur nom.
export interface Moi { id: string, nom: string, email: string, role: string | null }

export const ROLES_VALIDATION = ['Atelier – Validateur', 'Atelier – Administrateur', 'Administrator']

/** Libellé court du rôle Directus, comme dans le sélecteur de rôle du POC. */
export function libelleRole(r: string | null | undefined) {
  return ({ 'Atelier – Analyste': 'Analyste (saisie et contrôle)', 'Atelier – Validateur': 'Validateur (vérification et publication)',
    'Atelier – Administrateur': 'Administrateur', Administrator: 'Administrateur Directus' } as Record<string, string>)[r ?? ''] ?? (r || 'sans rôle')
}
/** Libellés des contrôles (codes des importeurs du service de données). */
export const CODES_ANOMALIE: Record<string, string> = {
  CT_INCONNUE: 'Territoire inconnu du référentiel', CT_AMBIGUE: 'Territoire ambigu', RAPPROCHEMENT_APPROCHE: 'Nom rapproché par approximation',
  COLLECTIVITE_MANQUANTE: 'Collectivité manquante', HORS_REGION: 'Collectivité hors de la région', IDENTIFIANT_INCONNU: 'Identifiant inconnu',
  VALEUR_ILLISIBLE: 'Valeur non numérique', ERREUR_FORMULE: 'Erreur de formule', DATE_ILLISIBLE: 'Date illisible', ANNEE_INVALIDE: 'Année invalide',
  MONTANT_TEXTE: 'Montant saisi en texte', MONTANTS_EN_TEXTE: 'Montants saisis en texte', MONTANT_NEGATIF: 'Montant négatif', VALEUR_NEGATIVE: 'Valeur négative',
  VALEURS_NON_RENSEIGNEES: 'Valeurs non renseignées (ND, NC…)', VALEUR_MANQUANTE: 'Valeur manquante', VALEUR_NON_ENTIERE: 'Effectif non entier',
  TOTAL_INCOHERENT: 'Total = somme des détails', ECART_ANORMAL: 'Écart anormal entre exercices', REALISE_SUP_PREVU: 'Réalisé supérieur au prévu', EFFECTIFS_INCOHERENTS: 'Effectifs incohérents',
  NUMERATEUR_SUP_DENOMINATEUR: 'Numérateur supérieur au dénominateur', DELIBERATIONS_INCOHERENTES: 'Délibérations incohérentes', BUREAU_INCOHERENT: 'Bureau incohérent',
  DIVERGENCE_SOURCES: 'Deux feuilles divergent', FEUILLE_EN_DOUBLE: 'Feuille en double', LIBELLE_NON_RECONNU: 'Libellé non reconnu',
  LIGNE_ARRETEE_MODIFIEE: 'Ligne déjà validée modifiée dans le fichier', DOUBLON: 'Doublon (territoire, indicateur, période)',
  INDICATEUR_INCONNU: 'Indicateur inconnu', INDICATEUR_DE_REFERENCE: 'Indicateur calculé (pas de saisie)', MODALITE_INCONNUE: 'Modalité inconnue',
  PREUVE_MANQUANTE: 'Preuve manquante', VALEUR_HORS_BORNES: 'Valeur hors bornes', VALEUR_ELEVEE: 'Valeur élevée à vérifier',
  FICHIER_SANS_MONTANT: 'Fichier sans montant', FICHIER_SANS_VALEUR: 'Fichier sans valeur'
}
export const libelleCode = (c: string) => CODES_ANOMALIE[c] ?? c

export const STATUTS_SIGNALEMENT: Record<string, { libelle: string, badge: string }> = {
  recu: { libelle: 'Reçu', badge: 'b-a_verifier' }, pris_en_charge: { libelle: 'Pris en charge', badge: 'b-a_verifier' },
  verification: { libelle: 'En vérification producteur', badge: 'b-a_verifier' }, corrige: { libelle: 'Corrigé', badge: 'b-corrigee' },
  non_retenu: { libelle: 'Non retenu', badge: 'b-absente' }
}

export const THEMES: Record<string, { collection: string, libelle: string }> = {
  finances: { collection: 'atelier_lignes_finances', libelle: 'Finances' },
  gouvernance: { collection: 'atelier_lignes_gouvernance', libelle: 'Gouvernance' },
  indicateurs: { collection: 'atelier_lignes_valeurs', libelle: 'Indicateurs' }
}
export const ETATS: Record<string, { libelle: string, badge: string }> = {
  brouillon: { libelle: 'Brouillon', badge: 'b-absente' },
  a_valider: { libelle: 'À valider', badge: 'b-a_verifier' },
  valide: { libelle: 'Validé', badge: 'b-validee' },
  rejete: { libelle: 'Rejeté', badge: 'b-danger' }
}
export const STATUTS_IMPORT: Record<string, { libelle: string, badge: string }> = {
  depose: { libelle: 'Déposé', badge: 'b-absente' },
  en_traitement: { libelle: 'En traitement', badge: 'b-corrigee' },
  controle: { libelle: 'Contrôlé', badge: 'b-controlee' },
  erreur: { libelle: 'Erreur de lecture', badge: 'b-danger' },
  envoye: { libelle: 'Envoyé à vie-publique', badge: 'b-validee' }
}
export const STATUTS_ENVOI: Record<string, { libelle: string, badge: string }> = {
  en_cours: { libelle: 'En cours', badge: 'b-corrigee' }, ok: { libelle: 'Réussi', badge: 'b-validee' },
  partiel: { libelle: 'Partiel', badge: 'b-a_verifier' }, echec: { libelle: 'Échec', badge: 'b-danger' }
}

export function useMoi() {
  return useState<Moi | null>('gestion-moi', () => null)
}

export function useGestion() {
  const moi = useMoi()
  const peutValider = computed(() => ROLES_VALIDATION.includes(moi.value?.role ?? ''))

  async function api<T = any>(chemin: string, opts: { method?: 'GET' | 'POST' | 'PATCH', query?: Record<string, any>, body?: any } = {}): Promise<T> {
    try {
      const r = await $fetch<{ data: T }>(`/api/gestion/directus/${chemin}`, opts as any)
      return (r as any)?.data as T
    } catch (e: any) {
      if (e?.statusCode === 401 || e?.response?.status === 401) { moi.value = null; await navigateTo('/gestion/connexion') }
      const msg = e?.data?.errors?.[0]?.message ?? e?.data?.statusMessage ?? e?.statusMessage ?? e?.message
      throw new Error(msg)
    }
  }

  /** Lit une collection page par page (limite 500 par appel). */
  async function tout<T = any>(collection: string, query: Record<string, any>): Promise<T[]> {
    const lignes: T[] = []
    for (let page = 1; ; page++) {
      const lot = await api<T[]>(`items/${collection}`, { query: { ...query, limit: 500, page } })
      lignes.push(...lot)
      if (lot.length < 500) return lignes
    }
  }

  /** Modifie des lignes par lots de 500 (Directus : PATCH { keys, data }). */
  async function modifier(collection: string, ids: number[], data: Record<string, any>) {
    for (let i = 0; i < ids.length; i += 500) {
      await api(`items/${collection}`, { method: 'PATCH', body: { keys: ids.slice(i, i + 500), data } })
    }
  }

  let flows: { id: string, name: string }[] | null = null
  async function declencher(nom: string, collection: string, keys: (string | number)[] = []) {
    flows ??= await api<{ id: string, name: string }[]>('flows', { query: { fields: 'id,name', limit: -1 } })
    const f = flows.find((x) => x.name === nom)
    if (!f) throw new Error(`Flow « ${nom} » introuvable : lancer « make schema ».`)
    await api(`flows/trigger/${f.id}`, { method: 'POST', body: { collection, keys } })
  }

  return { moi, peutValider, api, tout, modifier, declencher }
}

/** Même forme que norm_libre / nettoyer_feuille du service de données (rattachement des libellés). */
export const normLibre = (s: string) => s.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase()
  .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/['’-]/g, ' ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
export const nettoyerLibelle = (s: string) => normLibre(s).replace(/\b(fl|gl)\b/g, ' ').trim()
  .replace(/\s*\d+$/, '').replace(/(?<=[a-z])\d+$/, '').replace(/\s+/g, ' ').trim()
