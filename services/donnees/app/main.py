"""Service de données de l'Observatoire.

Rôles :
  1. Import et contrôles des fichiers Excel déposés dans l'atelier (appelé par un Flow).
  2. Envoi des lignes validées vers les collections obs_* de vie-publique (appelé par un Flow).
  3. Génération des instantanés JSON à partir de l'API vie-publique (appelé par un Flow
     déclenché par le webhook de vie-publique après chaque recalcul).

Le service n'est jamais exposé publiquement : seuls les Flows de l'atelier l'appellent,
avec le jeton DONNEES_TOKEN.
"""
from __future__ import annotations

import json
import logging
import os
import tempfile
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
from fastapi import BackgroundTasks, Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel

log = logging.getLogger("donnees")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
# Une ligne par requête HTTP noie les journaux : seulement les avertissements.
logging.getLogger("httpx").setLevel(logging.WARNING)

DONNEES_TOKEN = os.environ["DONNEES_TOKEN"]
DIRECTUS_URL = os.environ.get("DIRECTUS_URL", "http://directus:8055").rstrip("/")
DIRECTUS_TOKEN = os.environ["DIRECTUS_TOKEN"]
VP_API_URL = os.environ["VP_API_URL"].rstrip("/")
VP_READ_TOKEN = os.environ["VP_READ_TOKEN"]
VP_WRITE_TOKEN = os.environ.get("VP_WRITE_TOKEN", "")   # compte « Observatoire – envoi »
INSTANTANES_DIR = Path(os.environ.get("INSTANTANES_DIR", "/data/instantanes"))
# Lien public d'un document dans vie-publique, affiché sur le site. Gabarit : {fichier} (directus_files.id
# de la copie), {id} (documents.id), {slug}. Par défaut : le fichier servi par l'API publique de vie-publique.
VP_PUBLIC_URL = os.environ.get("VP_PUBLIC_URL", "").rstrip("/")
VP_LIEN_DOCUMENT = os.environ.get("VP_LIEN_DOCUMENT") or "{vp}/assets/{fichier}"

# Noms des collections vie-publique : à confirmer à l'audit du schéma (phase 0).
# Modèle vie-publique : référentiel geo_* (ref-geo) + collections obs_* déposées par l'Observatoire.
NIVEAUX_REFERENTIEL = "region,departement,arrondissement,commune,ville"
NIVEAUX_COLLECTIVITES = "commune,ville,departement"   # collectivités territoriales
OBS_PAR_ENTITE = ["obs_indicator_values", "obs_finances", "obs_governance"]
LOT = 100  # collectivités par requête de filtre

if os.environ.get("SENTRY_DSN"):
    import sentry_sdk

    sentry_sdk.init(dsn=os.environ["SENTRY_DSN"], environment=os.environ.get("ENVIRONNEMENT"))

app = FastAPI(title="ONDDL – service de données", docs_url=None, redoc_url=None)


def verifier_jeton(authorization: str = Header(default="")) -> None:
    if authorization != f"Bearer {DONNEES_TOKEN}":
        raise HTTPException(status_code=401, detail="jeton invalide")


# --------------------------------------------------------------------------- utilitaires
def _client(base: str, token: str) -> httpx.Client:
    return httpx.Client(base_url=base, headers={"Authorization": f"Bearer {token}"}, timeout=60)


def _items(client: httpx.Client, collection: str, params: dict[str, Any]) -> list[dict]:
    r = client.get(f"/items/{collection}", params={"limit": -1, **params})
    r.raise_for_status()
    return r.json()["data"]


def _ecrire_json(chemin: Path, contenu: Any) -> None:
    """Écriture atomique : le CDN ne sert jamais un fichier à moitié écrit."""
    chemin.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", dir=chemin.parent, delete=False, suffix=".tmp", encoding="utf-8") as f:
        json.dump(contenu, f, ensure_ascii=False, separators=(",", ":"))
        tmp = f.name
    os.chmod(tmp, 0o644)
    os.replace(tmp, chemin)


# --------------------------------------------------------------------------- santé
@app.get("/health")
def health() -> dict:
    return {"statut": "ok"}


# --------------------------------------------------------------------------- import
class DemandeImport(BaseModel):
    import_id: str


@app.post("/imports", status_code=202, dependencies=[Depends(verifier_jeton)])
def lancer_import(demande: DemandeImport, taches: BackgroundTasks) -> dict:
    taches.add_task(traiter_import, demande.import_id)
    return {"accepte": demande.import_id}


CHAMPS_FINANCES = ["entity", "year", "section", "flow", "nature_code", "nature_label", "amount_planned", "amount_executed"]
# Gouvernance : champs écrits par l'import, puis champs envoyés (les trois du milieu se saisissent à la main)
CHAMPS_GOUVERNANCE_IMPORT = ["entity", "year", "council_sessions_held", "extra_indicators"]
CHAMPS_GOUVERNANCE = ["entity", "year", "council_sessions_held", "council_sessions_required", "budget_vote_date",
                      "administrative_account_adopted", "extra_indicators"]
# Thème d'un import -> collection de lignes de l'atelier et champs que l'import écrit
CHAMPS_VALEURS = ["entity", "indicator", "year", "value", "value_code", "evidence_url", "evidence_date", "note"]
THEMES = {
    "finances": ("atelier_lignes_finances", CHAMPS_FINANCES),
    "gouvernance": ("atelier_lignes_gouvernance", CHAMPS_GOUVERNANCE_IMPORT),
    "indicateurs": ("atelier_lignes_valeurs", CHAMPS_VALEURS),
}
CHAMPS_CATALOGUE = "id,code,label,theme,unit,mode,value_type,categories,formule,limites,source_visee,periodicity,aggregation,borne_min,seuil_alerte,etat"


def _importeur(theme: str):
    from .importeurs import finances, gouvernance, indicateurs
    return {"finances": finances, "gouvernance": gouvernance, "indicateurs": indicateurs}[theme]


def traiter_import(import_id) -> dict:
    """Lit le fichier d'un import, rattache les lignes aux collectivités, les écrit en brouillon
    avec leurs anomalies. Rejouable : un nouveau passage remplace les anomalies de l'import, met
    à jour les lignes encore en brouillon ou « à valider », supprime celles de ces lignes que le
    fichier ne contient plus ; il ne touche jamais une ligne validée ou rejetée (une différence
    est signalée)."""
    from collections import Counter

    from .importeurs.commun import Resolveur

    with _client(DIRECTUS_URL, DIRECTUS_TOKEN) as atelier:
        imp = atelier.get(f"/items/atelier_imports/{import_id}").raise_for_status().json()["data"]
        atelier.patch(f"/items/atelier_imports/{import_id}", json={"statut": "en_traitement"}).raise_for_status()
        try:
            if imp["theme"] not in THEMES:
                raise ValueError(f"Thème « {imp['theme']} » : importeur pas encore disponible.")
            collection, champs = THEMES[imp["theme"]]
            if not imp.get("region"):
                raise ValueError("Région non renseignée sur l'import : elle délimite le rapprochement des libellés.")
            if not imp.get("document") and not imp.get("source_document"):
                raise ValueError("Document source non renseigné sur l'import : le choisir dans le catalogue (Contenus › Documents).")
            contenu = atelier.get(f"/assets/{imp['fichier']}").raise_for_status().content

            entites = {e["id"]: e for e in _items(atelier, "miroir_entites", {"fields": "id,slug,level,name_current,parent"})}
            if not entites:
                raise ValueError("Miroir du référentiel vide : lancer la synchronisation (make miroir).")
            resolveur = Resolveur(
                entites,
                _items(atelier, "miroir_noms", {"fields": "entity,name"}),
                _items(atelier, "atelier_correspondances", {"fields": "perimetre,libelle_source,libelle_normalise,entity"}),
            )
            catalogue = {i["code"]: i for i in _items(atelier, "atelier_indicateurs", {"fields": CHAMPS_CATALOGUE})}
            lu = _importeur(imp["theme"]).lire(contenu, imp["region"], resolveur, edition=imp.get("source_edition"),
                                               indicateurs=catalogue)

            # Lignes : création, mise à jour des brouillons, protection des lignes arrêtées
            uks = list(lu.lignes)
            existantes = {}
            for i in range(0, len(uks), LOT):
                for l in _items(atelier, collection, {
                        "fields": "id,uk,etat,document,source_document,source_edition," + ",".join(champs),
                        "filter[uk][_in]": ",".join(uks[i : i + LOT])}):
                    existantes[l["uk"]] = l
            a_creer, a_modifier, protegees = [], [], 0
            for uk, l in lu.lignes.items():
                donnees = l.donnees()
                ex = existantes.get(uk)
                if ex is None:
                    a_creer.append({**donnees, "uk": uk, "import": imp["id"], "ligne_source": l.ligne_source,
                                    "etat": "brouillon", "document": imp.get("document"),
                                    "source_document": imp.get("source_document"), "source_edition": imp["source_edition"]})
                elif ex["etat"] in ("brouillon", "a_valider"):
                    # source modifiée sur l'import (ex. bon document vie-publique) : les lignes suivent
                    meme_source = (ex.get("document"), ex.get("source_document"), ex.get("source_edition")) == (
                        imp.get("document"), imp.get("source_document"), imp["source_edition"])
                    if meme_source and all(_egal(ex.get(c), donnees[c]) for c in champs):
                        continue
                    a_modifier.append({"id": ex["id"], **donnees, "import": imp["id"], "ligne_source": l.ligne_source,
                                       "document": imp.get("document"), "source_document": imp.get("source_document"),
                                       "source_edition": imp["source_edition"]})
                elif not all(_egal(ex.get(c), donnees[c]) for c in champs):
                    protegees += 1
                    ecarts = [c for c in champs if not _egal(ex.get(c), donnees[c])]
                    lu.anomalie("alerte", "LIGNE_ARRETEE_MODIFIEE",
                                f"Ligne déjà « {ex['etat']} » : le fichier porte d'autres valeurs ({', '.join(ecarts)}). "
                                "Elle n'est pas modifiée.", l.feuille, l.ligne_source, uk)
            for i in range(0, len(a_creer), LOT):
                atelier.post(f"/items/{collection}", json=a_creer[i : i + LOT]).raise_for_status()
            for i in range(0, len(a_modifier), LOT):
                atelier.patch(f"/items/{collection}", json=a_modifier[i : i + LOT]).raise_for_status()

            # Lignes de cet import encore modifiables que le fichier ne contient plus (feuille
            # retirée, libellé de source corrigé…) : supprimées. Les lignes arrêtées restent.
            orphelines = [l["id"] for l in _items(atelier, collection, {
                "fields": "id,uk", "filter[import][_eq]": imp["id"], "filter[etat][_in]": "brouillon,a_valider"})
                if l["uk"] not in lu.lignes]
            for i in range(0, len(orphelines), LOT):
                atelier.request("DELETE", f"/items/{collection}", json=orphelines[i : i + LOT]).raise_for_status()

            # Anomalies : celles du passage précédent sont remplacées
            anciennes = [a["id"] for a in _items(atelier, "atelier_anomalies", {"fields": "id", "filter[import][_eq]": imp["id"]})]
            for i in range(0, len(anciennes), LOT):
                atelier.request("DELETE", "/items/atelier_anomalies", json=anciennes[i : i + LOT]).raise_for_status()
            ids = {}
            for i in range(0, len(uks), LOT):
                for l in _items(atelier, collection, {"fields": "id,uk", "filter[uk][_in]": ",".join(uks[i : i + LOT])}):
                    ids[l["uk"]] = l["id"]
            anomalies = [{"import": imp["id"], "gravite": a["gravite"], "code": a["code"], "message": a["message"],
                          "ligne_source": a.get("ligne_source"), "collection_cible": collection,
                          "ligne_id": ids.get(a.get("uk")), "statut": "ouverte"} for a in lu.anomalies]
            for i in range(0, len(anomalies), LOT):
                atelier.post("/items/atelier_anomalies", json=anomalies[i : i + LOT]).raise_for_status()

            codes = Counter(f"{a['gravite']}:{a['code']}" for a in lu.anomalies)
            rapport = {"collectivites": len({l.entity for l in lu.lignes.values()}),
                       "annees": sorted({l.year for l in lu.lignes.values()}),
                       "creees": len(a_creer), "mises_a_jour": len(a_modifier), "supprimees": len(orphelines),
                       "lignes_arretees_divergentes": protegees, "anomalies": dict(codes), "feuilles": lu.feuilles}
            atelier.patch(f"/items/atelier_imports/{import_id}", json={
                "statut": "controle", "lignes_lues": len(lu.lignes), "lignes_ecrites": len(a_creer) + len(a_modifier),
                "lignes_rejetees": protegees, "anomalies_bloquantes": sum(1 for a in lu.anomalies if a["gravite"] == "bloquante"),
                "rapport": rapport}).raise_for_status()
            log.info("import %s (%s) traité : %s", import_id, imp["theme"],
                     {k: rapport[k] for k in ("collectivites", "creees", "mises_a_jour", "supprimees")})
            return rapport
        except Exception as err:  # l'import passe en erreur, le détail est dans son rapport
            log.exception("import %s en erreur", import_id)
            atelier.patch(f"/items/atelier_imports/{import_id}", json={"statut": "erreur", "rapport": {"erreur": str(err)}})
            return {"erreur": str(err)}


def _egal(a, b) -> bool:
    """Égalité tolérante aux représentations Directus : « 1250000.00 » == 1250000, {"x": 4.0} == {"x": 4}."""
    if isinstance(a, dict) or isinstance(b, dict):
        a, b = a or {}, b or {}
        return a.keys() == b.keys() and all(_egal(a[k], b[k]) for k in a)
    if a is None or b is None:
        return a is None and b is None
    if isinstance(a, (int, float, str)) and isinstance(b, (int, float)) and not isinstance(b, bool):
        try:
            return float(a) == float(b)
        except ValueError:
            return False
    return a == b


# --------------------------------------------------------------------------- envoi vers vie-publique
# Thème d'import -> (collection de l'atelier, collection vie-publique, champs de données copiés)
CIBLES = {"finances": ("atelier_lignes_finances", "obs_finances", CHAMPS_FINANCES),
          "gouvernance": ("atelier_lignes_gouvernance", "obs_governance", CHAMPS_GOUVERNANCE),
          "indicateurs": ("atelier_lignes_valeurs", "obs_indicator_values", CHAMPS_VALEURS)}
# Seuls ces rôles de l'atelier peuvent déclencher un envoi (« Administrator » : admin Directus).
ROLES_ENVOI = {"Atelier – Validateur", "Atelier – Administrateur", "Administrator"}


class DemandeEnvoi(BaseModel):
    import_id: str
    utilisateur: str = ""


@app.post("/envois", status_code=202, dependencies=[Depends(verifier_jeton)])
def lancer_envoi(demande: DemandeEnvoi, taches: BackgroundTasks) -> dict:
    # Appel HTTP = bouton de l'atelier : l'utilisateur est obligatoire, son rôle est vérifié.
    if demande.utilisateur in ("", "null", "undefined"):
        raise HTTPException(status_code=400, detail="utilisateur manquant")
    taches.add_task(envoyer_import, demande.import_id, demande.utilisateur)
    return {"accepte": demande.import_id}


def _differe(ex: dict, voulu: dict, champs: list[str]) -> bool:
    for c in [*champs, "status", "source_document", "source_edition"]:
        a = ex.get(c)
        if c in ("entity", "indicator", "source_document") and isinstance(a, dict):
            a = a.get("id")
        if not _egal(a, voulu.get(c)):
            return True
    return False


def envoyer_import(import_id, utilisateur: str | None = None) -> dict:
    """Envoie à vie-publique les lignes « validées » d'un import.

    - idempotent : la clé `uk` est la même des deux côtés ; une ligne absente est créée
      (version 1), une ligne différente est mise à jour (version + 1), une ligne identique
      n'est pas réécrite ;
    - une ligne portant une anomalie bloquante encore ouverte n'est pas envoyée ;
    - une ligne déjà envoyée puis rejetée passe en « archived » dans vie-publique (jamais supprimée) ;
    - aucune écriture si un document source n'est pas publié dans le catalogue de l'Observatoire ;
      sa copie dans vie-publique (documents) est créée ou mise à jour au passage ;
    - chaque envoi est journalisé dans atelier_envois ; les instantanés des collectivités
      touchées sont régénérés à la fin.
    Appelé sans utilisateur (ligne de commande : make envoi), le contrôle du rôle est sauté.
    """
    debut = datetime.now(timezone.utc)
    with _client(DIRECTUS_URL, DIRECTUS_TOKEN) as atelier:
        imp = atelier.get(f"/items/atelier_imports/{import_id}").raise_for_status().json()["data"]
        source, cible, champs = CIBLES.get(imp["theme"], (None, None, None))
        envoi = atelier.post("/items/atelier_envois", json={
            "collection_cible": cible or f"({imp['theme']})", "import": imp["id"], "statut": "en_cours",
            "demande_par": utilisateur or None}).raise_for_status().json()["data"]
        rapport: dict[str, Any] = {}
        erreurs: list[dict] = []
        try:
            if not cible:
                raise ValueError(f"Thème « {imp['theme']} » : envoi pas encore disponible.")
            if not VP_WRITE_TOKEN:
                raise ValueError("VP_WRITE_TOKEN absent : le service ne peut pas écrire dans vie-publique.")
            if utilisateur:
                u = atelier.get(f"/users/{utilisateur}", params={"fields": "id,role.name"}).raise_for_status().json()["data"]
                role = (u.get("role") or {}).get("name")
                if role not in ROLES_ENVOI:
                    raise PermissionError(f"Rôle « {role} » : seul un validateur ou un administrateur peut envoyer.")

            lignes = _items(atelier, source, {
                "fields": f"id,uk,etat,version,envoye_le,document,source_document,source_edition,{','.join(champs)}",
                "filter[import][_eq]": imp["id"], "filter[etat][_in]": "valide,rejete"})
            bloquees = {a["ligne_id"] for a in _items(atelier, "atelier_anomalies", {
                "fields": "ligne_id", "filter[import][_eq]": imp["id"], "filter[gravite][_eq]": "bloquante",
                "filter[statut][_eq]": "ouverte", "filter[ligne_id][_nnull]": "true"})}
            valides = [l for l in lignes if l["etat"] == "valide"]
            a_envoyer = [l for l in valides if l["id"] not in bloquees]
            retirees = [l for l in lignes if l["etat"] == "rejete" and l.get("envoye_le")]
            rapport.update(valides=len(valides), bloquees=len(valides) - len(a_envoyer))
            if not a_envoyer and not retirees:
                raise ValueError("Aucune ligne « validée » à envoyer pour cet import.")

            with _client(VP_API_URL, VP_WRITE_TOKEN) as vp:
                # Documents sources : copie publiée dans vie-publique (catalogue de l'Observatoire -> documents)
                vers_doc = publier_documents(atelier, vp, {l["document"] for l in a_envoyer if l.get("document")})
                anciens = sorted({l["source_document"] for l in a_envoyer if not l.get("document")})
                if None in anciens:
                    raise ValueError("Ligne(s) sans document source : renseigner le document de l'import, puis relancer son traitement.")
                trouves = {d["id"] for d in _par_lots(vp, "documents", "id", anciens, {"fields": "id"})} if anciens else set()
                if set(anciens) - trouves:
                    raise ValueError(f"Document(s) source introuvable(s) dans vie-publique : {sorted(set(anciens) - trouves)}. "
                                     "Choisir le document de l'import dans le catalogue de l'Observatoire.")
                doc_vp = lambda l: vers_doc[l["document"]] if l.get("document") else l["source_document"]  # noqa: E731

                # valeurs d'indicateurs : identifiant atelier -> identifiant obs_indicators (catalogue envoyé au passage)
                vers_vp = envoyer_catalogue(atelier, vp, {l["indicator"] for l in a_envoyer}) if cible == "obs_indicator_values" else {}
                existants = {r["uk"]: r for r in _par_lots(vp, cible, "uk", [l["uk"] for l in a_envoyer + retirees], {
                    "fields": "id,uk,version,status,source_document,source_edition," + ",".join(champs)})}
                maintenant = debut.isoformat()
                creations, majs, retraits, inchangees = [], [], [], []
                for l in a_envoyer:
                    voulu = {**{c: (vers_vp[l[c]] if c == "indicator" else l[c]) for c in champs}, "status": "published", "source_document": doc_vp(l),
                             "source_edition": l["source_edition"], "observatory_ref": f"{source}:{l['id']}",
                             "uk": l["uk"], "date_sent": maintenant}
                    ex = existants.get(l["uk"])
                    if ex is None:
                        creations.append((l, {**voulu, "version": 1}))
                    elif _differe(ex, voulu, champs):
                        majs.append((l, {**voulu, "id": ex["id"], "version": (ex.get("version") or 1) + 1}))
                    else:
                        inchangees.append((l, ex))
                for l in retirees:
                    ex = existants.get(l["uk"])
                    if ex and ex["status"] != "archived":
                        retraits.append((l, {"id": ex["id"], "status": "archived", "date_sent": maintenant,
                                             "version": (ex.get("version") or 1) + 1}))

                reussies: list[tuple[dict, dict]] = []
                for methode, paquet in (("POST", creations), ("PATCH", majs), ("PATCH", retraits)):
                    for i in range(0, len(paquet), LOT):
                        lot = paquet[i : i + LOT]
                        r = vp.request(methode, f"/items/{cible}", json=[p for _, p in lot])
                        if r.is_success:
                            reussies += lot
                        else:
                            erreurs.append({"operation": methode, "lignes": [l["id"] for l, _ in lot],
                                            "statut_http": r.status_code, "message": r.text[:500]})

            # Retour dans l'atelier : envoi, date et version de chaque ligne écrite ou déjà à jour
            ids_retraits = {id(p) for _, p in retraits}
            maj_atelier = [{"id": l["id"], "envoi": envoi["id"], "envoye_le": maintenant, "version": p["version"],
                            "source_document": p.get("source_document")}
                           for l, p in reussies if id(p) not in ids_retraits]
            maj_atelier += [{"id": l["id"], "envoi": envoi["id"]} for l, p in reussies if id(p) in ids_retraits]
            maj_atelier += [{"id": l["id"], "envoi": envoi["id"], "envoye_le": maintenant, "version": ex.get("version") or 1,
                             "source_document": doc_vp(l)}
                            for l, ex in inchangees if not l.get("envoye_le") or l.get("version") != ex.get("version")
                            or l.get("source_document") != doc_vp(l)]
            for i in range(0, len(maj_atelier), LOT):
                atelier.patch(f"/items/{source}", json=maj_atelier[i : i + LOT]).raise_for_status()

            touchees = sorted({l["entity"] for l, _ in reussies})
            faits = {id(p) for _, p in reussies}
            ok = lambda paquet: sum(1 for _, p in paquet if id(p) in faits)  # noqa: E731
            rapport.update(creees=ok(creations), mises_a_jour=ok(majs), archivees=ok(retraits),
                           inchangees=len(inchangees), collectivites=len(touchees))
            if touchees:
                try:
                    generer_instantanes(touchees)
                    rapport["instantanes"] = len(touchees)
                except Exception as err:  # l'envoi est fait ; les instantanés se rattraperont
                    log.exception("instantanés non régénérés après l'envoi %s", envoi["id"])
                    rapport["instantanes"] = f"échec : {err}"
            statut = "partiel" if erreurs and reussies else "echec" if erreurs else "ok"
        except Exception as err:
            log.exception("envoi de l'import %s en échec", import_id)
            erreurs.append({"message": str(err)})
            statut = "echec"

        rapport["duree_s"] = round((datetime.now(timezone.utc) - debut).total_seconds(), 1)
        atelier.patch(f"/items/atelier_envois/{envoi['id']}", json={
            "statut": statut, "lignes": rapport.get("valides", 0) - rapport.get("bloquees", 0),
            "creees": rapport.get("creees", 0), "mises_a_jour": rapport.get("mises_a_jour", 0),
            "inchangees": rapport.get("inchangees", 0), "archivees": rapport.get("archivees", 0),
            "erreurs": erreurs or None, "rapport": rapport}).raise_for_status()
        if statut == "ok":
            atelier.patch(f"/items/atelier_imports/{import_id}", json={"statut": "envoye"}).raise_for_status()
        log.info("envoi %s de l'import %s : %s %s", envoi["id"], import_id, statut, rapport)
        return {"envoi": envoi["id"], "statut": statut, **rapport, "erreurs": erreurs}


# --------------------------------------------------------------------------- documents
CHAMPS_DOCUMENT = ("id,titre,slug,type,theme,producteur,annee,zone,description,fichier,url_externe,etat,"
                   "vp_document,vp_fichier,vp_fichier_source")
CHAMPS_VP = {"vp_document", "vp_publie_le", "vp_lien", "vp_fichier", "vp_fichier_source"}


def _lien_vp(doc_vp: int, fichier_vp: str | None, slug_vp: str) -> str | None:
    if "{fichier}" in VP_LIEN_DOCUMENT and not fichier_vp:
        return None
    return VP_LIEN_DOCUMENT.format(vp=VP_PUBLIC_URL, fichier=fichier_vp or "", id=doc_vp, slug=slug_vp)


def publier_documents(atelier: httpx.Client, vp: httpx.Client, ids: set | None = None, strict: bool = True) -> dict[int, int]:
    """Crée ou met à jour dans vie-publique (documents, et le fichier joint) la copie des documents
    du catalogue de l'Observatoire, et note dans l'atelier le lien public vie-publique du document.
    `ids` None : tous les documents publiés. Un document archivé passe en « archived » dans
    vie-publique. strict : refuse un document demandé non publié (envoi de données : aucune donnée
    sans source publique) ; sinon il est ignoré (publication automatique d'un brouillon modifié).
    Renvoie {id atelier: id vie-publique}."""
    params = {"fields": CHAMPS_DOCUMENT}
    if ids:
        params["filter[id][_in]"] = ",".join(map(str, sorted(ids)))
    elif ids is None:
        params["filter[etat][_eq]"] = "publie"
    else:
        return {}
    docs = _items(atelier, "contenus_documents", params)
    if strict:
        non_publies = [d["titre"] for d in docs if d["etat"] != "publie"]
        if non_publies:
            raise ValueError(f"Document(s) source non publié(s) : {' ; '.join(non_publies)}. "
                             "Un validateur doit les publier (Documents) avant l'envoi des données qui les citent.")
        manquants = set(ids or []) - {d["id"] for d in docs}
        if manquants:
            raise ValueError(f"Document(s) source introuvable(s) dans le catalogue : {sorted(manquants)}.")
    correspondance, maintenant = {}, datetime.now(timezone.utc).isoformat()
    for d in docs:
        if d["etat"] == "archive":
            if d.get("vp_document"):
                vp.patch(f"/items/documents/{d['vp_document']}", json={"status": "archived"})
            continue
        if d["etat"] != "publie":
            continue
        slug_vp = f"onddl-{d['slug']}"
        description = d.get("description") or " · ".join(x for x in (d.get("type"), d.get("theme"), d.get("zone")) if x)
        voulu = {"status": "published", "title": d["titre"], "slug": slug_vp, "description": description,
                 "source_name": d.get("producteur"), "publish_date": f"{d['annee']}-01-01" if d.get("annee") else None,
                 "source_url": d.get("url_externe")}
        maj_atelier: dict[str, Any] = {}
        # Fichier : recopié dans vie-publique seulement s'il a changé dans l'atelier
        fichier_vp = d.get("vp_fichier")
        if d.get("fichier") and d["fichier"] != d.get("vp_fichier_source"):
            meta = atelier.get(f"/files/{d['fichier']}", params={"fields": "filename_download,type"}).raise_for_status().json()["data"]
            contenu = atelier.get(f"/assets/{d['fichier']}").raise_for_status().content
            fichier_vp = vp.post("/files", data={"title": d["titre"]}, files={
                "file": (meta["filename_download"], contenu, meta.get("type") or "application/octet-stream")}).raise_for_status().json()["data"]["id"]
            maj_atelier.update(vp_fichier=fichier_vp, vp_fichier_source=d["fichier"])
        elif not d.get("fichier"):
            fichier_vp = None
            maj_atelier.update(vp_fichier=None, vp_fichier_source=None)
        voulu["file"] = fichier_vp
        cible = None
        if d.get("vp_document"):
            r = vp.get(f"/items/documents/{d['vp_document']}", params={"fields": "id"})
            cible = d["vp_document"] if r.is_success and r.json().get("data") else None
        if cible is None:
            trouve = vp.get("/items/documents", params={"fields": "id", "filter[slug][_eq]": slug_vp, "limit": 1}).raise_for_status().json()["data"]
            cible = trouve[0]["id"] if trouve else None
        if cible is None:
            cible = vp.post("/items/documents", json=voulu).raise_for_status().json()["data"]["id"]
        else:
            vp.patch(f"/items/documents/{cible}", json=voulu).raise_for_status()
        maj_atelier.update(vp_document=cible, vp_publie_le=maintenant, vp_lien=_lien_vp(cible, fichier_vp, slug_vp))
        atelier.patch(f"/items/contenus_documents/{d['id']}", json=maj_atelier).raise_for_status()
        correspondance[d["id"]] = cible
    return correspondance


def _liste_ids(v: Any) -> set[int] | None:
    if isinstance(v, str):
        try:
            v = json.loads(v)
        except ValueError:
            return None
    if isinstance(v, (int, float)):
        v = [v]
    return {int(i) for i in v} if isinstance(v, list) and v else None


class DemandeDocuments(BaseModel):
    # Le flow transmet la sélection telle quelle : liste, texte JSON (« [3,4] ») ou vide
    ids: Any = None
    champs: Any = None          # flows automatiques : champs modifiés
    evenement: bool = False     # flows automatiques : documents non publiés ignorés
    utilisateur: str = ""


@app.post("/documents/publier", status_code=202, dependencies=[Depends(verifier_jeton)])
def lancer_publication_documents(demande: DemandeDocuments, taches: BackgroundTasks) -> dict:
    ids = _liste_ids(demande.ids)
    if demande.evenement:
        champs = demande.champs if isinstance(demande.champs, dict) else {}
        # Écriture du service lui-même (lien, copie) : rien à faire, et surtout pas de boucle
        if champs and set(champs) <= CHAMPS_VP:
            return {"ignore": "mise à jour de la copie"}
        if not ids:
            return {"ignore": "aucun document"}

    def publier():
        try:
            with _client(DIRECTUS_URL, DIRECTUS_TOKEN) as atelier, _client(VP_API_URL, VP_WRITE_TOKEN) as vp:
                r = publier_documents(atelier, vp, ids, strict=not demande.evenement)
                log.info("documents copiés dans vie-publique : %s", r)
        except Exception:
            log.exception("copie des documents %s dans vie-publique en échec", ids or "publiés")
    taches.add_task(publier)
    return {"accepte": sorted(ids) if ids else "tous"}


# --------------------------------------------------------------------------- indicateurs
def envoyer_catalogue(atelier: httpx.Client, vp: httpx.Client, ids: set | None = None) -> dict[int, int]:
    """Crée ou met à jour dans obs_indicators les indicateurs validés de l'atelier (clé : code).
    Renvoie {id atelier: id vie-publique}. Refuse si un indicateur demandé n'est pas validé."""
    params = {"fields": CHAMPS_CATALOGUE}
    if ids:
        params["filter[id][_in]"] = ",".join(map(str, sorted(ids)))
    else:
        params["filter[etat][_eq]"] = "valide"
    catalogue = _items(atelier, "atelier_indicateurs", params)
    non_valides = sorted(i["code"] for i in catalogue if i["etat"] != "valide")
    if non_valides:
        raise ValueError(f"Indicateur(s) non validé(s) dans le catalogue : {', '.join(non_valides)}. "
                         "Un validateur doit les passer en « Validé » avant l'envoi de leurs valeurs.")
    codes = [i["code"] for i in catalogue]
    existants = {r["code"]: r for r in _par_lots(vp, "obs_indicators", "code", codes, {"fields": "id,code"})} if codes else {}
    correspondance, maintenant = {}, datetime.now(timezone.utc).isoformat()
    for i in catalogue:
        donnees = {"code": i["code"], "label": i["label"], "theme": i.get("theme"), "unit": i.get("unit"),
                   "definition": i.get("formule"), "periodicity": i.get("periodicity"), "aggregation": i.get("aggregation") or "none",
                   "value_type": i.get("value_type") or "number", "categories": i.get("categories"),
                   "limits": i.get("limites"), "data_source": i.get("source_visee"), "status": "published"}
        ex = existants.get(i["code"])
        if ex:
            vp.patch(f"/items/obs_indicators/{ex['id']}", json=donnees).raise_for_status()
            correspondance[i["id"]] = ex["id"]
        else:
            correspondance[i["id"]] = vp.post("/items/obs_indicators", json=donnees).raise_for_status().json()["data"]["id"]
    for i in catalogue:
        atelier.patch(f"/items/atelier_indicateurs/{i['id']}", json={"envoye_le": maintenant}).raise_for_status()
    return correspondance


class DemandeCatalogue(BaseModel):
    utilisateur: str = ""


@app.post("/indicateurs/catalogue", status_code=202, dependencies=[Depends(verifier_jeton)])
def lancer_envoi_catalogue(demande: DemandeCatalogue, taches: BackgroundTasks) -> dict:
    if demande.utilisateur in ("", "null", "undefined"):
        raise HTTPException(status_code=400, detail="utilisateur manquant")
    taches.add_task(publier_catalogue, demande.utilisateur)
    return {"accepte": True}


def publier_catalogue(utilisateur: str | None = None) -> dict:
    """Bouton « Envoyer le catalogue à vie-publique » : tous les indicateurs validés, journalisé."""
    with _client(DIRECTUS_URL, DIRECTUS_TOKEN) as atelier:
        envoi = atelier.post("/items/atelier_envois", json={"collection_cible": "obs_indicators", "statut": "en_cours",
                                                            "demande_par": utilisateur or None}).raise_for_status().json()["data"]
        try:
            if utilisateur:
                u = atelier.get(f"/users/{utilisateur}", params={"fields": "id,role.name"}).raise_for_status().json()["data"]
                if (u.get("role") or {}).get("name") not in ROLES_ENVOI:
                    raise PermissionError("Seul un validateur ou un administrateur peut envoyer le catalogue.")
            with _client(VP_API_URL, VP_WRITE_TOKEN) as vp:
                correspondance = envoyer_catalogue(atelier, vp)
            if not correspondance:
                raise ValueError("Aucun indicateur « Validé » dans le catalogue.")
            for i in range(0, len(correspondance), LOT):
                ids = list(correspondance)[i : i + LOT]
                atelier.patch("/items/atelier_indicateurs", json={"keys": ids, "data": {"envoi": envoi["id"]}}).raise_for_status()
            resultat = {"statut": "ok", "lignes": len(correspondance), "rapport": {"indicateurs": len(correspondance)}}
        except Exception as err:
            log.exception("envoi du catalogue en échec")
            resultat = {"statut": "echec", "erreurs": [{"message": str(err)}]}
        atelier.patch(f"/items/atelier_envois/{envoi['id']}", json=resultat).raise_for_status()
        return resultat


class DemandeCalcul(BaseModel):
    region: int
    utilisateur: str = ""


@app.post("/indicateurs/calculer", status_code=202, dependencies=[Depends(verifier_jeton)])
def lancer_calcul(demande: DemandeCalcul, taches: BackgroundTasks) -> dict:
    taches.add_task(calculer_indicateurs, demande.region)
    return {"accepte": demande.region}


def calculer_indicateurs(entite_id: int) -> dict:
    """Calcule IND-02 à IND-08 et IND-13 à IND-17 pour la région de l'entité donnée (une région, ou n'importe quelle
    entité : sa région est retenue), à partir des lignes de finances validées, et dépose le
    classeur obtenu comme un import « indicateurs » : le flow « Traiter un import » prend le relais."""
    from collections import Counter

    from .importeurs import calcul
    from .importeurs.commun import Resolveur

    with _client(DIRECTUS_URL, DIRECTUS_TOKEN) as atelier:
        entites = {e["id"]: e for e in _items(atelier, "miroir_entites", {"fields": "id,slug,level,name_current,parent"})}
        resolveur = Resolveur(entites, [], [])
        region = entite_id if entites.get(entite_id, {}).get("level") == "region" else resolveur.region_de.get(entite_id)
        if region is None:
            raise ValueError(f"Entité {entite_id} : région introuvable dans le miroir.")
        ids = [e for e, r in resolveur.region_de.items() if r == region and entites[e]["level"] in ("commune", "ville", "departement")]
        lignes = []
        for i in range(0, len(ids), LOT):
            lignes += _items(atelier, "atelier_lignes_finances", {
                "fields": "entity,year,section,flow,nature_code,amount_planned,amount_executed,etat,document,source_document",
                "filter[entity][_in]": ",".join(map(str, ids[i : i + LOT])), "filter[etat][_neq]": "rejete"})
        catalogue = _items(atelier, "atelier_indicateurs", {"fields": CHAMPS_CATALOGUE, "filter[mode][_eq]": "calcule"})
        codes = {i["code"] for i in catalogue}
        with _client(VP_API_URL, VP_READ_TOKEN) as vp:
            populations: dict[int, list] = defaultdict(list)
            for o in _par_lots(vp, "geo_demographic_observations", "entity", ids,
                               {"fields": "entity,year,population,observation_type,source_edition"}):
                populations[o["entity"]].append(o)
        valeurs, detail = calcul.calculer(lignes, populations, entites, codes)
        nom_region = entites[region]["name_current"]
        contenu = calcul.classeur(valeurs, detail, nom_region)

        # Sans valeur calculable, l'import est quand même déposé : son rapport et la feuille « Calcul »
        # du classeur disent pourquoi (lignes non validées, exécution non renseignée…).
        if not lignes:
            raise ValueError(f"{nom_region} : aucune ligne de finances dans l'atelier, rien à calculer.")
        # Document cité par les valeurs calculées : le plus fréquent parmi les lignes validées
        retenues = [l for l in lignes if l["etat"] == "valide"] or lignes
        cles = [("document", l["document"]) if l.get("document") else ("source_document", l["source_document"]) for l in retenues]
        champ_doc, document = Counter(cles).most_common(1)[0][0]
        horodatage = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M")
        fichier = atelier.post("/files", data={"title": f"Calcul des indicateurs financiers – {nom_region} – {horodatage} UTC"},
                               files={"file": (f"calcul-indicateurs-{entites[region]['slug']}.xlsx", contenu,
                                               "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}
                               ).raise_for_status().json()["data"]
        # Édition stable : un nouveau calcul met à jour les mêmes valeurs (même clé), sans doublon.
        imp = atelier.post("/items/atelier_imports", json={
            "fichier": fichier["id"], "theme": "indicateurs", "region": region, champ_doc: document,
            "source_edition": f"Calcul ONDDL – indicateurs financiers – {nom_region}"}).raise_for_status().json()["data"]
        resultat = {"import": imp["id"], "valeurs": len(valeurs), "collectivites": len({v["identifiant"] for v in valeurs}),
                    "annees_non_calculees": sum(1 for d in detail if d.get("motif") and "année non calculée" in d["motif"])}
        log.info("indicateurs calculés pour %s : %s", nom_region, resultat)
        return resultat


# --------------------------------------------------------------------------- instantanés
class DemandeInstantanes(BaseModel):
    # Identifiants geo_entities des collectivités touchées ; vide = régénération complète
    entites: list[int] | None = None


@app.post("/instantanes/regenerer", status_code=202, dependencies=[Depends(verifier_jeton)])
def regenerer(demande: DemandeInstantanes, taches: BackgroundTasks) -> dict:
    taches.add_task(generer_instantanes, demande.entites)
    return {"accepte": True, "entites": demande.entites or "toutes"}


def _par_lots(vp: httpx.Client, collection: str, champ: str, ids: list, params: dict | None = None) -> list[dict]:
    lignes: list[dict] = []
    for i in range(0, len(ids), LOT):
        lot = ",".join(map(str, ids[i : i + LOT]))
        lignes += _items(vp, collection, {f"filter[{champ}][_in]": lot, **(params or {})})
    return lignes


def generer_instantanes(ids: list[int] | None) -> None:
    """Fichiers produits (tous lus depuis vie-publique, aucune donnée de l'atelier) :
      referentiel/entites.json        entités en vigueur, avec parent et ville (génération complète)
      ct/<slug>.json                  une collectivité : identité, maire en fonction, population, obs_*
      indicateurs/index.json          catalogue des indicateurs
      indicateurs/<code>.json         valeurs d'un indicateur pour toutes les collectivités
      manifest.json                   version et horodatage de la génération
    Les totaux départementaux, régionaux et nationaux seront calculés ici (phase 1), à partir
    de la hiérarchie en vigueur à l'année de chaque donnée, jamais lus d'une table d'agrégats.
    """
    debut = datetime.now(timezone.utc)
    with _client(VP_API_URL, VP_READ_TOKEN) as vp:
        entites = _items(vp, "geo_entities", {
            "fields": "id,slug,level,name_current,official_code",
            "filter[level][_in]": NIVEAUX_REFERENTIEL, "filter[status][_eq]": "published"})
        courantes = {v["entity"]: v for v in _items(vp, "geo_entity_versions", {
            "fields": "entity,parent,ville,chef_lieu,valid_from", "filter[valid_to][_null]": "true"})}

        if ids is None:
            _ecrire_json(INSTANTANES_DIR / "referentiel" / "entites.json", [
                {**e, "parent": courantes.get(e["id"], {}).get("parent"), "ville": courantes.get(e["id"], {}).get("ville")}
                for e in entites])

        niveaux = NIVEAUX_COLLECTIVITES.split(",")
        cts = [e for e in entites if e["level"] in niveaux and (ids is None or e["id"] in ids)]
        ids_ct = [c["id"] for c in cts]

        par_ct: dict[Any, dict[str, list]] = defaultdict(lambda: defaultdict(list))
        indicateurs_touches: set = set()
        for collection in OBS_PAR_ENTITE:
            for ligne in _par_lots(vp, collection, "entity", ids_ct, {"filter[status][_eq]": "published"}):
                par_ct[ligne["entity"]][collection].append(ligne)
                if collection == "obs_indicator_values":
                    indicateurs_touches.add(ligne["indicator"])
        for ligne in _par_lots(vp, "geo_demographic_observations", "entity", ids_ct, {
                "fields": "entity,year,observation_type,source_edition,population,male,female,households"}):
            par_ct[ligne["entity"]]["population"].append(ligne)
        for ligne in _par_lots(vp, "public_person_appointments", "municipality", ids_ct, {
                "fields": "municipality,position_title,appointment_date,person.id,person.full_name,person.slug",
                "filter[is_current][_eq]": "true"}):
            par_ct[ligne["municipality"]]["maire"].append(ligne)

        for ct in cts:
            _ecrire_json(
                INSTANTANES_DIR / "ct" / f"{ct['slug']}.json",
                {"entite": {**ct, **{k: courantes.get(ct["id"], {}).get(k) for k in ("parent", "ville")}},
                 **par_ct.get(ct["id"], {}), "genere_le": debut.isoformat()},
            )

        indicateurs = _items(vp, "obs_indicators", {"filter[status][_eq]": "published"})
        cibles = None if ids is None else indicateurs_touches
        for ind in indicateurs:
            if cibles is not None and ind["id"] not in cibles:
                continue
            valeurs = _items(vp, "obs_indicator_values", {
                "filter[indicator][_eq]": ind["id"], "filter[status][_eq]": "published",
                "fields": "entity,year,value,value_code,note,source_edition"})
            _ecrire_json(INSTANTANES_DIR / "indicateurs" / f"{ind['code']}.json", {"indicateur": ind, "valeurs": valeurs})
        _ecrire_json(INSTANTANES_DIR / "indicateurs" / "index.json", indicateurs)

    _ecrire_json(
        INSTANTANES_DIR / "manifest.json",
        {"version": debut.strftime("%Y%m%dT%H%M%SZ"), "genere_le": debut.isoformat(),
         "portee": "complete" if ids is None else "partielle", "collectivites_mises_a_jour": len(cts)},
    )
    log.info("instantanés régénérés : %s collectivités en %.1fs", len(cts), (datetime.now(timezone.utc) - debut).total_seconds())


# --------------------------------------------------------------------------- miroir du référentiel
@app.post("/miroir/synchroniser", status_code=202, dependencies=[Depends(verifier_jeton)])
def lancer_synchronisation(taches: BackgroundTasks) -> dict:
    taches.add_task(synchroniser_miroir)
    return {"accepte": True}


def _upsert(atelier: httpx.Client, collection: str, lignes: list[dict], champs: list[str]) -> dict:
    """Crée les lignes absentes, met à jour celles qui ont changé (identifiants conservés)."""
    existantes = {l["id"]: l for l in _items(atelier, collection, {"fields": ",".join(["id", *champs])})}
    a_creer = [l for l in lignes if l["id"] not in existantes]
    a_modifier = [l for l in lignes if l["id"] in existantes
                  and any(existantes[l["id"]].get(c) != l.get(c) for c in champs)]
    for i in range(0, len(a_creer), LOT):
        atelier.post(f"/items/{collection}", json=a_creer[i : i + LOT]).raise_for_status()
    for i in range(0, len(a_modifier), LOT):
        atelier.patch(f"/items/{collection}", json=a_modifier[i : i + LOT]).raise_for_status()
    return {"creees": len(a_creer), "modifiees": len(a_modifier), "inchangees": len(lignes) - len(a_creer) - len(a_modifier)}


def synchroniser_miroir() -> dict:
    """Copie geo_entities (+ version en vigueur) et geo_entity_names de vie-publique dans le
    miroir de l'atelier. Lecture seule côté vie-publique. Les entités disparues ne sont pas
    supprimées du miroir (des lignes peuvent y être rattachées) : elles sont signalées."""
    debut = datetime.now(timezone.utc)
    with _client(VP_API_URL, VP_READ_TOKEN) as vp, _client(DIRECTUS_URL, DIRECTUS_TOKEN) as atelier:
        entites = _items(vp, "geo_entities", {"fields": "id,slug,level,name_current,official_code",
                                              "filter[level][_in]": NIVEAUX_REFERENTIEL})
        courantes = {v["entity"]: v for v in _items(vp, "geo_entity_versions", {
            "fields": "entity,parent,ville", "filter[valid_to][_null]": "true"})}
        noms = _items(vp, "geo_entity_names", {"fields": "id,entity,name,name_normalized,source"})
        ids = {e["id"] for e in entites}
        horodatage = debut.isoformat()

        # 1er passage sans parent ni ville (auto-référence), 2nd passage avec.
        sans_lien = [{**e, "parent": None, "ville": None, "synchronise_le": horodatage} for e in entites]
        existants = {l["id"] for l in _items(atelier, "miroir_entites", {"fields": "id"})}
        nouveaux = [e for e in sans_lien if e["id"] not in existants]
        for i in range(0, len(nouveaux), LOT):
            atelier.post("/items/miroir_entites", json=nouveaux[i : i + LOT]).raise_for_status()
        complet = [{**e, **{k: (courantes.get(e["id"], {}).get(k) if courantes.get(e["id"], {}).get(k) in ids else None)
                            for k in ("parent", "ville")}} for e in entites]
        r_entites = _upsert(atelier, "miroir_entites", complet,
                            ["slug", "level", "name_current", "official_code", "parent", "ville"])
        r_entites = {"creees": len(nouveaux), "mises_a_jour": r_entites["modifiees"]}
        r_noms = _upsert(atelier, "miroir_noms", [n for n in noms if n["entity"] in ids],
                         ["entity", "name", "name_normalized", "source"])
        disparues = sorted(existants - ids)

    resultat = {"entites": r_entites, "noms": r_noms, "disparues_de_vie_publique": disparues,
                "duree_s": round((datetime.now(timezone.utc) - debut).total_seconds(), 1)}
    log.info("miroir synchronisé : %s", resultat)
    return resultat
