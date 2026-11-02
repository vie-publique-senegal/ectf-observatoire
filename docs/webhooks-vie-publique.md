# Webhooks vie-publique → Observatoire

Document destiné à l'équipe vie-publique. Il décrit les appels que vie-publique doit envoyer
à l'Observatoire (ONDDL) quand des données qu'il affiche changent, pour que le site se mette
à jour sans attendre la régénération nocturne.

## 1. Pourquoi

Le site de l'Observatoire ne lit pas vie-publique à chaque visite : il sert des **instantanés**
(fichiers JSON par collectivité) générés à partir des données **publiées** de vie-publique.

| Changement | Instantanés mis à jour |
| --- | --- |
| Données envoyées par l'Observatoire (`obs_*`, bouton « Publier » de l'atelier) | **automatiquement**, par l'Observatoire lui-même : aucun webhook nécessaire |
| Tout ce qui est modifié **dans vie-publique** : référentiel, population, maires, `obs_*` corrigées ou recalculées par vie-publique | **seulement si vie-publique prévient l'Observatoire** → objet de ce document |

Sans webhook, ces changements apparaissent sur le site à la régénération complète de la nuit
(jusqu'à 24 h de décalage).

## 2. Le point d'entrée

Un seul point d'entrée, fourni par l'Observatoire (Flow « Retour vie-publique » de l'atelier) :

```
POST https://admin.<domaine-observatoire>/flows/trigger/<id-du-flow>
Content-Type: application/json
x-obs-secret: <VP_WEBHOOK_SECRET>
```

- `<id-du-flow>` et `VP_WEBHOOK_SECRET` sont transmis par l'équipe Observatoire, par un canal
  sûr. Le secret est vérifié à chaque appel : sans lui, l'appel est ignoré.
- HTTPS obligatoire.
- Réponse attendue : `200` en moins d'une seconde. Le traitement (régénération, purge du cache
  du site) se fait ensuite en arrière-plan.

## 3. Corps de la requête

```json
{
  "evenement": "donnees.modifiees",
  "collection": "obs_finances",
  "entites": [1234, 1240],
  "origine": "recalcul-nocturne"
}
```

| Champ | Obligatoire | Contenu |
| --- | --- | --- |
| `evenement` | oui | `donnees.modifiees` ou `referentiel.modifie` (voir § 4) |
| `collection` | non | collection modifiée, pour le journal de l'atelier |
| `entites` | non | identifiants **`geo_entities.id`** des collectivités touchées. **Absent ou `null` = régénération complète.** |
| `origine` | non | texte libre (nom du traitement, de l'utilisateur…), pour le journal |

En cas de doute sur les collectivités touchées (suppression, modification en masse), envoyer
`"entites": null` : la régénération complète prend quelques secondes.

## 4. Quand appeler, et avec quoi

| Collection modifiée dans vie-publique | `evenement` | `entites` |
| --- | --- | --- |
| `obs_finances`, `obs_governance`, `obs_indicator_values` | `donnees.modifiees` | champ `entity` des lignes |
| `obs_indicators` | `donnees.modifiees` | `null` |
| `geo_demographic_observations` | `donnees.modifiees` | champ `entity` |
| `public_person_appointments`, `public_persons` (maires) | `donnees.modifiees` | champ `municipality` des nominations |
| `geo_entities`, `geo_entity_versions`, `geo_entity_names`, `geo_events`, `geo_event_entities` | `referentiel.modifie` | `null` |

Pour `referentiel.modifie`, l'Observatoire resynchronise aussi sa copie du référentiel (utilisée
pour rattacher ses imports) avant de tout régénérer.

Seuls les changements **visibles** comptent : passage au statut `published`, modification ou
suppression d'une ligne publiée. Un brouillon modifié ne nécessite pas d'appel.

## 5. Ne pas renvoyer les écritures de l'Observatoire

Les écritures faites par le compte de service **« Observatoire – envoi »**
(`observatoire-envoi@vie-publique.sn`) sont déjà prises en compte par l'Observatoire. Les
exclure du webhook (condition sur l'utilisateur à l'origine de l'événement), sinon chaque
publication déclenche une seconde régénération inutile.

## 6. Mise en œuvre conseillée dans Directus (vie-publique)

### a) Traitements par lot (recalculs, imports) : un appel à la fin

C'est le cas principal. À la fin du traitement, **un seul** appel avec la liste des
collectivités touchées (ou `null`), plutôt qu'un appel par ligne.

### b) Modifications à la main dans l'interface : un Flow sur événement

Flow « Prévenir l'Observatoire » :

1. **Déclencheur** : *Event Hook* · type **Action (non bloquant)** · scope `items.create`,
   `items.update`, `items.delete` · collections du tableau § 4.
2. **Condition** : l'utilisateur à l'origine n'est pas le compte « Observatoire – envoi »
   (`{{$accountability.user}}` différent de son id).
3. **Run Script** : construit le corps (exemple ci-dessous).
4. **Webhook / Request URL** : `POST` vers l'URL du § 2, en-têtes `Content-Type: application/json`
   et `x-obs-secret`, corps `{{$last}}`.

```js
// Run Script – construit le corps du webhook
module.exports = async function (data) {
  const t = data.$trigger
  const referentiel = t.collection.startsWith('geo_') && t.collection !== 'geo_demographic_observations'
  const champ = t.collection.startsWith('public_person') ? 'municipality' : 'entity'
  const entite = t.payload?.[champ]
  return {
    evenement: referentiel ? 'referentiel.modifie' : 'donnees.modifiees',
    collection: t.collection,
    // création avec entité connue : ciblé ; mise à jour partielle, suppression, référentiel : complet
    entites: !referentiel && entite ? [entite] : null,
    origine: `directus:${t.event}`,
  }
}
```

Le secret ne doit pas être écrit en clair dans le Flow : le lire depuis une variable
d'environnement de vie-publique autorisée dans `FLOWS_ENV_ALLOW_LIST`
(par exemple `{{$env.OBS_WEBHOOK_SECRET}}`).

## 7. Erreurs et nouvelles tentatives

| Réponse | Signification | Que faire |
| --- | --- | --- |
| `200` | reçu | rien |
| `401` / `403` | secret absent ou faux | vérifier `x-obs-secret` ; ne pas réessayer |
| `404` | URL du Flow erronée | vérifier l'identifiant fourni |
| `5xx`, délai dépassé | Observatoire indisponible | réessayer 3 fois (1 min, 5 min, 15 min), puis abandonner : la régénération nocturne rattrapera |

Un appel en double n'a aucun effet indésirable : régénérer deux fois donne le même résultat.

## 8. Tester

```bash
curl -i -X POST "https://admin.<domaine-observatoire>/flows/trigger/<id-du-flow>" \
  -H "Content-Type: application/json" \
  -H "x-obs-secret: <VP_WEBHOOK_SECRET>" \
  -d '{"evenement":"donnees.modifiees","entites":null,"origine":"test"}'
```

Puis vérifier que `https://data.<domaine-observatoire>/instantanes/manifest.json` affiche une
nouvelle heure dans `genere_le`.

---

### Annexe – côté Observatoire (pour mémoire)

Le Flow « Retour vie-publique » de l'atelier, à créer dans `atelier/03-flows-atelier.mjs` :
contrôle de `x-obs-secret` = `VP_WEBHOOK_SECRET` → si `referentiel.modifie`,
`POST {DONNEES_URL}/miroir/synchroniser` → `POST {DONNEES_URL}/instantanes/regenerer` avec
`{"entites": <entites>}` → `POST {FRONT_REVALIDATE_URL}` avec l'en-tête
`x-revalidate-secret`. En attendant : régénération complète chaque nuit (tâche planifiée
Coolify sur le conteneur `donnees`).
