# Contribuer

1. Ouvrir une *issue* pour décrire l'anomalie ou l'évolution avant un changement important. Pour une erreur
   dans une donnée publiée, utiliser de préférence le bouton « Signaler une erreur » de la fiche concernée ;
   pour une faille de sécurité, suivre [SECURITY.md](SECURITY.md).
2. Créer une branche depuis `main`, puis lancer la démonstration en local (`make demo`, voir
   [docs/installation-locale.md](docs/installation-locale.md)).
3. Vérifier que `make demo` aboutit et que le site se construit (`cd front && npm ci && npm run build`).
   Pour le service de données : `python -m py_compile services/donnees/app/*.py services/donnees/app/importeurs/*.py`.
4. Proposer une *pull request* qui explique le changement et la façon de le tester. Si une règle de contrôle
   ou de calcul change, mettre à jour [docs/methodologie.md](docs/methodologie.md).

## Règles

- Ne jamais committer de fichier `.env*` réel (`demo/demo.env` ne contient que des valeurs publiques), de jeton, d'adresse de serveur, d'export de base ni de donnée
  personnelle.
- Ne pas ajouter les fichiers Excel ou PDF fournis par les producteurs de données.
- Les données d'essai sont fictives : modifier `demo/generer-classeurs.py`, puis le relancer.
- Les scripts qui écrivent simulent par défaut et n'écrivent qu'avec `--update` : garder ce comportement.
- Le modèle de données change par les scripts `atelier/` et `vie-publique/`, jamais à la main en production.
- Le code, les commentaires et l'interface sont en français.

Les contributions sont acceptées sous la licence du projet, `AGPL-3.0-only`.
