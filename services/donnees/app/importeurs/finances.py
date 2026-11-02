"""Lecture des classeurs régionaux de finances locales (« SYNTHESE <REGION> FL.xlsx »).

Deux dispositions coexistent dans les fichiers ARD, parfois dans le même classeur :
  - une feuille par collectivité : années en colonnes (PRÉVU / EXÉCUTÉ), chapitres en lignes ;
  - une feuille par année (« KOLDA FL 2023 ») : collectivités en colonnes (Prévision / Réalisation).
La feuille par collectivité fait foi ; la feuille annuelle ne complète que ce qui manque.

Chaque ligne de chapitre devient une ligne obs_finances : section, sens, code de nature
(numéro de chapitre, ou TOTAL), montants prévu et réalisé. Les contrôles de cohérence
(réalisé > prévu, total ≠ somme des chapitres…) produisent des anomalies.
"""
from __future__ import annotations

import io
import re
from collections import defaultdict
from dataclasses import dataclass

import openpyxl

from .commun import Rattacheur, Resolveur, Resultat, lire_montant, norm_libre, renvois_vides

SECTIONS = {
    "recettes fonctionnement": ("fonctionnement", "recettes"),
    "depenses fonctionnement": ("fonctionnement", "depenses"),
    "recettes investissement": ("investissement", "recettes"),
    "depenses investissement": ("investissement", "depenses"),
}
TOLERANCE = 1.0   # FCFA, pour comparer un total à la somme de ses chapitres
# Montant d'un exercice > N fois (ou < 1/N) la médiane des autres exercices : le fonctionnement est
# stable d'une année à l'autre, l'investissement varie beaucoup avec les projets
ECART_ANORMAL = {"fonctionnement": 5.0, "investissement": 20.0}
MONTANT_MIN_ECART = 1e6  # en dessous d'un million de FCFA, pas de contrôle d'écart


@dataclass
class Ligne:
    entity: int
    year: int
    section: str
    flow: str
    nature_code: str
    nature_label: str
    amount_planned: float | None
    amount_executed: float | None
    feuille: str
    ligne_source: int

    @property
    def uk(self) -> str:
        return f"{self.entity}|{self.year}|{self.section}|{self.flow}|{self.nature_code}"

    def donnees(self) -> dict:
        """Champs écrits dans atelier_lignes_finances (mêmes noms que obs_finances)."""
        return {"entity": self.entity, "year": self.year, "section": self.section, "flow": self.flow,
                "nature_code": self.nature_code, "nature_label": self.nature_label[:255],
                "amount_planned": self.amount_planned, "amount_executed": self.amount_executed}


def section_de(libelle) -> tuple[str, str] | None:
    l = norm_libre(libelle)
    for cle, valeur in SECTIONS.items():
        if l == cle or l.startswith(cle):
            return valeur
    return None


def nature(libelle, section=None) -> tuple[str, str] | None:
    """(code, libellé) d'une ligne de chapitre ; None si la ligne n'en est pas une.
    Un total n'est retenu que s'il est celui de la section en cours (« TOTAL RECETTES
    FONCTIONNEMENT ») : « TOTAL GÉNÉRAL » et les récapitulatifs se recalculent."""
    brut = re.sub(r"\s+", " ", str(libelle).replace("\xa0", " ")).strip()
    l = norm_libre(brut)
    if l.startswith("total"):
        if section and section[0] in l and section[1] in l and "general" not in l:
            return "TOTAL", brut
        return None
    m = re.search(r"\b(?:chap(?:itre)?s?|service)\s*\.?\s*(\d{1,4})\b", l)
    if m:
        return m.group(1), brut
    return None


def _annees_colonnes(entete) -> dict[int, int]:
    return {int(c): i for i, c in enumerate(entete) if isinstance(c, (int, float)) and 2015 < int(c) < 2035}


def lire(contenu: bytes, region_id: int, resolveur: Resolveur, edition: str | None = None, **_) -> Resultat:
    wb = openpyxl.load_workbook(io.BytesIO(contenu), read_only=True, data_only=True)
    # Zéros des feuilles annuelles qui ne font que recopier une case vide : non renseignés
    vides = renvois_vides(contenu, lambda t: bool(re.search(r"(20\d\d)\s*$", t.strip())) and " fl" in f" {norm_libre(t)}")
    res = Resultat()
    textes_par_feuille: dict[str, int] = defaultdict(int)
    non_renseignes: dict[str, int] = defaultdict(int)

    # Divergences entre la feuille par collectivité (qui fait foi) et la feuille annuelle,
    # regroupées par collectivité, année et feuille : une anomalie par groupe, pas par ligne.
    divergences: dict[tuple, list[tuple[Ligne, Ligne]]] = defaultdict(list)

    def ajouter(ligne: Ligne, prioritaire: bool):
        ex = res.lignes.get(ligne.uk)
        if ex is None:
            res.lignes[ligne.uk] = ligne
            return
        if ((ex.amount_planned or 0), (ex.amount_executed or 0)) != ((ligne.amount_planned or 0), (ligne.amount_executed or 0)):
            divergences[(ligne.entity, ligne.year, ex.feuille, ligne.feuille)].append((ex, ligne))
        # la première lecture fait foi : feuille par collectivité avant feuille annuelle

    def montant(v, feuille, numero):
        m = lire_montant(v)
        if m.texte_simple:
            textes_par_feuille[feuille] += 1
        if m.anomalie and m.anomalie[1] == "NON_RENSEIGNE":
            non_renseignes[feuille] += 1
        elif m.anomalie:
            g, code, msg = m.anomalie
            res.anomalie(g, code, msg, feuille, numero)
        return m.valeur

    rattacher = Rattacheur(res, resolveur, region_id)

    feuilles_annuelles = []
    for nom in wb.sheetnames:
        lignes = [list(r) for r in wb[nom].iter_rows(values_only=True)]
        if not lignes or not any(any(c is not None for c in r) for r in lignes):
            continue
        annee = re.search(r"(20\d\d)\s*$", nom.strip())
        if annee and " fl" in f" {norm_libre(nom)}":
            feuilles_annuelles.append((nom, int(annee.group(1)), lignes))
            continue
        colonnes = _annees_colonnes(lignes[0])
        if not colonnes:
            res.feuilles.append({"feuille": nom.strip(), "statut": "ignorée (disposition non reconnue)"})
            continue
        entite = rattacher(nom, nom.strip())
        if entite is None:
            res.feuilles.append({"feuille": nom.strip(), "statut": "non rattachée"})
            continue
        res.feuilles.append({"feuille": nom.strip(), "statut": "lue", "entite": entite})
        section = None
        for numero, r in enumerate(lignes[2:], start=3):
            if not r or r[0] is None:
                continue
            s = section_de(r[0])
            if s:
                section = s
                continue
            if norm_libre(r[0]).startswith("recapitulatif"):
                break
            n = nature(r[0], section)
            if not n or not section:
                continue
            for an, col in colonnes.items():
                prevu = montant(r[col] if col < len(r) else None, nom.strip(), numero)
                realise = montant(r[col + 1] if col + 1 < len(r) else None, nom.strip(), numero)
                if not prevu and not realise:
                    continue
                ajouter(Ligne(entite, an, *section, n[0], n[1], prevu, realise, nom.strip(), numero), prioritaire=True)

    for nom, an, lignes in feuilles_annuelles:
        entete = lignes[0]
        colonnes = [(i, h) for i, h in enumerate(entete) if i > 0 and isinstance(h, str) and h.strip()
                    and "total" not in norm_libre(h)]
        lues = 0
        for col, libelle in colonnes:
            entite = rattacher(libelle, f"{nom.strip()} › {libelle.strip()}")
            if entite is None:
                continue
            lues += 1
            section = ("fonctionnement", "recettes")
            for numero, r in enumerate(lignes[1:], start=2):
                if not r or r[0] is None:
                    continue
                s = section_de(r[0])
                if s:
                    section = s
                    continue
                if norm_libre(r[0]).startswith("recapitulatif"):
                    break
                n = nature(r[0], section)
                if not n:
                    continue
                cellule = lambda c: None if c >= len(r) or (nom.strip(), numero - 1, c) in vides else r[c]
                prevu = montant(cellule(col), nom.strip(), numero)
                realise = montant(cellule(col + 1), nom.strip(), numero)
                if not prevu and not realise:
                    continue
                ajouter(Ligne(entite, an, *section, n[0], n[1], prevu, realise, nom.strip(), numero), prioritaire=False)
        res.feuilles.append({"feuille": nom.strip(), "statut": "lue", "colonnes": len(colonnes), "rattachees": lues})

    for (entite, an, gardee, ecartee), paires in divergences.items():
        # Décalage d'une ligne probable : la plupart des valeurs écartées existent dans la
        # feuille retenue, mais sur un autre chapitre de la même section.
        valeurs = defaultdict(set)
        for l in res.lignes.values():
            if l.entity == entite and l.year == an:
                valeurs[(l.section, l.flow)].add((l.amount_planned or 0, l.amount_executed or 0))
        deplacees = sum(1 for _, b in paires if ((b.amount_planned or 0), (b.amount_executed or 0)) in valeurs[(b.section, b.flow)])
        nom = resolveur.entites[entite]["name_current"]
        exemples = "; ".join(f"{b.section} {b.flow} {b.nature_code} : {a.amount_executed} / {b.amount_executed}" for a, b in paires[:3])
        diagnostic = (" Les valeurs semblent décalées d'une ligne dans la feuille annuelle."
                      if deplacees >= 0.6 * len(paires) and len(paires) >= 3 else "")
        res.anomalie("alerte", "DIVERGENCE_SOURCES",
                     f"{nom}, {an} : {len(paires)} montants diffèrent entre « {gardee} » (retenue) et « {ecartee} ».{diagnostic} "
                     f"Exemples (réalisé retenu / écarté) : {exemples}.", ecartee, None)
    rattacher.conclure()
    if not res.lignes:
        res.anomalie("bloquante", "FICHIER_SANS_MONTANT", "Aucun montant lu dans le fichier : gabarit vide ou disposition non reconnue.")
    for feuille, n in non_renseignes.items():
        res.anomalie("alerte", "VALEURS_NON_RENSEIGNEES",
                     f"{n} cellules marquées « ND », « NI », « en cours »… : laissées vides.", feuille)
    for feuille, n in textes_par_feuille.items():
        res.anomalie("alerte", "MONTANTS_EN_TEXTE",
                     f"{n} montants stockés en texte dans la feuille, lus comme des nombres.", feuille)
    controler(res)
    return res


def controler(res: Resultat) -> None:
    """Contrôles de cohérence sur les lignes lues."""
    groupes: dict[tuple, list[Ligne]] = defaultdict(list)
    for l in res.lignes.values():
        groupes[(l.entity, l.year, l.section, l.flow)].append(l)
        for v, quoi in ((l.amount_planned, "prévu"), (l.amount_executed, "réalisé")):
            if v is not None and v < 0:
                res.anomalie("bloquante", "MONTANT_NEGATIF", f"Montant {quoi} négatif ({v:,.0f}).".replace(",", " "),
                             l.feuille, l.ligne_source, l.uk)
        if (l.flow == "depenses" and l.amount_planned is not None and l.amount_executed is not None
                and l.amount_planned > 0 and l.amount_executed > l.amount_planned + TOLERANCE):
            res.anomalie("alerte", "REALISE_SUP_PREVU",
                         f"Dépense réalisée ({l.amount_executed:,.0f}) supérieure au prévu ({l.amount_planned:,.0f}).".replace(",", " "),
                         l.feuille, l.ligne_source, l.uk)
    controler_ecarts(res, groupes)
    for (entite, an, section, flow), lignes in groupes.items():
        total = next((l for l in lignes if l.nature_code == "TOTAL"), None)
        if not total:
            continue
        for attr, quoi in (("amount_planned", "prévu"), ("amount_executed", "réalisé")):
            v = getattr(total, attr)
            somme = sum(getattr(l, attr) or 0 for l in lignes if l.nature_code != "TOTAL")
            if v is not None and somme and abs(v - somme) > TOLERANCE:
                res.anomalie("alerte", "TOTAL_INCOHERENT",
                             f"{an}, {section} {flow}, {quoi} : total {v:,.0f} ≠ somme des chapitres {somme:,.0f} "
                             f"(écart {v - somme:,.0f}).".replace(",", " "), total.feuille, total.ligne_source, total.uk)


def controler_ecarts(res: Resultat, groupes: dict) -> None:
    """Écart anormal d'un exercice à l'autre (erreur de saisie typique : chiffres en trop) : le total
    d'une section d'un exercice comparé à la médiane des autres exercices de la même collectivité.
    Alerte : la ligne reste validable, mais le validateur doit confirmer le montant."""
    from statistics import median

    series: dict[tuple, dict[int, tuple[float, Ligne]]] = defaultdict(dict)
    for (entite, an, section, flow), lignes in groupes.items():
        total = next((l for l in lignes if l.nature_code == "TOTAL"), None)
        for attr in ("amount_planned", "amount_executed"):
            if total is not None and getattr(total, attr) is not None:
                v, ref = getattr(total, attr), total
            else:
                vals = [getattr(l, attr) for l in lignes if l.nature_code != "TOTAL" and getattr(l, attr) is not None]
                if not vals:
                    continue
                v, ref = sum(vals), total or lignes[0]
            if v > 0:
                series[(entite, section, flow, attr)][an] = (v, ref)
    for (entite, section, flow, attr), par_an in series.items():
        if len(par_an) < 3:
            continue
        for an, (v, ref) in par_an.items():
            autres = [x for a, (x, _) in par_an.items() if a != an]
            m = median(autres)
            if max(v, m) < MONTANT_MIN_ECART or m <= 0:
                continue
            seuil = ECART_ANORMAL[section]
            if v > seuil * m or v < m / seuil:
                quoi = "prévu" if attr == "amount_planned" else "réalisé"
                res.anomalie("alerte", "ECART_ANORMAL",
                             f"{an}, {section} {flow}, {quoi} : {v:,.0f} contre {m:,.0f} en médiane sur les autres exercices "
                             f"(× {v / m:.1f}). Vérifier la saisie (chiffres en trop ou manquants).".replace(",", " "),
                             ref.feuille, ref.ligne_source, ref.uk)
