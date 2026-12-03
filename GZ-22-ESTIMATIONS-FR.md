# GZ-22 — Sources et limites des estimations Greaz

Revue technique du 2 décembre 2026. Les barèmes internes ci-dessous sont identifiés par la version du code examinée pour GZ-22. Leur date d’établissement initiale et leurs données de référence ne sont pas documentées. La validation par une personne qualifiée en entretien automobile reste à faire avec Opérations.

| Fonction | Source et version | Hypothèses et limites | Confiance |
| --- | --- | --- | --- |
| Calendrier de Mon espace | Table `MAINTENANCE` de `index.html`, revue GZ-22 | Prochain multiple de l’intervalle après le kilométrage déclaré. Le calcul ignore le temps écoulé, l’usure, les travaux précédents et les variantes par moteur. La courroie de distribution est exclue des rappels génériques. | Faible pour une échéance individuelle. |
| Simulateur d’entretien | Tables `MAINTENANCE`, `DISTRIB_ITEMS` et `SEASONAL_TIRE` de `greaz-entretien.html`, revue GZ-22 | Kilométrage annuel estimé à partir de l’âge et du compteur, borné entre 8 000 et 35 000 km. Intervalles ×0,75 en ville, ×1,10 sur autoroute et ×1 en usage mixte. Coût estimé à partir des milieux de fourchette, majoration de 40 % pour les marques de la liste premium, deux changements saisonniers par an et projection à rythme constant. Aucune provenance d’échantillon établie pour ces coûts. | Faible pour une échéance ou un prix individuel. |
| Motorisation et distribution | Saisie client, décodage NIV NHTSA vPIC `DecodeVinValues` dans le simulateur, ou règles internes de détection GZ-22. | Le décodage utilise les spécifications déclarées au catalogue. Le modèle seul peut couvrir plusieurs motorisations. La distribution demeure une hypothèse de marque, modèle et année dans le simulateur, même avec un NIV décodé. Dans Mon espace, le mode local demande un carburant renseigné. Le mode historique peut déduire la motorisation et suppose l’essence à défaut d’indice, ce que la carte signale. | Plus élevée pour une spécification explicite et complète. Faible pour les déductions. |
| Historique et échéances inscrites | Fiche véhicule et collection Firestore `service_history`, schéma existant | L’historique déclaré s’affiche séparément des repères. Une facture ou une échéance inscrite provient du dossier. Les repères ne modifient aucune donnée d’historique. Les réponses laissées vides dans le questionnaire historique préservent les valeurs déjà enregistrées. | Selon la source de chaque entrée et ses justificatifs. |
| Comparaison par échantillon | Collection Firestore `price_checks`, méthode GZ-22 | Lecture de 600 entrées au maximum pour la catégorie choisie. Montants en dollars canadiens entre 0 $ et 100 000 $, bornes exclues, puis conservation de 20 % à 400 % de la médiane. Il faut au moins huit entrées retenues. Les 25e et 75e percentiles donnent les bornes. La date est celle de la soumission, sans garantie sur la date des travaux. La période et le nombre d’entrées sans date exploitable s’affichent. Aucun filtre par ville, véhicule, ancienneté, facture ou doublon. | Faible pour une comparaison individuelle ou un prix de marché représentatif. |
| Comparaison sans échantillon suffisant | `BAREME_PRIX` de `index.html`, revue GZ-22 | Barème indicatif conçu pour le Québec, date et échantillon de référence inconnus. Multiplicateurs de 1,35 pour la liste de marques premium, de 1,12 à trois ans ou moins et de 0,92 à douze ans ou plus. Aucun ajustement pour la ville, le kilométrage ou le modèle. La couverture des pièces, de la main-d’œuvre et des taxes varie selon les devis. | Faible. |

Le supplément du propriétaire Toyota Canada, millésime 2026, illustre l’usage conjoint du temps et du kilométrage et le rôle des conditions de conduite. Il sert de référence de validation, sans attribution du barème Greaz au constructeur. [Supplément du propriétaire 2026](https://www.toyota.ca/content/dam/toyota/pdf/2026_owners_supplement_en.pdf#page=26)

NHTSA décrit vPIC comme un catalogue de données déclarées par les fabricants. [Présentation de vPIC par NHTSA](https://www.nhtsa.gov/vehicle-manufacturers)

## Points à trancher avec Opérations et la personne qualifiée

1. Comparer les intervalles génériques aux calendriers de véhicules représentatifs par année, moteur et usage. Consigner les sources, les écarts et les intervalles à versionner ou à retirer.
2. Valider le traitement des échéances selon le temps, le kilométrage, l’usage intensif et les derniers travaux documentés. Définir les données minimales nécessaires pour calculer une prochaine date.
3. Définir les cas où Greaz peut utiliser une motorisation décodée et les cas où une confirmation est nécessaire avant de donner un repère.
4. Normaliser les prix déclarés par date des travaux, région, opération, pièces, main-d’œuvre et taxes. Définir les conditions minimales de fraîcheur, de taille et de comparabilité des échantillons.

La revue doit consigner la personne qui valide, la date, les décisions prises et les tickets d’implémentation qui en découlent.
