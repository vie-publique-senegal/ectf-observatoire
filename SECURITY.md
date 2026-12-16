# Sécurité

Ne pas décrire une faille dans une *issue* publique. La signaler en privé depuis l'onglet **Security** du
dépôt GitHub, bouton **Report a vulnerability**.

Indiquer la version ou le commit, les étapes pour reproduire et l'effet constaté.

Les jetons et mots de passe de `.env.local.example` et de `demo/demo.env` sont des valeurs de démonstration : ne jamais les utiliser
sur un serveur accessible depuis Internet.

## Bonnes pratiques pour les déploiements

- `.env.example` ne contient que des valeurs vides. Générer chaque secret (`openssl rand -hex 32`) et ne
  jamais committer de fichier `.env`.
- Activer la double authentification sur les comptes de l'atelier Directus. Supprimer le jeton statique de
  l'administrateur après l'installation.
- Faire tourner les jetons techniques avec `atelier/02-roles-atelier.mjs --update --rotation`.
- Relier une instance de recette uniquement à une instance de **test** de vie-publique.
