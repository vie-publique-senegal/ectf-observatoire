"""Lecture du gabarit de valeurs d'indicateurs (thème « indicateurs »).

Le même gabarit sert à deux choses :
  - la saisie des indicateurs « saisis » (publication du budget, participation…) par les ARD ;
  - le résultat du calcul des indicateurs financiers, produit par le service de données :
    le calcul passe ainsi par le même circuit (contrôles, validation, envoi) et le classeur
    calculé reste attaché à l'import comme pièce justificative.

Feuille « Valeurs », une ligne par valeur, colonnes repérées par leur en-tête :
  Région | Collectivité | Identifiant vie-publique | Code indicateur | Année | Valeur | Modalité |
  Preuve (lien) | Date de la preuve | Note
L'identifiant vie-publique, s'il est rempli, prime sur le nom de la collectivité.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, datetime

from .commun import Rattacheur, Resolveur, Resultat, lire_classeur, lire_montant, nombre_propre, norm_libre, slug

COLONNES = {
    "collectivite": r"^collectivite",
    "identifiant": r"^identifiant",
    "code": r"^code indicateur|^indicateur$|^code$",
    "annee": r"^annee",
    "valeur": r"^valeur",
    "modalite": r"^modalite",
    "preuve": r"^preuve",
    "date_preuve": r"^date",
    "note": r"^note|^commentaire",
}
EN_TETES = ["Région", "Collectivité", "Identifiant vie-publique", "Code indicateur", "Année", "Valeur", "Modalité",
            "Preuve (lien)", "Date de la preuve", "Note"]
CHAMPS = ["entity", "indicator", "year", "value", "value_code", "evidence_url", "evidence_date", "note"]


@dataclass
class Ligne:
    entity: int
    indicator: int
    code: str
    year: int
    edition: str
    value: float | None
    value_code: str | None
    evidence_url: str | None
    evidence_date: str | None
    note: str | None
    feuille: str
    ligne_source: int

    @property
    def uk(self) -> str:
        return f"{self.entity}|{self.code}|{self.year}|{slug(self.edition)}"

    def donnees(self) -> dict:
        return {"entity": self.entity, "indicator": self.indicator, "year": self.year, "value": self.value,
                "value_code": self.value_code, "evidence_url": self.evidence_url,
                "evidence_date": self.evidence_date, "note": self.note}


def _date(v) -> str | None:
    if v is None or str(v).strip() == "":
        return None
    if isinstance(v, datetime):
        return v.date().isoformat()
    if isinstance(v, date):
        return v.isoformat()
    s = str(v).strip()
    for motif, ordre in ((r"^(\d{4})-(\d{1,2})-(\d{1,2})", "amj"), (r"^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$", "jma")):
        m = re.match(motif, s)
        if m:
            a, b, c = (int(x) for x in m.groups())
            an, mois, jour = (a, b, c) if ordre == "amj" else (c, b, a)
            try:
                return date(an, mois, jour).isoformat()
            except ValueError:
                return None
    return None


def _texte(v) -> str | None:
    s = str(v).strip() if v is not None else ""
    return s or None


def lire(contenu: bytes, region_id: int, resolveur: Resolveur, edition: str | None = None,
         indicateurs: dict | None = None, **_) -> Resultat:
    """indicateurs : {code: ligne atelier_indicateurs (id, mode, value_type, categories, borne_min, seuil_alerte)}."""
    if not edition:
        raise ValueError("source_edition requise : elle entre dans la clé des valeurs.")
    indicateurs = indicateurs or {}
    res = Resultat()
    rattacher = Rattacheur(res, resolveur, region_id)
    signales: set = set()

    for nom, lignes in lire_classeur(contenu):
        entete = None
        for i, r in enumerate(lignes[:10]):
            libelles = [norm_libre(c) if c is not None else "" for c in r]
            if any(re.search(COLONNES["code"], l) for l in libelles) and any(re.search(COLONNES["annee"], l) for l in libelles):
                entete = i
                cols = {}
                for cle, motif in COLONNES.items():
                    j = next((j for j, l in enumerate(libelles) if l and re.search(motif, l) and j not in cols.values()), None)
                    if j is not None:
                        cols[cle] = j
                break
        if entete is None:
            res.feuilles.append({"feuille": nom, "statut": "ignorée (pas d'en-tête « Code indicateur » / « Année »)"})
            continue
        lues = 0
        cell = lambda r, k: r[cols[k]] if k in cols and cols[k] < len(r) else None  # noqa: E731
        for numero, r in enumerate(lignes[entete + 1:], start=entete + 2):
            code = (_texte(cell(r, "code")) or "").upper().replace(" ", "")
            if not code:
                continue
            ind = indicateurs.get(code)
            if ind is None:
                if code not in signales:
                    signales.add(code)
                    res.anomalie("bloquante", "INDICATEUR_INCONNU", f"Code « {code} » absent du catalogue de l'atelier.", nom, numero)
                continue
            if ind.get("mode") == "reference":
                if code not in signales:
                    signales.add(code)
                    res.anomalie("bloquante", "INDICATEUR_DE_REFERENCE",
                                 f"{code} est lu dans vie-publique : ses valeurs ne s'importent pas ici.", nom, numero)
                continue
            # collectivité : identifiant vie-publique d'abord, sinon le nom
            entite = None
            ident = cell(r, "identifiant")
            if ident not in (None, ""):
                try:
                    entite = int(float(ident))
                except (TypeError, ValueError):
                    entite = None
                if entite not in resolveur.entites:
                    res.anomalie("bloquante", "IDENTIFIANT_INCONNU", f"Identifiant vie-publique « {ident} » absent du référentiel.", nom, numero)
                    continue
                if resolveur.region_de.get(entite) != region_id:
                    res.anomalie("bloquante", "HORS_REGION", f"{resolveur.entites[entite]['name_current']} n'est pas dans la région de l'import.", nom, numero)
                    continue
            elif _texte(cell(r, "collectivite")):
                entite = rattacher(str(cell(r, "collectivite")), f"{nom} › {str(cell(r, 'collectivite')).strip()}")
            if entite is None:
                if not _texte(cell(r, "collectivite")) and ident in (None, ""):
                    res.anomalie("bloquante", "COLLECTIVITE_MANQUANTE", "Ni collectivité ni identifiant sur la ligne.", nom, numero)
                continue
            try:
                an = int(float(cell(r, "annee")))
                assert 1990 <= an <= 2100
            except (TypeError, ValueError, AssertionError):
                res.anomalie("bloquante", "ANNEE_INVALIDE", f"Année « {cell(r, 'annee')} » illisible.", nom, numero)
                continue

            ligne = Ligne(entite, ind["id"], code, an, edition, None, None, _texte(cell(r, "preuve")),
                          _date(cell(r, "date_preuve")), _texte(cell(r, "note")), nom, numero)
            if ligne.uk in res.lignes:
                res.anomalie("alerte", "DOUBLON", f"{code} {an} déjà lu pour cette collectivité (ligne {res.lignes[ligne.uk].ligne_source}) : "
                             "première ligne retenue.", nom, numero, ligne.uk)
                continue
            if _texte(cell(r, "date_preuve")) and not ligne.evidence_date:
                res.anomalie("alerte", "DATE_ILLISIBLE", f"Date de preuve « {cell(r, 'date_preuve')} » illisible : ignorée.", nom, numero, ligne.uk)

            if ind.get("value_type") == "category":
                brut = _texte(cell(r, "modalite")) or _texte(cell(r, "valeur"))
                modalites = {norm_libre(m["value"]): m["value"] for m in (ind.get("categories") or [])}
                modalites.update({norm_libre(m.get("label", "")): m["value"] for m in (ind.get("categories") or []) if m.get("label")})
                ligne.value_code = modalites.get(norm_libre(brut)) if brut else None
                if ligne.value_code is None:
                    res.anomalie("bloquante", "MODALITE_INCONNUE",
                                 f"{code} : « {brut} » n'est pas une modalité admise ({', '.join(m['value'] for m in ind.get('categories') or [])}).",
                                 nom, numero, ligne.uk)
                elif ligne.value_code == "oui" and not ligne.evidence_url:
                    res.anomalie("alerte", "PREUVE_MANQUANTE", f"{code} {an} : « accessible » sans lien de preuve.", nom, numero, ligne.uk)
            else:
                m = lire_montant(cell(r, "valeur"))
                if m.anomalie and m.anomalie[0] == "bloquante":
                    res.anomalie("bloquante", m.anomalie[1], f"{code} : {m.anomalie[2]}", nom, numero, ligne.uk)
                elif m.anomalie and m.anomalie[1] == "MONTANT_TEXTE":
                    res.anomalie("alerte", "MONTANT_TEXTE", f"{code} : {m.anomalie[2]}", nom, numero, ligne.uk)
                ligne.value = nombre_propre(m.valeur)
                if ligne.value is None and not (m.anomalie and m.anomalie[0] == "bloquante"):
                    res.anomalie("bloquante", "VALEUR_MANQUANTE", f"{code} {an} : valeur vide.", nom, numero, ligne.uk)
                elif ligne.value is not None:
                    mini, seuil = ind.get("borne_min"), ind.get("seuil_alerte")
                    if mini is not None and ligne.value < float(mini):
                        res.anomalie("bloquante", "VALEUR_HORS_BORNES", f"{code} {an} : {ligne.value} < minimum admis {mini}.", nom, numero, ligne.uk)
                    elif seuil is not None and ligne.value > float(seuil):
                        res.anomalie("alerte", "VALEUR_ELEVEE", f"{code} {an} : {ligne.value} au-delà du seuil de vraisemblance ({seuil}).",
                                     nom, numero, ligne.uk)
            res.lignes[ligne.uk] = ligne
            lues += 1
        res.feuilles.append({"feuille": nom, "statut": "lue", "valeurs": lues})

    rattacher.conclure()
    if not res.lignes:
        res.anomalie("bloquante", "FICHIER_SANS_VALEUR", "Aucune valeur lue : gabarit vide ou en-têtes non reconnus "
                     "(colonnes attendues : " + ", ".join(EN_TETES) + ").")
    return res
