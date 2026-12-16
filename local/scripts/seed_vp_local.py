"""Vérifie les jetons locaux et le référentiel, puis lance une génération complète des instantanés
et attend qu'elle aboutisse.

Le schéma et les données du faux vie-publique ne sont pas créés ici : ils viennent des scripts
vie-publique/*.mjs (« make vp-local », accès vie-publique requis) ou de la démonstration (« make demo »).

Lancement : make seed
"""
from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

import httpx

VP = os.environ["VP_API_URL"].rstrip("/")
TOKEN = os.environ["VP_READ_TOKEN"]  # en local : jeton administrateur du faux vie-publique
DONNEES_TOKEN = os.environ["DONNEES_TOKEN"]
ATELIER = os.environ.get("DIRECTUS_URL", "http://directus:8055").rstrip("/")
ATELIER_TOKEN = os.environ.get("DIRECTUS_TOKEN", "")
ADMIN_EMAIL = os.environ.get("LOCAL_ADMIN_EMAIL", "")
ADMIN_PASSWORD = os.environ.get("LOCAL_ADMIN_PASSWORD", "")
MANIFESTE = Path(os.environ.get("INSTANTANES_DIR", "/data/instantanes")) / "manifest.json"
DELAI = 300  # secondes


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


def verifier_referentiel() -> None:
    """Sans collections ou sans territoires, la génération échouerait ou produirait un site vide."""
    conseil = ("Sans accès à vie-publique : « make demo » (données fictives). "
               "Avec un accès : « make vp-local », après avoir renseigné CMS_API_URL et CMS_API_KEY dans .env.local.")
    entetes = {"Authorization": f"Bearer {TOKEN}"}
    for collection in ("geo_entities", "obs_indicators"):
        # Directus répond 403 pour une collection absente
        if httpx.get(f"{VP}/items/{collection}", params={"limit": 1}, headers=entetes, timeout=15).status_code != 200:
            raise SystemExit(f"Collection « {collection} » absente ou illisible dans vie-publique.\n{conseil}")
    if not httpx.get(f"{VP}/items/geo_entities", params={"limit": 1}, headers=entetes, timeout=15).json()["data"]:
        raise SystemExit(f"Le référentiel de vie-publique ne contient aucun territoire : le site serait vide.\n{conseil}")
    print("  = territoires présents")


def attendre_service(url: str = "http://127.0.0.1:8000/health", delai: int = 60) -> None:
    """Le service peut démarrer juste après « make up » : on attend qu'il réponde."""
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


def manifeste() -> dict:
    try:
        return json.loads(MANIFESTE.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def lancer_instantanes() -> None:
    attendre_service()
    avant = manifeste().get("genere_le")
    r = httpx.post("http://127.0.0.1:8000/instantanes/regenerer", json={},
                   headers={"Authorization": f"Bearer {DONNEES_TOKEN}"}, timeout=30)
    r.raise_for_status()
    fin = time.time() + DELAI
    while time.time() < fin:
        m = manifeste()
        if m.get("genere_le") not in (None, avant):
            print(f"  + instantanés générés : {m['collectivites_mises_a_jour']} collectivités")
            return
        time.sleep(1)
    raise SystemExit(f"Aucun instantané produit après {DELAI} s : la génération a échoué. Voir « make logs s=donnees ».")


if __name__ == "__main__":
    try:
        print("Jetons")
        assurer_jeton("faux vie-publique", VP, TOKEN)
        if ATELIER_TOKEN:
            assurer_jeton("atelier", ATELIER, ATELIER_TOKEN)
        print("Référentiel")
        verifier_referentiel()
        print("Instantanés")
        lancer_instantanes()
    except httpx.HTTPStatusError as err:
        print(f"Erreur {err.response.status_code} sur {err.request.url}\n{err.response.text}", file=sys.stderr)
        sys.exit(1)
