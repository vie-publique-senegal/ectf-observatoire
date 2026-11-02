"""Outils communs aux importeurs : normalisation, lecture des montants, rapprochement des
libellés de territoires avec le miroir du référentiel vie-publique."""
from __future__ import annotations

import io
import re
from datetime import date, datetime
import unicodedata
import zipfile
from collections import defaultdict
from dataclasses import dataclass, field

from rapidfuzz import fuzz, process

SEUIL_AUTO = 90       # score au-delà duquel un rapprochement approché est accepté (avec alerte)
SEUIL_SUGGESTION = 70  # en dessous, aucune suggestion n'est proposée


def norm(s) -> str:
    """Même forme que `norm` des scripts ref-geo (name_normalized de geo_entity_names)."""
    if s is None:
        return ""
    s = unicodedata.normalize("NFD", str(s))
    s = "".join(c for c in s if unicodedata.category(c) != "Mn").lower()
    s = s.replace("œ", "oe").replace("æ", "ae")
    s = re.sub(r"['’-]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def norm_libre(s) -> str:
    """Forme de comparaison des libellés de fichiers : norm + ponctuation retirée."""
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]", " ", norm(s))).strip()


def nettoyer_feuille(s) -> str:
    """« Médina Chérif FL » -> « medina cherif » ; « COUMBACARA 2 » -> « coumbacara » ; « Pata0 » -> « pata »."""
    s = norm_libre(s)
    s = re.sub(r"\b(fl|gl)\b", " ", s)
    s = re.sub(r"\s*\d+$", "", s.strip())
    s = re.sub(r"(?<=[a-z])\d+$", "", s)
    return re.sub(r"\s+", " ", s).strip()


def phonetique(s: str) -> str:
    """Forme tolérante aux variantes d'orthographe courantes des fichiers : y/i, lettres
    doublées (« Kandiaa », « Pakourr »), « ou »/« u » laissé tel quel."""
    s = s.replace("y", "i").replace("ph", "f")
    return re.sub(r"(.)\1+", r"\1", s).replace(" ", "")


def lire_classeur(contenu: bytes, max_lignes: int | None = None) -> list[tuple[str, list[list]]]:
    """Feuilles d'un classeur Excel : [(nom, lignes)], valeurs calculées. Formats .xlsx et .xlsb
    (le fichier de Kaolack est en .xlsb). Un .xls ancien doit être réenregistré en .xlsx."""
    try:
        noms = zipfile.ZipFile(io.BytesIO(contenu)).namelist()
    except zipfile.BadZipFile:
        raise ValueError("Fichier illisible : ni .xlsx ni .xlsb (un .xls ancien doit être réenregistré en .xlsx).")
    if "xl/workbook.bin" in noms:
        from pyxlsb import open_workbook
        feuilles = []
        with open_workbook(io.BytesIO(contenu)) as wb:
            for nom in wb.sheets:
                with wb.get_sheet(nom) as f:
                    lignes = []
                    for r in f.rows():
                        if max_lignes and len(lignes) >= max_lignes:
                            break
                        lignes.append([c.v for c in r])
                feuilles.append((nom, lignes))
        return feuilles
    import openpyxl
    wb = openpyxl.load_workbook(io.BytesIO(contenu), read_only=True, data_only=True)
    return [(nom, [list(r) for r in wb[nom].iter_rows(max_row=max_lignes, values_only=True)]) for nom in wb.sheetnames]


# ='MEDINA CHERIF'!J111, =+Feuil1!$C$4 : une cellule qui ne fait que recopier une autre feuille
RENVOI = re.compile(r"^=\+?(?:'((?:[^']|'')+)'|([^'!\s]+))!\$?([A-Z]{1,3})\$?(\d+)$")


def renvois_vides(contenu: bytes, feuille_retenue=None) -> set[tuple[str, int, int]]:
    """Cellules qui ne font que renvoyer à une case VIDE d'une autre feuille.

    Les feuilles annuelles des gabarits ARD (« KOLDA GL 2025 ») recopient la feuille de chaque
    collectivité par des formules (='MEDINA CHERIF'!J111). Quand la case d'origine est vide,
    Excel affiche 0 : ce zéro n'est pas une donnée et doit être lu comme « non renseigné ».
    Renvoie {(nom de feuille sans espaces de bord, indice de ligne dans lire_classeur, indice de colonne)}, 0-based,
    pour les seules cellules dont la valeur calculée est bien 0. `feuille_retenue(nom)` limite
    l'analyse à certaines feuilles. Un .xlsb ne conserve pas ses formules lisibles : ensemble vide.
    """
    try:
        if "xl/workbook.bin" in zipfile.ZipFile(io.BytesIO(contenu)).namelist():
            return set()
    except zipfile.BadZipFile:
        return set()
    import openpyxl
    formules = openpyxl.load_workbook(io.BytesIO(contenu), data_only=False)
    valeurs = openpyxl.load_workbook(io.BytesIO(contenu), data_only=True)
    lecture = openpyxl.load_workbook(io.BytesIO(contenu), read_only=True)   # même origine que lire_classeur
    vides: set[tuple[str, int, int]] = set()
    for ws in formules.worksheets:
        if feuille_retenue and not feuille_retenue(ws.title):
            continue
        origine = lecture[ws.title].min_row or 1
        for ligne in ws.iter_rows():
            for c in ligne:
                v = c.value
                if not isinstance(v, str) or not v.startswith("="):
                    continue
                m = RENVOI.match(v.strip())
                if not m:
                    continue
                source = (m.group(1) or m.group(2)).replace("''", "'")
                if source not in formules.sheetnames:
                    continue
                cible = formules[source][f"{m.group(3)}{m.group(4)}"].value
                if cible is not None and not (isinstance(cible, str) and not cible.strip()):
                    continue
                if valeurs[ws.title][c.coordinate].value not in (0, 0.0):
                    continue
                vides.add((ws.title.strip(), c.row - origine, c.column - 1))
    return vides


# Mentions qui signifient « pas de donnée » (non disponible, non informé, en cours…)
NON_RENSEIGNE = re.compile(r"^(nd|n d|ni|n i|nc|na|n a|nsp|x|neant|non disponible|non renseigne|non maitrise|en cours?|pas de donnees?)$")
# « 6 VILLAGES », « 5 quartiers » : un effectif suivi de son unité
AVEC_UNITE = re.compile(r"^(\d[\d .]*)\s*(quartiers?|villages?|hameaux?|agents?|personnes?|elus?|sessions?)$")


@dataclass
class Montant:
    valeur: float | None
    anomalie: tuple[str, str, str] | None = None   # (gravité, code, message)
    texte_simple: bool = False                       # nombre stocké en texte, sans autre défaut


def lire_montant(v) -> Montant:
    if v is None:
        return Montant(None)
    if isinstance(v, bool):
        return Montant(None, ("bloquante", "VALEUR_ILLISIBLE", f"Valeur booléenne « {v} »"))
    if isinstance(v, (int, float)):
        return Montant(float(v))
    if isinstance(v, (datetime, date)) and v.year < 1910:
        # Nombre affiché au format date dans Excel (11 -> 11/01/1900) : on retrouve le nombre saisi.
        origine = datetime(1899, 12, 31) if (v.year, v.month) < (1900, 3) else datetime(1899, 12, 30)  # bogue 1900 d'Excel
        n = (datetime(v.year, v.month, v.day) - origine).days
        return Montant(float(n), ("alerte", "MONTANT_TEXTE", f"cellule au format date ({v:%d/%m/%Y}) lue comme {n}"))
    s = str(v).strip()
    if s in ("", "-", "–", "—"):
        return Montant(None)
    if re.fullmatch(r"-+", s):
        return Montant(0.0)
    if NON_RENSEIGNE.match(norm_libre(s)):
        return Montant(None, ("info", "NON_RENSEIGNE", s))
    if s in ("O", "o"):
        return Montant(0.0, ("alerte", "MONTANT_TEXTE", "« O » (lettre) lu comme 0"))
    if s.startswith("#"):
        return Montant(None, ("bloquante", "ERREUR_FORMULE", f"Valeur « {s} » dans le fichier source"))
    if re.fullmatch(r"-?\d+(\.\d+)?", s):
        return Montant(float(s), texte_simple=True)
    if re.fullmatch(r"-?\d+,\d{1,2}", s):            # virgule décimale : « 12,5 »
        return Montant(float(s.replace(",", ".")), ("alerte", "MONTANT_TEXTE", f"« {s} » lu comme {s.replace(',', '.')}"))
    u = AVEC_UNITE.match(norm_libre(s).replace(" ", " "))
    if u and re.fullmatch(r"\d+", u.group(1).replace(" ", "").replace(".", "")):
        n = int(u.group(1).replace(" ", "").replace(".", ""))
        return Montant(float(n), ("alerte", "MONTANT_TEXTE", f"« {s} » lu comme {n}"))
    c = re.sub(r"(?i)(f\s?cfa|f(?:rs?)?|francs?)\.?$", "", s.strip()).strip()
    # Séparateurs de milliers : espaces de toute sorte (insécable, fine insécable U+202F, fine U+2009),
    # apostrophes, points ou virgules ; une partie décimale d'un ou deux chiffres (« ,00 ») est conservée
    c = re.sub(r"[\s'’]+", "", re.sub(r"(?i)f\s?cfa", "", c))
    m = re.fullmatch(r"(-?\d{1,3}(?:[.,]\d{3})+|-?\d+)(?:[.,](\d{1,2}))?", c)
    if m:
        entier = re.sub(r"[.,]", "", m.group(1))
        v = float(f"{entier}.{m.group(2)}") if m.group(2) else float(entier)
        lu = f"{int(v):,}".replace(",", " ") + (f",{m.group(2)}" if m.group(2) else "")
        return Montant(v, ("alerte", "MONTANT_TEXTE", f"« {s} » lu comme {lu}"))
    return Montant(None, ("bloquante", "VALEUR_ILLISIBLE", f"« {s} » n'est pas un montant"))


@dataclass
class Rapprochement:
    entite: int | None
    methode: str               # correspondance | nom | approche | ambigu | inconnu
    score: float = 100
    suggestion: str | None = None
    libelle: str = ""


@dataclass
class Resolveur:
    """Rapproche un libellé de feuille ou de colonne d'une entité du miroir, dans une région.

    Ordre : 1. correspondance enregistrée dans l'atelier ; 2. nom exact (nom en vigueur ou
    graphie connue de vie-publique) ; 3. nom approché (score >= SEUIL_AUTO, avec alerte).
    Un libellé ambigu ou introuvable n'est jamais rattaché : il produit une anomalie bloquante.
    """
    entites: dict[int, dict]
    noms: list[dict]
    correspondances: list[dict]
    region_de: dict[int, int | None] = field(init=False, default_factory=dict)
    index: dict[tuple[int, str], dict[str, set[int]]] = field(init=False, default_factory=dict)
    index_phon: dict[tuple[int, str], dict[str, set[int]]] = field(init=False, default_factory=dict)

    def __post_init__(self):
        def region(eid, profondeur=0):
            e = self.entites.get(eid)
            if not e or profondeur > 6:
                return None
            return eid if e["level"] == "region" else region(e.get("parent"), profondeur + 1)
        self.region_de = {eid: region(eid) for eid in self.entites}
        graphies: dict[int, set[str]] = {eid: {norm_libre(e["name_current"])} for eid, e in self.entites.items()}
        for n in self.noms:
            if n["entity"] in graphies:
                graphies[n["entity"]].add(norm_libre(n["name"]))
        for eid, e in self.entites.items():
            classe = "departement" if e["level"] == "departement" else "commune" if e["level"] in ("commune", "ville") else None
            reg = self.region_de.get(eid)
            if not classe or reg is None:
                continue
            for g in graphies[eid]:
                self.index.setdefault((reg, classe), {}).setdefault(g, set()).add(eid)
                self.index_phon.setdefault((reg, classe), {}).setdefault(phonetique(g), set()).add(eid)
        # Correspondances : d'abord sur le libellé exact (deux colonnes « Mlomp » / « MLOMP »
        # peuvent désigner deux communes homonymes), puis sur sa forme normalisée.
        self.corresp_exact = {(c["perimetre"], c["libelle_source"].strip()): c["entity"] for c in self.correspondances}
        self.corresp = {}
        for c in self.correspondances:
            self.corresp.setdefault((c["perimetre"], c["libelle_normalise"]), set()).add(c["entity"])

    def regions(self) -> dict[str, int]:
        return {norm_libre(e["name_current"]): eid for eid, e in self.entites.items() if e["level"] == "region"}

    def resoudre(self, region_id: int, libelle: str) -> Rapprochement:
        brut = nettoyer_feuille(libelle)
        classe = "commune"
        cle = brut
        if brut.startswith("cd ") or brut.endswith(" cd") or brut == "cd":
            classe = "departement"
            cle = re.sub(r"^cd\s+|\s+cd$", "", brut).strip()
        perimetre = norm_libre(self.entites[region_id]["name_current"])

        if (perimetre, str(libelle).strip()) in self.corresp_exact:
            return Rapprochement(self.corresp_exact[(perimetre, str(libelle).strip())], "correspondance", libelle=brut)
        for c in (brut, cle):
            cibles = self.corresp.get((perimetre, c), set())
            if len(cibles) == 1:
                return Rapprochement(next(iter(cibles)), "correspondance", libelle=brut)

        pool = self.index.get((region_id, classe), {})
        if cle in pool:
            ids = pool[cle]
            if len(ids) == 1:
                return Rapprochement(next(iter(ids)), "nom", libelle=brut)
            noms = ", ".join(sorted(self.entites[i]["slug"] for i in ids))
            return Rapprochement(None, "ambigu", suggestion=noms, libelle=brut)

        if not pool or not cle:
            return Rapprochement(None, "inconnu", 0, libelle=brut)
        phon = self.index_phon.get((region_id, classe), {}).get(phonetique(cle), set())
        if len(phon) == 1:
            eid = next(iter(phon))
            return Rapprochement(eid, "approche", 95, suggestion=norm_libre(self.entites[eid]["name_current"]), libelle=brut)
        m = process.extractOne(cle, list(pool), scorer=fuzz.WRatio)
        if m and m[1] >= SEUIL_AUTO and len(pool[m[0]]) == 1:
            return Rapprochement(next(iter(pool[m[0]])), "approche", m[1], suggestion=m[0], libelle=brut)
        suggestion = m[0] if m and m[1] >= SEUIL_SUGGESTION else None
        return Rapprochement(None, "inconnu", m[1] if m else 0, suggestion=suggestion, libelle=brut)


def slug(s) -> str:
    """« Synthèse gouvernance 2024 – ARD Kolda » -> « synthese-gouvernance-2024-ard-kolda »."""
    return norm_libre(s).replace(" ", "-")


def nombre_propre(v: float | None):
    """4.0 -> 4 : les valeurs entières sont stockées comme des entiers (comparaisons stables)."""
    if v is None:
        return None
    return int(v) if float(v).is_integer() else round(float(v), 6)


@dataclass
class Resultat:
    lignes: dict = field(default_factory=dict)            # uk -> ligne de l'importeur
    anomalies: list[dict] = field(default_factory=list)
    feuilles: list[dict] = field(default_factory=list)    # rapport par feuille

    def anomalie(self, gravite, code, message, feuille=None, ligne=None, uk=None):
        self.anomalies.append({"gravite": gravite, "code": code, "message": message,
                               "feuille": feuille, "ligne_source": ligne, "uk": uk})


class Rattacheur:
    """Rattache les libellés de feuilles ou de colonnes aux collectivités d'une région et
    produit les anomalies correspondantes, une seule fois par libellé (même s'il revient
    dans plusieurs feuilles)."""

    def __init__(self, res: Resultat, resolveur: Resolveur, region_id: int):
        self.res, self.resolveur, self.region_id = res, resolveur, region_id
        self.deja_signale: dict[str, dict] = {}

    def __call__(self, libelle, feuille) -> int | None:
        r = self.resolveur.resoudre(self.region_id, libelle)
        cle = f"{r.methode}|{str(libelle).strip()}"
        if r.methode in ("ambigu", "inconnu", "approche") and cle in self.deja_signale:
            self.deja_signale[cle]["feuilles"].append(feuille)
            return r.entite
        n_avant = len(self.res.anomalies)
        if r.entite is None:
            detail = f" (suggestion : {r.suggestion})" if r.suggestion else ""
            code = "CT_AMBIGUE" if r.methode == "ambigu" else "CT_INCONNUE"
            self.res.anomalie("bloquante", code,
                              f"« {str(libelle).strip()} » ne correspond à aucune collectivité de la région{detail}. "
                              "Ajouter une correspondance dans l'atelier, puis relancer l'import.", feuille, 1)
        elif r.methode == "approche":
            self.res.anomalie("alerte", "RAPPROCHEMENT_APPROCHE",
                              f"« {str(libelle).strip()} » rattaché à « {self.resolveur.entites[r.entite]['name_current']} » "
                              f"(score {r.score:.0f}) : vérifier, ou enregistrer une correspondance.", feuille, 1)
        if len(self.res.anomalies) > n_avant:
            self.res.anomalies[-1]["feuilles"] = [feuille]
            self.deja_signale[cle] = self.res.anomalies[-1]
        return r.entite

    def conclure(self) -> None:
        for a in self.deja_signale.values():
            if len(a["feuilles"]) > 1:
                a["message"] += f" Concerne {len(a['feuilles'])} feuilles ou colonnes."
