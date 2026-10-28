# obs_governance : clés de `extra_indicators`

Généré à partir de `services/donnees/app/importeurs/gouvernance.py` (gabarit ARD « Synthese_Reg_<Région> »).

Une ligne `obs_governance` = une collectivité × une année × une source (`uk` = `<entity>|<year>|<source_edition sluggifiée>`).
`council_sessions_held` est une colonne ; toutes les autres valeurs sont dans `extra_indicators`.

Seules les valeurs de base sont stockées. Pourcentages, taux et totaux se recalculent à la lecture (ex. part des femmes élues = `elected_women / (elected_men + elected_women)`). Une clé absente = valeur non renseignée dans le fichier.

| Groupe | Clé | Unité | Libellé du gabarit (motif) |
|---|---|---|---|
| personnel par sexe | `staff_men` | nombre | `^effectif personnel hommes$` |
| personnel par sexe | `staff_women` | nombre | `^effectif personnel femmes$` |
| personnel par âge | `staff_age_under35` | nombre | `^nbre personnel de 35 ans$` |
| personnel par âge | `staff_age_35_50` | nombre | `^nbre personnel 35 a 50 ans$` |
| personnel par âge | `staff_age_over50` | nombre | `^nbre personnel de 50 ans$` |
| personnel par niveau d'étude | `staff_edu_cfee` | nombre | `^nbre personnel niveau cfee$` |
| personnel par niveau d'étude | `staff_edu_bfem` | nombre | `^nbre personnel niveau bfem$` |
| personnel par niveau d'étude | `staff_edu_bac` | nombre | `^nbre personnel niveau bac$` |
| personnel par niveau d'étude | `staff_edu_licence` | nombre | `^nbre personnel niveau licence$` |
| personnel par niveau d'étude | `staff_edu_master` | nombre | `^nbre personnel niveau master$` |
| personnel par niveau d'étude | `staff_edu_doctorate` | nombre | `^nbre personnel niveau doctorat$` |
| personnel par niveau d'étude | `staff_edu_other` | nombre | `^nombre personnel autres niveaux` |
| personnel par contrat | `staff_cdi` | nombre | `^nombre d agents ayant un cdi$` |
| personnel par contrat | `staff_cdd` | nombre | `^nombre d agents ayant un cdd$` |
| personnel par contrat | `staff_temporary` | nombre | `^nombre d agents temporaires$` |
| personnel par contrat | `staff_contract_other` | nombre | `^nombre d agents ayant d autres types` |
| personnel par expérience | `staff_exp_under5` | nombre | `^nombre personnel ayant une experience de 5 ?ans$` |
| personnel par expérience | `staff_exp_5_10` | nombre | `^nombre personnel ayant une experience de 5 a 10 ans$` |
| personnel par expérience | `staff_exp_11_15` | nombre | `^nombre personnel ayant une experience (de )?11 a 15 ans$` |
| personnel par expérience | `staff_exp_16_20` | nombre | `^nombre personnel ayant une experience (de )?16 a 20 ans$` |
| personnel par expérience | `staff_exp_over20` | nombre | `^nombre personnel ayant une experience de plus de 20 ans$` |
| conseillers | `councillors_total` | nombre | `^nombre total de conseillers$` |
| élus par sexe | `elected_men` | nombre | `^nombre elus hommes$` |
| élus par sexe | `elected_women` | nombre | `^nombre elus femmes$` |
| bureau du conseil | `bureau_women` | nombre | `^nombre de femmes$` |
| bureau du conseil | `bureau_members` | nombre | `^nombre total d elus$` |
| élus par âge | `elected_age_under35` | nombre | `^nombre elus moins de 35 ans$` |
| élus par âge | `elected_age_35_50` | nombre | `^nombre elus 35 a 50 ans$` |
| élus par âge | `elected_age_over50` | nombre | `^nombre elus plus de 50 ans$` |
| élus par niveau d'étude | `elected_edu_none` | nombre | `^nombre d elus n ayant aucun niveau` |
| élus par niveau d'étude | `elected_edu_primary` | nombre | `^n\w*bre elus ayant le niveau elementaire$` |
| élus par niveau d'étude | `elected_edu_middle` | nombre | `^n\w*bre elus ayant le niveau moyen$` |
| élus par niveau d'étude | `elected_edu_secondary` | nombre | `^n\w*bre elus ayant le niveau secondaire$` |
| élus par niveau d'étude | `elected_edu_higher` | nombre | `^n\w*bre elus ayant le niveau superieur$` |
| élus par niveau d'étude | `elected_edu_other` | nombre | `^nombre elus ayant d autres niveaux` |
| élus par nombre de mandats | `elected_mandates_1` | nombre | `^nombre elus ayant 1 mandat$` |
| élus par nombre de mandats | `elected_mandates_2` | nombre | `^nombre elus ayant 2 manda[nt]+s?$` |
| élus par nombre de mandats | `elected_mandates_3plus` | nombre | `^nombre elus ayant 3 manda[nt]+s?` |
| élus par catégorie professionnelle | `elected_prof_civil_servants` | nombre | `^fonctionnaires non enseignants$` |
| élus par catégorie professionnelle | `elected_prof_teachers` | nombre | `^e[sn]+eignants` |
| élus par catégorie professionnelle | `elected_prof_traders` | nombre | `^commercants` |
| élus par catégorie professionnelle | `elected_prof_farmers` | nombre | `^agriculteurs` |
| élus par catégorie professionnelle | `elected_prof_artisans` | nombre | `^artisa\w*` |
| élus par catégorie professionnelle | `elected_prof_housewives` | nombre | `^menageres$` |
| élus par catégorie professionnelle | `elected_prof_other` | nombre | `^autres?\b` |
| fonctionnement du conseil | `council_sessions_held` (colonne) | nombre | `^nbre sessions tenues par an$` |
| fonctionnement du conseil | `committee_meetings` | nombre | `^nombre (de )?reunions tenues par commission` |
| fonctionnement du conseil | `deliberations_submitted` | nombre | `^nombre de deliberations soumises` |
| fonctionnement du conseil | `deliberations_rejected` | nombre | `^nombre de deliberations rejetees` |
| fonds transférés | `fdd_amount` | FCFA | `^montant fdd$` |
| fonds transférés | `fect_amount` | FCFA | `^montant fect` |
| charges | `payroll` | FCFA | `^masse salariale$` |
| charges | `admin_services_cost` | FCFA | `^cout des services administratifs et techniques$` |
| état civil | `civil_sites_registers_num` | nombre | numérateur du bloc `^pourcentage de sites d etat civil` |
| état civil | `civil_sites_registers_den` | nombre | dénominateur du bloc `^pourcentage de sites d etat civil` |
| état civil | `civil_centres_agent_num` | nombre | numérateur du bloc `^pourcentage de centres d etat civil` |
| état civil | `civil_centres_agent_den` | nombre | dénominateur du bloc `^pourcentage de centres d etat civil` |
| état civil | `localities_within_5km_num` | nombre | numérateur du bloc `^pourcentage de quartiers` |
| état civil | `localities_within_5km_den` | nombre | dénominateur du bloc `^pourcentage de quartiers` |
| état civil | `children_declared_num` | nombre | numérateur du bloc `^pourcentage d enfants de (0 )?12 mois declares` |
| état civil | `children_declared_den` | nombre | dénominateur du bloc `^pourcentage d enfants de (0 )?12 mois declares` |
| état civil | `children_registered_num` | nombre | numérateur du bloc `^pourcentage d enfants enregistres` |
| état civil | `children_registered_den` | nombre | dénominateur du bloc `^pourcentage d enfants enregistres` |
| état civil | `children_certificates_num` | nombre | numérateur du bloc `^pourcentage d enfants de (0 )?12 mois dont les actes` |
| état civil | `children_certificates_den` | nombre | dénominateur du bloc `^pourcentage d enfants de (0 )?12 mois dont les actes` |

Contrôles faits à l'import (anomalies de l'atelier) : total du fichier ≠ somme des sous-indicateurs (TOTAL_INCOHERENT), effectif du personnel ou des élus différent selon la ventilation (EFFECTIFS_INCOHERENTS), numérateur > dénominateur (NUMERATEUR_SUP_DENOMINATEUR), délibérations rejetées > soumises, femmes du bureau > membres du bureau, effectif non entier, valeurs illisibles, libellé inconnu du gabarit.
