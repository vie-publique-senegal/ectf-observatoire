"""Calcul des indicateurs financiers (IND-02 à IND-08, IND-13 à IND-17) à partir des lignes de finances validées.

Le résultat est un classeur au gabarit indicateurs (feuille « Valeurs ») plus une feuille
« Calcul » qui détaille, pour chaque collectivité et chaque année, les grandeurs utilisées et
les raisons d'un calcul impossible. Ce classeur est déposé comme un import : les valeurs
suivent le circuit habituel (contrôles, validation, envoi) et la pièce reste consultable.

Règles :
  - seules les années dont toutes les lignes de finances sont validées sont calculées
    (une ligne encore en brouillon ou à valider fausserait les totaux) ;
  - total de section : la ligne TOTAL du fichier, sinon la somme des chapitres ;
  - reports (chapitre 12) exclus des recettes ;
  - population : l'observation la plus récente jusqu'à l'année, sinon la plus proche après.
"""
from __future__ import annotations

import io
from collections import defaultdict

import openpyxl
from openpyxl.styles import Font, PatternFill

from .indicateurs import EN_TETES

PROPRES = {"70", "71", "72", "73", "74"}


def _total(lignes: list[dict], section: str, flow: str, attr: str) -> tuple[float, bool]:
    """(montant, présent) d'une section : la ligne TOTAL, sinon la somme des chapitres."""
    du_groupe = [l for l in lignes if l["section"] == section and l["flow"] == flow]
    total = next((l for l in du_groupe if l["nature_code"] == "TOTAL" and l.get(attr) is not None), None)
    if total:
        return float(total[attr]), True
    valeurs = [float(l[attr]) for l in du_groupe if l["nature_code"] != "TOTAL" and l.get(attr) is not None]
    return sum(valeurs), bool(valeurs)


def _chap(lignes: list[dict], section: str, flow: str, codes: set, attr: str) -> tuple[float, bool]:
    valeurs = [float(l[attr]) for l in lignes if l["section"] == section and l["flow"] == flow
               and l["nature_code"] in codes and l.get(attr) is not None]
    return sum(valeurs), bool(valeurs)


def _population(observations: list[dict], an: int) -> dict | None:
    avant = [o for o in observations if o["year"] <= an and o.get("population")]
    apres = [o for o in observations if o["year"] > an and o.get("population")]
    if avant:
        return max(avant, key=lambda o: o["year"])
    return min(apres, key=lambda o: o["year"]) if apres else None


def fcfa(v: float) -> str:
    return f"{v:,.0f}".replace(",", " ")


def calculer(lignes: list[dict], populations: dict[int, list[dict]], entites: dict[int, dict], codes: set[str]):
    """lignes : atelier_lignes_finances de la région (hors rejetées). Renvoie (valeurs, detail)."""
    par_ct_an: dict[tuple, list[dict]] = defaultdict(list)
    for l in lignes:
        par_ct_an[(l["entity"], l["year"])].append(l)

    valeurs, detail = [], []
    for (entite, an), groupe in sorted(par_ct_an.items(), key=lambda x: (entites.get(x[0][0], {}).get("name_current", ""), x[0][1])):
        nom = entites.get(entite, {}).get("name_current", str(entite))
        ligne_detail = {"collectivite": nom, "identifiant": entite, "annee": an, "lignes": len(groupe)}
        en_cours = sum(1 for l in groupe if l["etat"] != "valide")
        if en_cours:
            detail.append({**ligne_detail, "motif": f"{en_cours} ligne(s) de finances non validée(s) : année non calculée"})
            continue
        rf_e, a1 = _total(groupe, "fonctionnement", "recettes", "amount_executed")
        ri_e, a2 = _total(groupe, "investissement", "recettes", "amount_executed")
        rf_p, _ = _total(groupe, "fonctionnement", "recettes", "amount_planned")
        ri_p, _ = _total(groupe, "investissement", "recettes", "amount_planned")
        rep_e = _chap(groupe, "fonctionnement", "recettes", {"12"}, "amount_executed")[0] + _chap(groupe, "investissement", "recettes", {"12"}, "amount_executed")[0]
        rep_p = _chap(groupe, "fonctionnement", "recettes", {"12"}, "amount_planned")[0] + _chap(groupe, "investissement", "recettes", {"12"}, "amount_planned")[0]
        df_e, a3 = _total(groupe, "fonctionnement", "depenses", "amount_executed")
        di_e, a4 = _total(groupe, "investissement", "depenses", "amount_executed")
        df_p, _ = _total(groupe, "fonctionnement", "depenses", "amount_planned")
        di_p, _ = _total(groupe, "investissement", "depenses", "amount_planned")
        propres, a_propres = _chap(groupe, "fonctionnement", "recettes", PROPRES, "amount_executed")
        fdd, a_fdd = _chap(groupe, "fonctionnement", "recettes", {"75"}, "amount_executed")
        fect, a_fect = _chap(groupe, "investissement", "recettes", {"10"}, "amount_executed")
        rec_e, rec_p = rf_e + ri_e - rep_e, rf_p + ri_p - rep_p
        dep_e, dep_p = df_e + di_e, df_p + di_p
        pop = _population(populations.get(entite, []), an)
        ligne_detail.update(recettes_realisees=rec_e, recettes_prevues=rec_p, reports_deduits=rep_e, ressources_propres=propres,
                            fdd=fdd, fect=fect, depenses_executees=dep_e, credits=dep_p, investissement_execute=di_e,
                            population=pop["population"] if pop else None, annee_population=pop["year"] if pop else None)
        if not (a1 or a2 or a3 or a4) or (rec_e == 0 and dep_e == 0):
            detail.append({**ligne_detail, "motif": "Exécution non renseignée (budget prévisionnel seul) : année non calculée"})
            continue

        def ajouter(code, valeur, note):
            if code in codes and valeur is not None:
                valeurs.append({"collectivite": nom, "identifiant": entite, "code": code, "annee": an,
                                "valeur": round(valeur, 2), "note": note})

        ajouter("IND-02", rec_e, f"Fonctionnement {fcfa(rf_e)} + investissement {fcfa(ri_e)} − reports {fcfa(rep_e)} FCFA.")
        if a_propres:
            ajouter("IND-03", propres, "Chapitres 70 à 74 des recettes de fonctionnement réalisées.")
        if a_fdd or a_fect:
            ajouter("IND-04", fdd + fect, f"FDD (chap. 75) {fcfa(fdd)} + FECT (chap. 10) {fcfa(fect)} FCFA.")
            if rec_e > 0:
                ajouter("IND-05", 100 * (fdd + fect) / rec_e, f"{fcfa(fdd + fect)} / {fcfa(rec_e)} FCFA.")
        if rec_p > 0:
            ajouter("IND-06", 100 * rec_e / rec_p, f"{fcfa(rec_e)} réalisés / {fcfa(rec_p)} prévus (hors reports).")
        if dep_p > 0:
            ajouter("IND-07", 100 * dep_e / dep_p, f"{fcfa(dep_e)} exécutés / {fcfa(dep_p)} de crédits.")
        if pop and (a4 or di_e):
            source = f" ({pop.get('source_edition') or pop.get('observation_type') or ''})".replace(" ()", "")
            ajouter("IND-08", di_e / pop["population"],
                    f"{fcfa(di_e)} FCFA / population {pop['year']}{source} {fcfa(pop['population'])} hab.")
        elif "IND-08" in codes:
            ligne_detail["motif"] = "IND-08 non calculé : population de référence absente"

        # Ratios de structure (étude de faisabilité ONDDL 2014, annexe 7)
        rep_f = _chap(groupe, "fonctionnement", "recettes", {"12"}, "amount_executed")[0]
        rrf = rf_e - rep_f                                   # recettes réelles de fonctionnement
        if a1 and rrf > 0 and (a4 or di_e):
            ajouter("IND-13", 100 * di_e / rrf, f"{fcfa(di_e)} investis / {fcfa(rrf)} de recettes réelles de fonctionnement (hors reports).")
        if dep_e > 0 and (a3 or a4):
            ajouter("IND-14", 100 * di_e / dep_e, f"{fcfa(di_e)} d’investissement / {fcfa(dep_e)} de dépenses exécutées.")
            ajouter("IND-15", 100 * df_e / dep_e, f"{fcfa(df_e)} de fonctionnement / {fcfa(dep_e)} de dépenses exécutées.")
        if rec_e > 0 and a_fdd:
            ajouter("IND-16", 100 * fdd / rec_e, f"FDD (chap. 75) {fcfa(fdd)} / {fcfa(rec_e)} de recettes réalisées.")
        if rec_e > 0 and a_propres:
            ajouter("IND-17", 100 * propres / rec_e, f"Ressources propres (chap. 70 à 74) {fcfa(propres)} / {fcfa(rec_e)} de recettes réalisées.")
        ligne_detail.update(recettes_reelles_fonctionnement=rrf, depenses_fonctionnement=df_e)
        detail.append(ligne_detail)
    return valeurs, detail


def classeur(valeurs: list[dict], detail: list[dict] | None = None, region: str = "", catalogue: list[dict] | None = None) -> bytes:
    """Classeur au gabarit indicateurs. Sans valeurs, c'est le gabarit vierge de saisie."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Valeurs"
    ws.append(EN_TETES)
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="1F4E79")
    for v in valeurs:
        ws.append([region, v["collectivite"], v.get("identifiant"), v["code"], v["annee"], v.get("valeur"),
                   v.get("modalite"), v.get("preuve"), v.get("date"), v.get("note")])
    for col, largeur in zip("ABCDEFGHIJ", (14, 26, 12, 14, 8, 16, 14, 40, 14, 60)):
        ws.column_dimensions[col].width = largeur
    ws.freeze_panes = "A2"
    if detail is not None:
        wd = wb.create_sheet("Calcul")
        cles = ["collectivite", "identifiant", "annee", "lignes", "recettes_realisees", "recettes_prevues", "reports_deduits",
                "ressources_propres", "fdd", "fect", "depenses_executees", "credits", "investissement_execute",
                "recettes_reelles_fonctionnement", "depenses_fonctionnement", "population", "annee_population", "motif"]
        wd.append(cles)
        for c in wd[1]:
            c.font = Font(bold=True)
        for d in detail:
            wd.append([d.get(k) for k in cles])
        wd.freeze_panes = "A2"
    if catalogue:
        wc = wb.create_sheet("Catalogue")
        wc.append(["Code", "Indicateur", "Mode", "Type de valeur", "Modalités admises", "Unité", "Règle"])
        for c in wc[1]:
            c.font = Font(bold=True)
        for i in catalogue:
            wc.append([i["code"], i["label"], i.get("mode"), i.get("value_type"),
                       ", ".join(m["value"] for m in i.get("categories") or []), i.get("unit"), i.get("formule")])
        for col, largeur in zip("ABCDEFG", (10, 38, 10, 12, 30, 12, 90)):
            wc.column_dimensions[col].width = largeur
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()
