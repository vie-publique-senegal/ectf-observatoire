"""Vérifie les jetons locaux puis lance une génération complète des instantanés.

Le schéma et les données du faux vie-publique ne sont plus créés ici : ils viennent
des scripts vie-publique/*.mjs (réplique du schéma réel, copie du référentiel de
l'instance de test, collections obs_*). Voir « make vp-local ».

Lancement : make seed
"""
from __future__ import annotations

import os
import random
import sys

import httpx

VP = os.environ["VP_API_URL"].rstrip("/")
TOKEN = os.environ["VP_READ_TOKEN"]  # en local : jeton administrateur du faux vie-publique
DONNEES_TOKEN = os.environ["DONNEES_TOKEN"]
SOURCE_DEMO = "Démo locale – valeurs fictives"
ATELIER = os.environ.get("DIRECTUS_URL", "http://directus:8055").rstrip("/")
ATELIER_TOKEN = os.environ.get("DIRECTUS_TOKEN", "")
ADMIN_EMAIL = os.environ.get("LOCAL_ADMIN_EMAIL", "")
ADMIN_PASSWORD = os.environ.get("LOCAL_ADMIN_PASSWORD", "")

api = httpx.Client(base_url=VP, headers={"Authorization": f"Bearer {TOKEN}"}, timeout=30)

PK = {"field": "id", "type": "integer", "meta": {"hidden": True, "readonly": True},
      "schema": {"is_primary_key": True, "has_auto_increment": True}}


def champ(nom: str, type_: str, **meta) -> dict:
    return {"field": nom, "type": type_, "meta": {"interface": "input", **meta}, "schema": {}}


def m2o(nom: str) -> dict:
    return {"field": nom, "type": "integer",
            "meta": {"interface": "select-dropdown-m2o", "special": ["m2o"]}, "schema": {}}


SCHEMA: dict[str, tuple[list[dict], dict[str, str]]] = {
    # collection: (champs, {champ_m2o: collection_liée})
    "regions": ([champ("nom", "string"), champ("code_officiel", "string")], {}),
    "departements": ([champ("nom", "string"), m2o("region"), champ("code_officiel", "string")], {"region": "regions"}),
    "collectivites": ([champ("nom", "string"), champ("slug", "string"), champ("statut", "string"),
                       m2o("region"), m2o("departement"), champ("population_2023", "integer"),
                       champ("code_officiel", "string")],
                      {"region": "regions", "departement": "departements"}),
    "obs_indicateurs": ([champ("code", "string"), champ("libelle", "string"), champ("theme", "string"),
                         champ("unite", "string")], {}),
    "obs_valeurs": ([m2o("collectivite"), m2o("indicateur"), champ("annee", "integer"), champ("valeur", "float"),
                     champ("source", "string"), champ("ref_observatoire", "string"), champ("version", "integer")],
                    {"collectivite": "collectivites", "indicateur": "obs_indicateurs"}),
    "obs_finances": ([m2o("collectivite"), champ("annee", "integer"), champ("section", "string"),
                      champ("nature", "string"), champ("prevu", "float"), champ("realise", "float"),
                      champ("ref_observatoire", "string"), champ("version", "integer")],
                     {"collectivite": "collectivites"}),
    "obs_gouvernance": ([m2o("collectivite"), champ("annee", "integer"), champ("sessions_tenues", "integer"),
                         champ("date_vote_budget", "date"), champ("compte_administratif", "boolean"),
                         champ("ref_observatoire", "string"), champ("version", "integer")],
                        {"collectivite": "collectivites"}),
    "obs_population": ([m2o("collectivite"), champ("annee", "integer"), champ("valeur", "integer"),
                       champ("source", "string")], {"collectivite": "collectivites"}),
    "obs_agg_national": ([m2o("indicateur"), champ("annee", "integer"), champ("valeur", "float")],
                         {"indicateur": "obs_indicateurs"}),
}


def assurer_jeton(nom: str, url: str, jeton: str) -> None:
    """Vérifie le jeton statique ; s'il est refusé, se connecte avec le compte
    administrateur et le pose sur ce compte (cas d'un premier démarrage interrompu)."""
    if httpx.get(f"{url}/users/me", headers={"Authorization": f"Bearer {jeton}"}, timeout=15).status_code == 200:
        print(f"  = {nom} : jeton valide")
        return
    if not (ADMIN_EMAIL and ADMIN_PASSWORD):
        raise SystemExit(f"{nom} : jeton refusé et identifiants admin absents (LOCAL_ADMIN_EMAIL / LOCAL_ADMIN_PASSWORD)")
    r = httpx.post(f"{url}/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}, timeout=15)
    if r.status_code != 200:
        raise SystemExit(f"{nom} : connexion admin impossible ({r.status_code}). "
                         "Le compte ne correspond pas à .env.local : lancer make reset puis make up.")
    acces = r.json()["data"]["access_token"]
    httpx.patch(f"{url}/users/me", json={"token": jeton},
                headers={"Authorization": f"Bearer {acces}"}, timeout=15).raise_for_status()
    print(f"  + {nom} : jeton statique posé sur le compte administrateur")


def creer_schema() -> None:
    for collection, (champs, relations) in SCHEMA.items():
        if api.get(f"/collections/{collection}").status_code == 200:
            print(f"  = {collection} existe déjà")
            continue
        r = api.post("/collections", json={"collection": collection, "meta": {"icon": "dataset"},
                                           "schema": {}, "fields": [PK, *champs]})
        r.raise_for_status()
        for champ_m2o, liee in relations.items():
            api.post("/relations", json={"collection": collection, "field": champ_m2o,
                                         "related_collection": liee}).raise_for_status()
        print(f"  + {collection}")


def creer(collection: str, lignes: list[dict]) -> list[dict]:
    r = api.post(f"/items/{collection}", json=lignes)
    r.raise_for_status()
    return r.json()["data"]


def inserer_demo() -> None:
    if api.get("/items/collectivites", params={"limit": 1}).json()["data"]:
        print("  = données déjà présentes, insertion ignorée")
        return
    rnd = random.Random(2026)

    pilote = {
        "Kolda": ["Kolda", "Vélingara", "Médina Yoro Foulah"],
        "Sédhiou": ["Sédhiou", "Bounkiling", "Goudomp"],
        "Ziguinchor": ["Ziguinchor", "Bignona", "Oussouye"],
    }
    regions = creer("regions", [{"nom": r} for r in pilote])
    id_region = {r["nom"]: r["id"] for r in regions}
    deps = creer("departements", [{"nom": d, "region": id_region[r]} for r, ds in pilote.items() for d in ds])
    cts = creer("collectivites", [
        {"nom": d["nom"], "slug": d["nom"].lower().replace(" ", "-").replace("é", "e"), "statut": "Commune",
         "region": d["region"], "departement": d["id"], "population_2023": rnd.randint(20_000, 200_000)}
        for d in deps
    ])
    inds = creer("obs_indicateurs", [
        {"code": "IND-01", "libelle": "Budget réalisé par habitant", "theme": "Finances", "unite": "FCFA/hab"},
        {"code": "IND-02", "libelle": "Taux d'exécution des recettes", "theme": "Finances", "unite": "%"},
        {"code": "IND-03", "libelle": "Sessions du conseil tenues", "theme": "Gouvernance", "unite": "nombre"},
    ])
    annees = [2021, 2022, 2023]
    valeurs, finances, gouv = [], [], []
    for ct in cts:
        for a in annees:
            ref = f"demo-{ct['id']}-{a}"
            valeurs += [
                {"collectivite": ct["id"], "indicateur": inds[0]["id"], "annee": a, "valeur": rnd.randint(2_000, 15_000),
                 "source": SOURCE_DEMO, "ref_observatoire": f"{ref}-01", "version": 1},
                {"collectivite": ct["id"], "indicateur": inds[1]["id"], "annee": a, "valeur": round(rnd.uniform(40, 95), 1),
                 "source": SOURCE_DEMO, "ref_observatoire": f"{ref}-02", "version": 1},
                {"collectivite": ct["id"], "indicateur": inds[2]["id"], "annee": a, "valeur": rnd.randint(1, 4),
                 "source": SOURCE_DEMO, "ref_observatoire": f"{ref}-03", "version": 1},
            ]
            prevu = rnd.randint(200, 900) * 1_000_000
            finances.append({"collectivite": ct["id"], "annee": a, "section": "fonctionnement", "nature": "recettes",
                             "prevu": prevu, "realise": round(prevu * rnd.uniform(0.4, 0.95)),
                             "ref_observatoire": f"{ref}-fin", "version": 1})
            gouv.append({"collectivite": ct["id"], "annee": a, "sessions_tenues": rnd.randint(1, 4),
                         "date_vote_budget": f"{a}-03-{rnd.randint(10, 31)}", "compte_administratif": rnd.random() > 0.3,
                         "ref_observatoire": f"{ref}-gouv", "version": 1})
    creer("obs_valeurs", valeurs)
    creer("obs_finances", finances)
    creer("obs_gouvernance", gouv)
    creer("obs_population", [{"collectivite": ct["id"], "annee": 2023, "valeur": ct["population_2023"],
                               "source": SOURCE_DEMO} for ct in cts])
    creer("obs_agg_national", [
        {"indicateur": ind["id"], "annee": a,
         "valeur": round(sum(v["valeur"] for v in valeurs if v["indicateur"] == ind["id"] and v["annee"] == a) / len(cts), 1)}
        for ind in inds for a in annees
    ])
    print(f"  + {len(cts)} collectivités, {len(valeurs)} valeurs, {len(finances)} lignes financières")


def attendre_service(url: str = "http://127.0.0.1:8000/health", delai: int = 60) -> None:
    """Le service peut démarrer juste après « make up » : on attend qu'il réponde."""
    import time
    fin = time.time() + delai
    while True:
        try:
            if httpx.get(url, timeout=2).status_code == 200:
                return
        except httpx.HTTPError:
            pass
        if time.time() > fin:
            raise SystemExit("Service de données injoignable après 60 s : voir « make logs s=donnees ».")
        time.sleep(1)


def lancer_instantanes() -> None:
    attendre_service()
    r = httpx.post("http://127.0.0.1:8000/instantanes/regenerer", json={},
                   headers={"Authorization": f"Bearer {DONNEES_TOKEN}"}, timeout=30)
    r.raise_for_status()
    print("  génération lancée : https://data.observatoire.orb.local/instantanes/manifest.json")


if __name__ == "__main__":
    try:
        print("Jetons")
        assurer_jeton("faux vie-publique", VP, TOKEN)
        if ATELIER_TOKEN:
            assurer_jeton("atelier", ATELIER, ATELIER_TOKEN)
        print("Instantanés")
        lancer_instantanes()
    except httpx.HTTPStatusError as err:
        print(f"Erreur {err.response.status_code} sur {err.request.url}\n{err.response.text}", file=sys.stderr)
        sys.exit(1)
