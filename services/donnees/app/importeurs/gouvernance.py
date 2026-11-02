"""Lecture des classeurs régionaux de gouvernance locale (« Synthese_Reg_<Région>.xlsx »).

Gabarit ARD (≈ 174 lignes), deux dispositions comme pour les finances :
  - une feuille par collectivité : années en colonnes, indicateurs en lignes (colonne C) ;
  - une feuille par année (« KOLDA GL 2023 ») : collectivités en colonnes.
La feuille par collectivité fait foi ; la feuille annuelle ne complète que ce qui manque.

Une ligne obs_governance par collectivité et par année :
  - council_sessions_held  <- « Nbre sessions tenues par an » ;
  - extra_indicators       <- toutes les autres valeurs de base (effectifs, élus, état civil,
                              fonds transférés, masse salariale), sous des clés stables.
Seules les valeurs de base sont gardées : pourcentages, taux, rapports et totaux se
recalculent à la lecture. Les totaux du fichier servent de contrôle.

Ne sont pas lus : « Information générale », les listes nominatives (conseillers, personnel :
données personnelles) et les recettes / dépenses budgétaires, qui relèvent du thème finances.
"""
from __future__ import annotations

import re
from collections import defaultdict
from dataclasses import dataclass

from .commun import Rattacheur, Resolveur, Resultat, lire_classeur, lire_montant, nombre_propre, norm_libre, renvois_vides, slug

# Groupes d'indicateurs : (groupe, libellé, [(clé, motif du sous-indicateur, motif du contexte ou None)],
# motif de la ligne « total » du fichier, utilisée comme contrôle et non stockée).
# Les motifs portent sur le libellé normalisé (norm_libre) de la colonne C ; le contexte sur la
# colonne B (indicateur), reportée vers le bas tant qu'elle est vide.
GROUPES = [
    ("staff_gender", "personnel par sexe", [
        ("staff_men", r"^effectif personnel hommes$", None),
        ("staff_women", r"^effectif personnel femmes$", None)], r"^total personnel hommes et femmes$"),
    ("staff_age", "personnel par âge", [
        ("staff_age_under35", r"^nbre personnel de 35 ans$", None),
        ("staff_age_35_50", r"^nbre personnel 35 a 50 ans$", None),
        ("staff_age_over50", r"^nbre personnel de 50 ans$", None)], r"^total personnel age$"),
    ("staff_education", "personnel par niveau d'étude", [
        ("staff_edu_cfee", r"^nbre personnel niveau cfee$", None),
        ("staff_edu_bfem", r"^nbre personnel niveau bfem$", None),
        ("staff_edu_bac", r"^nbre personnel niveau bac$", None),
        ("staff_edu_licence", r"^nbre personnel niveau licence$", None),
        ("staff_edu_master", r"^nbre personnel niveau master$", None),
        ("staff_edu_doctorate", r"^nbre personnel niveau doctorat$", None),
        ("staff_edu_other", r"^nombre personnel autres niveaux", None)], r"^total personnel niveau etude$"),
    ("staff_contract", "personnel par contrat", [
        ("staff_cdi", r"^nombre d agents ayant un cdi$", None),
        ("staff_cdd", r"^nombre d agents ayant un cdd$", None),
        ("staff_temporary", r"^nombre d agents temporaires$", None),
        ("staff_contract_other", r"^nombre d agents ayant d autres types", None)], r"^total personnel par type de contrats$"),
    ("staff_experience", "personnel par expérience", [
        ("staff_exp_under5", r"^nombre personnel ayant une experience de 5 ?ans$", None),
        ("staff_exp_5_10", r"^nombre personnel ayant une experience de 5 a 10 ans$", None),
        ("staff_exp_11_15", r"^nombre personnel ayant une experience (de )?11 a 15 ans$", None),
        ("staff_exp_16_20", r"^nombre personnel ayant une experience (de )?16 a 20 ans$", None),
        ("staff_exp_over20", r"^nombre personnel ayant une experience de plus de 20 ans$", None)],
     r"^total personnel par duree d experience$"),
    ("councillors", "conseillers", [("councillors_total", r"^nombre total de conseillers$", None)], None),
    ("elected_gender", "élus par sexe", [
        ("elected_men", r"^nombre elus hommes$", None),
        ("elected_women", r"^nombre elus femmes$", None)], r"^total hommes et femmes$"),
    ("bureau", "bureau du conseil", [
        ("bureau_women", r"^nombre de femmes$", None),
        ("bureau_members", r"^nombre total d elus$", None)], None),
    ("elected_age", "élus par âge", [
        ("elected_age_under35", r"^nombre elus moins de 35 ans$", None),
        ("elected_age_35_50", r"^nombre elus 35 a 50 ans$", None),
        ("elected_age_over50", r"^nombre elus plus de 50 ans$", None)], r"^total age$"),
    ("elected_education", "élus par niveau d'étude", [
        ("elected_edu_none", r"^nombre d elus n ayant aucun niveau", None),
        ("elected_edu_primary", r"^n\w*bre elus ayant le niveau elementaire$", None),
        ("elected_edu_middle", r"^n\w*bre elus ayant le niveau moyen$", None),
        ("elected_edu_secondary", r"^n\w*bre elus ayant le niveau secondaire$", None),
        ("elected_edu_higher", r"^n\w*bre elus ayant le niveau superieur$", None),
        ("elected_edu_other", r"^nombre elus ayant d autres niveaux", None)], r"^total elus ayant le niveau d etude$"),
    ("elected_mandates", "élus par nombre de mandats", [
        ("elected_mandates_1", r"^nombre elus ayant 1 mandat$", None),
        ("elected_mandates_2", r"^nombre elus ayant 2 manda[nt]+s?$", None),
        ("elected_mandates_3plus", r"^nombre elus ayant 3 manda[nt]+s?", None)], r"^total elus ayant mandats$"),
    ("elected_profession", "élus par catégorie professionnelle", [
        ("elected_prof_civil_servants", r"^fonctionnaires non enseignants$", r"^nombre elus par categorie"),
        ("elected_prof_teachers", r"^e[sn]+eignants", r"^nombre elus par categorie"),
        ("elected_prof_traders", r"^commercants", r"^nombre elus par categorie"),
        ("elected_prof_farmers", r"^agriculteurs", r"^nombre elus par categorie"),
        ("elected_prof_artisans", r"^artisa\w*", r"^nombre elus par categorie"),
        ("elected_prof_housewives", r"^menageres$", r"^nombre elus par categorie"),
        ("elected_prof_other", r"^autres?\b", r"^nombre elus par categorie")], r"^total categorie professionnelle$"),
    ("council", "fonctionnement du conseil", [
        ("council_sessions_held", r"^nbre sessions tenues par an$", None),
        ("committee_meetings", r"^nombre (de )?reunions tenues par commission", None),
        ("deliberations_submitted", r"^nombre de deliberations soumises", None),
        ("deliberations_rejected", r"^nombre de deliberations rejetees", None)], None),
    ("transfers", "fonds transférés", [
        ("fdd_amount", r"^montant fdd$", None),
        ("fect_amount", r"^montant fect", None)], r"^montant total fdd"),
    ("costs", "charges", [
        ("payroll", r"^masse salariale$", None),
        ("admin_services_cost", r"^cout des services administratifs et techniques$", None)], None),
]
# Indicateurs d'état civil : numérateur et dénominateur, repérés par le contexte (colonne B).
RATIOS = [
    ("civil_sites_registers", r"^pourcentage de sites d etat civil"),
    ("civil_centres_agent", r"^pourcentage de centres d etat civil"),
    ("localities_within_5km", r"^pourcentage de quartiers"),
    ("children_declared", r"^pourcentage d enfants de (0 )?12 mois declares"),
    ("children_registered", r"^pourcentage d enfants enregistres"),
    ("children_certificates", r"^pourcentage d enfants de (0 )?12 mois dont les actes"),
]
MONTANTS = {"fdd_amount", "fect_amount", "payroll", "admin_services_cost"}
# Lignes dérivées (recalculées) ou relevant d'un autre thème : ignorées sans anomalie.
DERIVEES = re.compile(r"^(pourcentage|taux|rapport|profil|total|montant total|masse salariale recettes|cout des services administratifs et techniques recettes)")
AUTRE_THEME = re.compile(r"^(recettes|depenses) ")
FEUILLES_IGNOREES = {"information generale", "finance locale budget ct", "liste des conseillers", "liste personnel", "sommaire"}
SANS_TOTAL_COMPARABLE = {"elected_profession"}   # un élu peut cumuler plusieurs catégories

# Index : clé -> (groupe, motif, contexte)
CLES = [(cle, groupe, re.compile(motif), re.compile(ctx) if ctx else None)
        for groupe, _, cles, _ in GROUPES for cle, motif, ctx in cles]
TOTAUX = [(groupe, re.compile(total)) for groupe, _, _, total in GROUPES if total]
LIBELLES_GROUPES = {groupe: libelle for groupe, libelle, _, _ in GROUPES}
PARTIES = {groupe: [c for c, _, _ in cles] for groupe, _, cles, _ in GROUPES}


@dataclass
class Ligne:
    entity: int
    year: int
    edition: str
    valeurs: dict
    totaux: dict          # totaux du fichier, pour contrôle
    feuille: str
    ligne_source: int | None = None

    @property
    def uk(self) -> str:
        return f"{self.entity}|{self.year}|{slug(self.edition)}"

    def donnees(self) -> dict:
        """Champs écrits dans atelier_lignes_gouvernance (mêmes noms que obs_governance). Les champs
        saisis à la main (sessions requises, date de vote du budget, compte administratif) ne
        sont pas touchés par l'import."""
        extra = {k: v for k, v in sorted(self.valeurs.items()) if k != "council_sessions_held"}
        return {"entity": self.entity, "year": self.year,
                "council_sessions_held": self.valeurs.get("council_sessions_held"),
                "extra_indicators": extra or None}


def _cle(libelle: str, contexte: str) -> tuple[str | None, str | None]:
    """(clé de valeur, groupe de total) d'une ligne du gabarit ; (None, None) si non reconnue."""
    for cle, _, motif, ctx in CLES:
        if motif.search(libelle) and (ctx is None or ctx.search(contexte)):
            return cle, None
    for bloc, ctx in RATIOS:
        if re.search(ctx, contexte):
            if libelle.startswith(("numerateur", "numeroteur")):
                return f"{bloc}_num", None
            if libelle.startswith("denominateur"):
                return f"{bloc}_den", None
    for groupe, motif in TOTAUX:
        if motif.search(libelle):
            return None, groupe
    return None, None


def _annees(lignes, maxi=4) -> tuple[int, dict[int, int]] | None:
    for i, r in enumerate(lignes[:maxi]):
        cols = {int(c): j for j, c in enumerate(r) if isinstance(c, (int, float)) and 2010 < c < 2040}
        if cols:
            return i, cols
    return None


def lire(contenu: bytes, region_id: int, resolveur: Resolveur, edition: str | None = None, **_) -> Resultat:
    if not edition:
        raise ValueError("source_edition requise : elle entre dans la clé des lignes de gouvernance.")
    classeur = lire_classeur(contenu, max_lignes=250)
    # Zéros des feuilles annuelles qui ne font que recopier une case vide : non renseignés
    vides = renvois_vides(contenu, lambda t: bool(re.search(r"(20\d\d)\s*$", t.strip())) and " gl" in f" {norm_libre(t)}")
    renvois_ignores: dict[str, int] = defaultdict(int)
    res = Resultat()
    rattacher = Rattacheur(res, resolveur, region_id)
    inconnus: dict[str, list] = {}
    divergences: dict[tuple, list] = defaultdict(list)
    par_feuille: dict[tuple, int] = defaultdict(int)

    def valeur(v, cle, feuille, numero, uk):
        m = lire_montant(v)
        if m.anomalie and m.anomalie[1] in ("NON_RENSEIGNE", "MONTANT_TEXTE"):
            par_feuille[(m.anomalie[1], feuille)] += 1          # regroupées par feuille
        elif m.anomalie:
            g, code, msg = m.anomalie
            # Un total du fichier ne sert qu'au contrôle (il n'est pas stocké) : son défaut n'est qu'une alerte.
            if cle.startswith("total "):
                g = "alerte"
            res.anomalie(g, code, f"{cle} : {msg}", feuille, numero, uk)
            return None
        if m.valeur is None:
            return None
        if m.valeur < 0:
            res.anomalie("bloquante", "VALEUR_NEGATIVE", f"{cle} : valeur négative ({m.valeur}).", feuille, numero, uk)
            return None
        if cle not in MONTANTS and not float(m.valeur).is_integer():
            res.anomalie("alerte", "VALEUR_NON_ENTIERE", f"{cle} : effectif non entier ({m.valeur}) — pourcentage saisi à la place d'un nombre ?",
                         feuille, numero, uk)
        return nombre_propre(m.valeur)

    def lire_lignes(lignes, depart, colonnes, feuille):
        """colonnes : {(entite, annee): indice de colonne}. Renvoie {(entite, annee): (valeurs, totaux)}."""
        lu = defaultdict(lambda: ({}, {}))
        contexte = ""
        for numero, r in enumerate(lignes[depart:], start=depart + 1):
            if len(r) > 1 and r[1] is not None and str(r[1]).strip():
                contexte = norm_libre(r[1])
            if len(r) < 3 or r[2] is None or not str(r[2]).strip():
                continue
            brut = str(r[2]).strip()
            libelle = norm_libre(brut)
            cle, groupe = _cle(libelle, contexte)
            if cle is None and groupe is None:
                if not (brut.startswith("%") or DERIVEES.search(libelle) or AUTRE_THEME.search(libelle)):
                    inconnus.setdefault(brut, []).append(f"{feuille} l.{numero}")
                continue
            for (entite, an), col in colonnes.items():
                uk = f"{entite}|{an}|{slug(edition)}"
                if (feuille, numero - 1, col) in vides:
                    renvois_ignores[feuille] += 1
                    continue
                v = valeur(r[col] if col < len(r) else None, cle or f"total {groupe}", feuille, numero, uk)
                if v is None:
                    continue
                valeurs, totaux = lu[(entite, an)]
                if cle:
                    valeurs.setdefault(cle, v)
                else:
                    totaux.setdefault(groupe, (v, numero))
        return lu

    def ajouter(entite, an, valeurs, totaux, feuille):
        if not valeurs:
            return
        ligne = Ligne(entite, an, edition, valeurs, totaux, feuille)
        ex = res.lignes.get(ligne.uk)
        if ex is None:
            res.lignes[ligne.uk] = ligne
            return
        ecarts = [(k, ex.valeurs.get(k), v) for k, v in valeurs.items() if k in ex.valeurs and ex.valeurs[k] != v]
        if ecarts:
            divergences[(entite, an, ex.feuille, feuille)] += ecarts
        for k, v in valeurs.items():          # la feuille par collectivité fait foi ; on complète
            ex.valeurs.setdefault(k, v)

    annuelles = []
    for nom, lignes in classeur:
        n = norm_libre(nom)
        if n in FEUILLES_IGNOREES or n.startswith("liste "):
            continue
        if not lignes or not any(any(c is not None for c in r) for r in lignes):
            continue
        annee = re.search(r"(20\d\d)\s*$", nom.strip())
        if annee and " gl" in f" {n}":
            annuelles.append((nom.strip(), int(annee.group(1)), lignes))
            continue
        trouve = _annees(lignes)
        if not trouve or len(lignes) < 100:
            res.feuilles.append({"feuille": nom.strip(), "statut": "ignorée (disposition non reconnue)"})
            continue
        if "(2)" in nom:
            res.anomalie("alerte", "FEUILLE_EN_DOUBLE", f"Feuille « {nom.strip()} » : copie d'une autre feuille, ignorée.", nom.strip())
            continue
        entete, annees = trouve
        entite = rattacher(nom, nom.strip())
        if entite is None:
            res.feuilles.append({"feuille": nom.strip(), "statut": "non rattachée"})
            continue
        lu = lire_lignes(lignes, entete + 1, {(entite, an): col for an, col in annees.items()}, nom.strip())
        for (e, an), (valeurs, totaux) in lu.items():
            ajouter(e, an, valeurs, totaux, nom.strip())
        res.feuilles.append({"feuille": nom.strip(), "statut": "lue", "entite": entite, "annees": len(lu)})

    for nom, an, lignes in annuelles:
        entete = next((i for i, r in enumerate(lignes[:4]) if len(r) > 3 and isinstance(r[3], str) and r[3].strip()
                       and norm_libre(r[3]) not in ("mise a jour",)), None)
        if entete is None:
            res.feuilles.append({"feuille": nom, "statut": "ignorée (en-tête des collectivités introuvable)"})
            continue
        colonnes = {}
        for col, libelle in enumerate(lignes[entete]):
            if col < 3 or not isinstance(libelle, str) or not libelle.strip() or "total" in norm_libre(libelle):
                continue
            entite = rattacher(libelle, f"{nom} › {libelle.strip()}")
            if entite is not None:
                colonnes[(entite, an)] = col
        lu = lire_lignes(lignes, entete + 1, colonnes, nom)
        for (e, a), (valeurs, totaux) in lu.items():
            ajouter(e, a, valeurs, totaux, nom)
        res.feuilles.append({"feuille": nom, "statut": "lue", "colonnes": len(colonnes), "avec_valeurs": len(lu),
                             "renvois_vides_ignores": renvois_ignores.get(nom, 0)})

    rattacher.conclure()
    for (entite, an, gardee, ecartee), ecarts in divergences.items():
        nom = resolveur.entites[entite]["name_current"]
        exemples = "; ".join(f"{k} : {a} / {b}" for k, a, b in ecarts[:4])
        res.anomalie("alerte", "DIVERGENCE_SOURCES",
                     f"{nom}, {an} : {len(ecarts)} valeurs diffèrent entre « {gardee} » (retenue) et « {ecartee} ». "
                     f"Exemples (retenue / écartée) : {exemples}.", ecartee, None, f"{entite}|{an}|{slug(edition)}")
    for (code, feuille), n in par_feuille.items():
        if code == "NON_RENSEIGNE":
            res.anomalie("alerte", "VALEURS_NON_RENSEIGNEES",
                         f"{n} cellules marquées « ND », « NI », « en cours »… : laissées vides.", feuille)
        else:
            res.anomalie("alerte", "MONTANTS_EN_TEXTE", f"{n} valeurs saisies en texte (« 9 716 500 », « O »…), lues comme des nombres.", feuille)
    for brut, ou in inconnus.items():
        res.anomalie("alerte", "LIBELLE_NON_RECONNU",
                     f"« {brut[:120]} » n'est pas un indicateur connu du gabarit : valeur non importée "
                     f"({len(ou)} occurrence(s), ex. {ou[0]}). Gabarit modifié ?", ou[0].split(" l.")[0])
    if not res.lignes:
        res.anomalie("bloquante", "FICHIER_SANS_VALEUR", "Aucune valeur lue : gabarit vide ou disposition non reconnue.")
    controler(res)
    return res


def controler(res: Resultat) -> None:
    """Contrôles de cohérence par collectivité et par année."""
    for l in res.lignes.values():
        v = l.valeurs
        sommes = {g: sum(v[c] for c in parties if c in v) for g, parties in PARTIES.items() if any(c in v for c in parties)}
        # 1. total du fichier ≠ somme des sous-indicateurs
        ecarts = [f"{LIBELLES_GROUPES[g]} : total {t} ≠ somme {sommes[g]}" for g, (t, _) in l.totaux.items()
                  if g in sommes and t != sommes[g] and not (t == 0 and sommes[g] == 0)]
        if ecarts:
            res.anomalie("alerte", "TOTAL_INCOHERENT", f"{l.year} : " + " ; ".join(ecarts) + ".", l.feuille, None, l.uk)
        # 2. un même effectif ventilé de plusieurs façons doit donner le même total
        for libelle, groupes in (("personnel", ["staff_gender", "staff_age", "staff_education", "staff_contract", "staff_experience"]),
                                 ("élus", ["councillors", "elected_gender", "elected_age", "elected_education", "elected_mandates"])):
            vus = {LIBELLES_GROUPES[g]: sommes[g] for g in groupes if sommes.get(g)}
            if len(set(vus.values())) > 1:
                res.anomalie("alerte", "EFFECTIFS_INCOHERENTS",
                             f"{l.year}, {libelle} : le total varie selon la ventilation ("
                             + ", ".join(f"{k} {n}" for k, n in vus.items()) + ").", l.feuille, None, l.uk)
        # 3. numérateur > dénominateur (état civil) : une anomalie par ligne, blocs listés
        depasses = [f"{bloc} {v[f'{bloc}_num']}/{v[f'{bloc}_den']}" for bloc, _ in RATIOS
                    if v.get(f"{bloc}_num") is not None and v.get(f"{bloc}_den") is not None and v[f"{bloc}_num"] > v[f"{bloc}_den"]]
        if depasses:
            res.anomalie("alerte", "NUMERATEUR_SUP_DENOMINATEUR",
                         f"{l.year}, état civil : numérateur supérieur au dénominateur ({', '.join(depasses)}) — "
                         "numérateur et dénominateur inversés ?", l.feuille, None, l.uk)
        if v.get("deliberations_rejected", 0) > v.get("deliberations_submitted", float("inf")):
            res.anomalie("alerte", "DELIBERATIONS_INCOHERENTES",
                         f"{l.year} : plus de délibérations rejetées ({v['deliberations_rejected']}) que soumises "
                         f"({v['deliberations_submitted']}).", l.feuille, None, l.uk)
        if v.get("bureau_women", 0) > v.get("bureau_members", float("inf")):
            res.anomalie("alerte", "BUREAU_INCOHERENT",
                         f"{l.year} : {v['bureau_women']} femmes pour {v['bureau_members']} membres du bureau.", l.feuille, None, l.uk)
