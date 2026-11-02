# Gabarits de dépôt des données – Observatoire ONDDL

Oct 28, 2026 · @Tonux Samb

Un fichier n'est accepté que s'il suit le gabarit du thème choisi au dépôt : finances, gouvernance ou indicateurs. Cette fiche s'adresse aux ARD et aux analystes qui déposent des fichiers dans l'espace de gestion de l'Observatoire.

## Règles communes à tout dépôt

| Point | Règle |
| --- | --- |
| Format | `.xlsx` ou `.xlsb`. Un ancien `.xls` doit être réenregistré en `.xlsx`, sinon il est refusé. |
| Thème | Finances, Gouvernance ou Indicateurs, choisi dans le formulaire. Un fichier déposé sous le mauvais thème n'est pas lu. |
| Région | La région couverte par le fichier. Les collectivités d'une autre région sont signalées. |
| Document source | Le document du catalogue d'où viennent les chiffres. Il est cité sur le site à côté de chaque donnée. |
| Édition | Le nom de la version, par exemple « ARD Kolda 2024 ». |
| Montants | En FCFA, en chiffres. Une case vide signifie « non renseigné ». Un texte à la place d'un nombre, ou une erreur de formule (`#REF!`, `#DIV/0!`), bloque la ligne. |

Les noms des collectivités sont rapprochés automatiquement du référentiel national (« Cne de Ndindy » → commune de Ndindy). Un nom introuvable ou ambigu n'est jamais rattaché au hasard : il produit une anomalie, à corriger dans la page de l'import.

## Finances (synthèse FL)

Le modèle est la synthèse régionale de finances locales de l'ARD, par exemple `SYNTHESE KOLDA FL.xlsx`. Chaque chapitre devient une ligne : collectivité, année, section, sens, montant prévu et montant réalisé.

**Deux dispositions sont lues, éventuellement dans le même classeur :**

| Disposition | Nom de la feuille | Contenu | Rôle |
| --- | --- | --- | --- |
| Une feuille par collectivité | le nom de la collectivité (« Ndindy ») | années en première ligne (2016 à 2034), en colonnes PRÉVU / EXÉCUTÉ ; chapitres en lignes | fait foi |
| Une feuille par année | se termine par « FL » et l'année (« KOLDA FL 2023 ») | collectivités en colonnes, Prévision / Réalisation | complète seulement ce qui manque |

**Lignes reconnues :**

- Les quatre blocs, désignés par leur titre : Recettes de fonctionnement, Dépenses de fonctionnement, Recettes d'investissement, Dépenses d'investissement.
- Une ligne de chapitre contient « Chap », « Chapitre » ou « Service » suivi de son numéro (« Chap 70 – Produits de l'exploitation »).
- Le total d'un bloc commence par « Total » et nomme le bloc (« TOTAL RECETTES FONCTIONNEMENT »). Le « Total général » et les récapitulatifs sont ignorés : ils sont recalculés.
- Une feuille sans année en première ligne est ignorée et signalée dans le rapport d'import.

**Contrôles automatiques :** montant négatif (bloquant), réalisé supérieur au prévu, total différent de la somme des chapitres, écart anormal entre deux exercices (plus de 5 fois en fonctionnement, 20 fois en investissement, au-delà d'un million de FCFA), et divergence entre les deux dispositions.

## Gouvernance (synthèse GL)

Le modèle est le gabarit ARD de gouvernance locale, d'environ 174 lignes, par exemple `Synthese_Reg_Kolda.xlsx`. Le fichier donne une ligne par collectivité et par année.

**Deux dispositions, comme pour les finances :**

| Disposition | Nom de la feuille | Contenu | Rôle |
| --- | --- | --- | --- |
| Une feuille par collectivité | le nom de la collectivité | années en colonnes, indicateurs en lignes | fait foi |
| Une feuille par année | se termine par « GL » et l'année (« KOLDA GL 2023 ») | collectivités en colonnes | complète seulement ce qui manque |

**Lecture des lignes :** la colonne B porte l'indicateur (reporté vers le bas tant qu'elle est vide), la colonne C le libellé du sous-indicateur. Les libellés doivent rester ceux du gabarit, par exemple « Nbre sessions tenues par an » ou « Effectif personnel hommes » : un libellé modifié n'est pas reconnu et il est signalé.

**Données retenues :** sessions du conseil ; personnel par sexe, âge, niveau d'étude, contrat et expérience ; conseillers et élus par sexe, âge, niveau d'étude, nombre de mandats et catégorie professionnelle ; bureau du conseil ; état civil ; fonds transférés ; charges. Seules les valeurs de base sont gardées : pourcentages et taux sont recalculés, et les totaux du fichier servent de contrôle.

**Feuilles ignorées :** Information générale, Sommaire, Finance locale budget CT (relève des finances), Liste des conseillers et Liste personnel (données personnelles, jamais lues).

**Contrôles automatiques :** valeur négative (bloquant), effectif non entier, total incohérent avec ses composantes, numérateur supérieur au dénominateur, feuille en double, divergence entre les deux dispositions, montants saisis en texte.

## Indicateurs (gabarit de valeurs)

Le modèle est le gabarit de valeurs, à télécharger depuis la page Imports de l'espace de gestion (`/gabarit-indicateurs.xlsx`). Il sert aux indicateurs saisis par les ARD, par exemple la publication du budget ou la participation citoyenne. Une ligne = une valeur, pour une collectivité, un indicateur et une année.

L'en-tête doit figurer dans les 10 premières lignes de la feuille, avec au minimum « Code indicateur » et « Année ». L'ordre des colonnes est libre.

| Colonne | Obligatoire | Contenu |
| --- | --- | --- |
| Région | non | pour la lecture humaine |
| Collectivité | oui, sauf si l'identifiant est rempli | nom de la collectivité |
| Identifiant vie-publique | conseillé | identifiant du référentiel ; prime sur le nom et évite toute erreur de rattachement |
| Code indicateur | oui | code du catalogue de l'atelier, par exemple `IND-02` |
| Année | oui | année sur 4 chiffres |
| Valeur | oui pour un indicateur chiffré | nombre |
| Modalité | oui pour un indicateur à modalités | une des modalités admises par l'indicateur (par exemple « oui ») |
| Preuve (lien) | conseillé | lien vers la pièce justificative ; attendu quand la modalité est « oui » |
| Date de la preuve | non | date de la pièce |
| Note | non | commentaire libre |

**Règles bloquantes :** code absent du catalogue ; indicateur lu directement dans vie-publique (il ne s'importe pas) ; identifiant inconnu ou collectivité hors de la région de l'import ; ni nom ni identifiant ; année illisible ; valeur vide ; modalité non admise ; valeur sous le minimum de l'indicateur.

**Alertes :** même valeur saisie deux fois (la première est retenue), valeur au-delà du seuil de vraisemblance, preuve manquante pour « oui », date de preuve illisible.

## Après le dépôt

Le traitement démarre dès le dépôt et dure de quelques secondes à quelques minutes. Le rapport de l'import liste chaque cellule rejetée ou normalisée, feuille et ligne à l'appui.

1. Les lignes arrivent **en brouillon**, avec leurs anomalies.
2. Une anomalie **bloquante** empêche la ligne d'avancer : corriger la valeur ou le rattachement dans la page de l'import, ou corriger le fichier et le redéposer.
3. Une **alerte** n'empêche rien : la vérifier, puis la marquer comme traitée avec une note.
4. L'analyste propose le lot à la validation ; un validateur autre que le déposant le vérifie, puis le publie sur le site.

**Erreurs les plus fréquentes :**

| Message | Cause | Correction |
| --- | --- | --- |
| Fichier illisible | ancien format `.xls` | réenregistrer en `.xlsx` |
| Aucun montant lu / aucune valeur lue | mauvais thème choisi, ou gabarit modifié | redéposer sous le bon thème, ou revenir au gabarit |
| Feuille ignorée (disposition non reconnue) | pas d'années en première ligne, ou nom de feuille annuelle sans « FL » / « GL » | rétablir la disposition du gabarit |
| Collectivité non rattachée | nom de feuille ou de collectivité introuvable ou ambigu | choisir la collectivité dans la page de l'import ; en Indicateurs, remplir l'identifiant vie-publique |
| Libellé non reconnu (gouvernance) | libellé de la colonne C modifié | reprendre le libellé exact du gabarit |
| Valeur illisible / erreur de formule | texte ou `#REF!` à la place d'un nombre | saisir le nombre, ou laisser la case vide si la donnée n'existe pas |

Pour toute question sur un gabarit, contacter l'équipe de l'Observatoire avant de modifier la structure d'un fichier.
