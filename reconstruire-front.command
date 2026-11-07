#!/bin/bash
# Reconstruit et relance le seul front de l'Observatoire (équivaut à « make front »).
# Double-cliquer ce fichier dans le Finder : il s'ouvre dans le Terminal.
cd "$(dirname "$0")" || exit 1
echo "Reconstruction du front ONDDL…"
make front
echo ""
echo "Terminé. Site : https://observatoire.orb.local"
read -n 1 -s -r -p "Appuyez sur une touche pour fermer."
