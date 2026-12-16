# Contribuer

1. Ouvrir une *issue* pour décrire l'anomalie ou l'évolution avant un changement important.
2. Créer une branche depuis `main`, puis lancer la démonstration en local (`make demo`, voir le [README](README.md)).
3. Vérifier que `make demo` aboutit et que le site se construit (`cd front && npm ci && npm run build`).
4. Proposer une *pull request* qui explique le changement et la façon de le tester.

## Règles

- Ne jamais committer de fichier `.env*` réel (`demo/demo.env` ne contient que des valeurs publiques), de jeton, d'adresse de serveur ni de donnée personnelle.
- Les données d'essai sont fictives : modifier `demo/generer-classeurs.py`, puis le relancer.
- Ne pas ajouter les fichiers Excel ou PDF fournis par les producteurs de données.
- Les scripts qui écrivent simulent par défaut et n'écrivent qu'avec `--update` : garder ce comportement.

Les contributions sont acceptées sous la licence du projet, `AGPL-3.0-only`.
