#!/usr/bin/env python3
"""Fabrique les classeurs fictifs de la démonstration, au format des synthèses régionales.

Les classeurs produits sont versionnés : ce script ne sert qu'à les refaire.
Tirage fixe : deux exécutions donnent les mêmes montants.

    pip install openpyxl && python demo/generer-classeurs.py

  demo/synthese/    Kolda, Sédhiou, Ziguinchor : chargés et publiés par « make demo »
  demo/a-importer/  Kaffrine : fichier volontairement imparfait, à déposer dans l'espace gestion
"""
import json
import random
import unicodedata
from pathlib import Path

import openpyxl

ICI = Path(__file__).resolve().parent
ANNEES = [2020, 2021, 2022, 2023, 2024]
MENTION = "DONNÉES FICTIVES – démonstration de l'Observatoire ONDDL"
alea = random.Random(2026)

# (section, sens) -> [(chapitre, libellé, part de la recette de base)]
CHAPITRES = [
    ("RECETTES FONCTIONNEMENT", [(70, "Produits de l'exploitation", .06), (71, "Produits domaniaux", .10), (72, "Impôts locaux", .22),
                                 (73, "Taxes municipales", .14), (74, "Produits divers", .05), (75, "Fonds de dotation de la décentralisation", .43)]),
    ("DEPENSES FONCTIONNEMENT", [(61, "Personnel", .38), (63, "Entretien et fournitures", .20), (65, "Santé, éducation, action sociale", .27)]),
    ("RECETTES INVESTISSEMENT", [(10, "Fonds d'équipement des collectivités territoriales", .45), (14, "Autres subventions", .12)]),
    ("DEPENSES INVESTISSEMENT", [(21, "Acquisitions", .14), (23, "Travaux", .38)]),
]


def maj(nom: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", nom) if unicodedata.category(c) != "Mn").upper()


def arrondi(v: float) -> int:
    return int(round(v / 1000) * 1000)


def finances(region: dict, dossier: Path, imparfait: bool = False) -> None:
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    communes = [c for d in region["departements"] for c in d["communes"]]
    for rang, commune in enumerate(communes):
        ws = wb.create_sheet(commune)
        ws.append([commune] + [x for a in ANNEES for x in (a, None)])
        ws.append([MENTION] + ["PRÉVU", "EXÉCUTÉ"] * len(ANNEES))
        base, effort = alea.uniform(90e6, 420e6), alea.uniform(.62, .95)
        for section, chapitres in CHAPITRES:
            ws.append([section])
            depense = section.startswith("DEPENSES")
            totaux = [0] * (2 * len(ANNEES))
            for code, libelle, part in chapitres:
                ligne = []
                for i in range(len(ANNEES)):
                    prevu = arrondi(base * part * 1.05 ** i * alea.uniform(.9, 1.1))
                    execute = arrondi(prevu * min(.98 if depense else 1.08, effort * alea.uniform(.88, 1.12)))
                    ligne += [prevu, execute]
                totaux = [t + v for t, v in zip(totaux, ligne)]
                ws.append([f"Chap. {code} – {libelle}", *ligne])
            ws.append([f"TOTAL {section}", *totaux])
        ws.column_dimensions["A"].width = 52
        if imparfait and rang == 0:
            ws["B4"] = "12 500 000 F CFA"                 # montant saisi en texte
            ws["C10"] = ws["C10"].value + 3_000_000       # total qui ne correspond plus à ses chapitres
        if imparfait and rang == 1:
            for l in range(4, 11):                        # un zéro de trop sur l'exercice 2023
                ws.cell(l, 8).value *= 10
                ws.cell(l, 9).value *= 10
        if imparfait and rang == 2:
            ws.title = "Commune introuvable"              # libellé absent du référentiel
    wb.save(dossier / f"SYNTHESE {maj(region['nom'])} FL.xlsx")


def repartir(total: int, parts: list[float]) -> list[int]:
    v = [int(total * p) for p in parts]
    v[0] += total - sum(v)
    return v


def gouvernance(region: dict, dossier: Path) -> None:
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    for commune in (c for d in region["departements"] for c in d["communes"]):
        agents, elus, femmes = alea.randint(14, 70), alea.choice([40, 46, 50, 56]), alea.uniform(.38, .5)
        colonnes = []
        for i in range(len(ANNEES)):
            n = agents + i * alea.randint(0, 2)
            sexe, age = repartir(n, [.62, .38]), repartir(n, [.45, .35, .20])
            contrat = repartir(n, [.35, .40, .25])
            ef = int(elus * femmes)
            deliberations, naissances = alea.randint(9, 28), alea.randint(260, 900)
            colonnes.append([
                ("Personnel", "Effectif personnel Hommes", sexe[0]), ("Personnel", "Effectif personnel Femmes", sexe[1]),
                ("Personnel", "Total personnel hommes et femmes", n),
                ("Personnel", "Nbre personnel < de 35 ans", age[0]), ("Personnel", "Nbre personnel 35 à 50 ans", age[1]),
                ("Personnel", "Nbre personnel > de 50 ans", None), ("Personnel", "Nombre d'agents ayant un CDI", contrat[0]),
                ("Personnel", "Nombre d'agents ayant un CDD", contrat[1]), ("Personnel", "Nombre d'agents temporaires", contrat[2]),
                ("Élus", "Nombre total de conseillers", elus), ("Élus", "Nombre élus hommes", elus - ef), ("Élus", "Nombre élus femmes", ef),
                ("Élus", "Total hommes et femmes", elus),
                ("Conseil", "Nbre sessions tenues par an", alea.randint(2, 5)),
                ("Conseil", "Nombre de délibérations soumises à l'approbation", deliberations),
                ("Conseil", "Nombre de délibérations rejetées", alea.randint(0, 2)),
                ("Pourcentage d'enfants enregistrés à l'état civil", "Numérateur", int(naissances * alea.uniform(.6, .96))),
                ("Pourcentage d'enfants enregistrés à l'état civil", "Dénominateur", naissances),
                ("Transferts", "Montant FDD", arrondi(alea.uniform(25e6, 90e6))), ("Transferts", "Montant FECT", arrondi(alea.uniform(20e6, 80e6))),
            ])
        ws = wb.create_sheet(commune)
        ws.append([MENTION, None, commune, *ANNEES])
        precedent = None
        for k, (contexte, libelle, _) in enumerate(colonnes[0]):
            if libelle.startswith("Nbre personnel"):      # ventilation par âge : non fournie dans la démonstration
                continue
            ws.append([None, contexte if contexte != precedent else None, libelle, *[c[k][2] for c in colonnes]])
            precedent = contexte
        ws["A120"] = "Fin du gabarit"                      # l'importeur ignore une feuille de moins de 100 lignes
        ws.column_dimensions["C"].width = 52
    wb.save(dossier / f"Synthese_Reg_{maj(region['nom']).capitalize()}.xlsx")


if __name__ == "__main__":
    regions = {r["nom"]: r for r in json.loads((ICI / "territoires.json").read_text(encoding="utf-8"))["regions"]}
    publies, a_importer = ICI / "synthese", ICI / "a-importer"
    publies.mkdir(exist_ok=True)
    a_importer.mkdir(exist_ok=True)
    for nom in ("Kolda", "Sédhiou", "Ziguinchor"):
        finances(regions[nom], publies)
        gouvernance(regions[nom], publies)
    finances(regions["Kaffrine"], a_importer, imparfait=True)
    print("Classeurs de démonstration écrits dans demo/synthese et demo/a-importer")
