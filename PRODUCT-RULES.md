# Règles des demandes et du contact Greaz

GZ-03 — Spécification à vérifier du 24 novembre 2026. Produit/UX et Opérations utilisent
ces règles pour harmoniser la réception des demandes, le chiffrage et la
réservation. Le tableau ci-dessous distingue les décisions approuvées des
modalités opérationnelles encore proposées.

## Décisions et validation

| Sujet | Règle | Validation |
| --- | --- | --- |
| Contact initial | Le client choisit téléphone ou courriel. Seul le moyen choisi est obligatoire ; le second reste facultatif. | Approuvé par le propriétaire dans la conversation |
| Première demande et adhésion | Une première demande gratuite, puis une adhésion active pour les suivantes. Appliquer la règle à tous les points d'entrée. | Approuvé par le propriétaire le 24 novembre 2026 dans la conversation |
| Véhicule à la réception | Le client peut envoyer sa demande sans détails du véhicule. L'équipe recueille les précisions utiles avant de préparer les prix. | Approuvé par le propriétaire le 24 novembre 2026 dans la conversation |
| Délai de réponse | « Notre équipe te recontactera », sans délai fixe annoncé. Distinguer la durée de saisie du délai de réponse de l'équipe. | Approuvé par le propriétaire le 24 novembre 2026 dans la conversation |
| Service sur place | Proposition : ville ou code postal à la réception ; adresse exacte avant de confirmer une intervention à cette adresse. | Validation Opérations attendue |
| Données de profil | Proposition : naissance, assureur et financement absents des demandes ordinaires et de l'inscription obligatoire. Les outils facultatifs qui en ont besoin expliquent leur usage. | Validation Produit/Opérations attendue |

La décision téléphone ou courriel ne change pas l'authentification du compte :
avec la méthode actuelle, créer un compte nécessite un courriel et un mot de
passe. Une personne ayant demandé de l'aide par téléphone peut créer son compte
plus tard ; l'ajout d'un courriel ne conditionne pas la réception de sa demande.

## Moments de collecte proposés

| Renseignement | Réception du besoin | Avant de préparer les prix | Avant confirmation du rendez-vous |
| --- | --- | --- | --- |
| Problème | Catégorie ou description, avec « Je ne sais pas » | L'équipe précise la prestation et les symptômes utiles | Confirmer la prestation retenue |
| Prénom | Obligatoire | Réutiliser | Réutiliser ; nom complet seulement si nécessaire à l'opération |
| Moyen choisi | Téléphone ou courriel valide, selon le choix explicite | Vérifier que l'équipe peut joindre le client | Confirmer le moyen utile au rendez-vous ; expliquer tout besoin supplémentaire |
| Secteur | Ville ou code postal | Confirmer la zone desservie | Adresse du garage ou lieu d'intervention explicite |
| Véhicule | Facultatif ; distinguer inconnu et non applicable | Marque, modèle et année si nécessaires à la prestation ; motorisation, kilométrage ou NIV seulement si utiles | Véhicule concerné clairement identifié |
| Créneau | Facultatif, présenté comme préférence | Recueillir si utile | Accord explicite du prestataire et du client |
| Compte | Facultatif à la réception | Ne pas exiger un profil complet pour compléter le besoin | Appliquer les droits de service approuvés sans imposer assureur ou financement |
| Adresse complète | Reporter, sauf besoin de localisation précis expliqué | Demander si le prix dépend du déplacement | Obligatoire pour un service sur place |
| Assureur, ancienneté, naissance, financement | Omettre des demandes ordinaires | Omettre sauf service distinct avec finalité établie | Pas de blocage générique |
| Code partenaire | Facultatif ; réutiliser une attribution connue | Ne bloque pas le dossier | Ne constitue ni une preuve d'identité ni une preuve de paiement |

La demande initiale n'exige pas les détails du véhicule. Un outil facultatif de
calcul d'entretien peut en avoir besoin pour calculer son résultat ; cette
exigence du calcul ne doit pas empêcher de demander de l'aide sans ces détails.

Un dossier reçu n'est pas automatiquement prêt à chiffrer. Le responsable de
traitement indique les précisions nécessaires dans le même dossier ; il ne
demande pas au client de soumettre un nouveau formulaire.

## Matrice des points d'entrée

Les étapes proposées s'appliquent aux visiteurs, comptes non membres et membres.
Tous les points d'entrée appliquent la première demande gratuite puis l'adhésion
active pour les suivantes. Les modalités de décompte restent à préciser.

| Entrée et code actuel | Nature de l'action | Coordonnées et véhicule proposés | Prochaine étape |
| --- | --- | --- | --- |
| Accueil, `ccSubmit` | Demande de soumission ou d'aide | Collecte initiale minimale ; véhicule facultatif | Accuser réception après enregistrement ; préciser les informations ou l'adhésion manquantes |
| Panneau de demande, `submitClient` | Même besoin que l'accueil | Mêmes exigences, indépendamment du formulaire d'origine | Même état et même règle d'admissibilité que l'accueil |
| Vérificateur de prix vers le formulaire | Demande d'aide après une estimation | Réutiliser le contexte de réparation ; client confirme les informations | Une estimation indicative ne devient pas une soumission ferme |
| Mon espace vers le formulaire | Nouvelle demande d'un client connu | Résumé modifiable du contact et du secteur ; choix explicite du véhicule si plusieurs | Réutiliser les données confirmées sans collecter tout le profil |
| Fiche garage, `submitBooking` | Demande de rendez-vous | Même choix de contact ; garage et créneau souhaité ; véhicule utile à la prestation | Afficher « Rendez-vous demandé » jusqu'à confirmation du prestataire |
| Pop-up entretien, `lpSubmit` | Estimation indicative et capture de besoin aujourd'hui liées | Proposition : distinguer le calcul de l'estimation d'une demande d'accompagnement ; ne pas exiger un contact pour un calcul seul | La demande d'aide explicite suit les mêmes règles qu'une demande équivalente sur l'accueil |
| Simulateur, `saveLead` | Demande d'accompagnement après un calcul | Réutiliser uniquement le véhicule et les résultats pertinents ; contact au choix | Qualifier réparation, entretien ou accompagnement avant achat ; décider le périmètre commercial de ce dernier |
| Location, `saveRentalLead` | Intérêt pour une offre distincte | Exigences propres à la location à valider séparément | Ne pas consommer implicitement une demande gratuite de réparation |

Les avis, messages, factures, transferts de véhicule et simples calculs ne sont
pas de nouvelles demandes de soumission. La visite d'une page ou l'ouverture
d'un formulaire ne doit pas consommer un droit.

## Matrice commerciale et modalités à préciser

Le propriétaire a confirmé la règle commune : une première demande gratuite,
puis une adhésion active pour les suivantes, à tous les points d'entrée. Les
modalités de décompte et les cas particuliers listés après la matrice restent à
valider avec Produit/Opérations.

| État client | Première demande admissible | Demande suivante | Information à montrer avant la saisie |
| --- | --- | --- | --- |
| Visiteur sans compte | Traitable après enregistrement | Selon droit vérifié : adhésion requise | Première demande offerte ; demandes suivantes réservées aux membres, sans création de compte obligatoire pour exposer son besoin |
| Compte non membre | Même règle que le visiteur | En attente d'adhésion | Restriction visible avant de remplir le formulaire ; choix de s'abonner ou revenir plus tard |
| Membre actif confirmé | Traitable | Traitable | Droit actif, sans invitation bloquante à se réabonner |
| Paiement commencé ou activation en cours | Appliquer le droit existant vérifié | Ne pas assimiler un paiement commencé à une adhésion active | État d'activation exact et action de suivi |
| Admissibilité inconnue ou lecture en échec | Ne pas déduire automatiquement un droit gratuit | Faire vérifier le droit avant de promettre le traitement | Expliquer la vérification ; conserver les données sans annoncer un prix ni une réservation |

GZ-06 et GZ-27 doivent rendre la décision côté serveur : un compteur navigateur,
un courriel saisi, un code public ou un booléen modifiable par le client ne
suffisent pas. Le contrôle ne doit pas révéler l'activité d'un autre client.

Pour appliquer cette politique, Produit/Opérations doivent aussi définir :

- L'unité du droit gratuit : personne, compte ou autre critère, et la manière de
  traiter les visiteurs sans imposer un compte au premier contact.
- Le moment où ce droit est consommé : réception d'un dossier admissible ou
  autre événement métier, sans consommation en cas d'échec de sauvegarde.
- Le traitement des doublons, annulations, dossiers incomplets et demandes qui
  ne peuvent pas être prises en charge.
- Le périmètre des réservations directes et de l'accompagnement avant achat.
- Le traitement d'une adhésion expirée et le comportement des dossiers déjà
  reçus lorsque l'adhésion change.

## États du dossier et messages proposés

Ces libellés décrivent le sens métier. Le mapping vers les champs persistés sera
défini dans GZ-05 ; il ne faut pas changer silencieusement les statuts existants.

| État | Condition | Message et prochaine action |
| --- | --- | --- |
| Brouillon local | Aucun accusé d'enregistrement confirmé | « Ta demande n'a pas encore été envoyée. » Reprendre ou réessayer |
| Demande reçue | Enregistrement confirmé ; qualification encore nécessaire | « Demande reçue. Notre équipe te recontactera. » Afficher référence et moyen choisi |
| Informations à préciser | Une précision empêche de préparer des prix | « Nous devons préciser ton véhicule ou ton besoin. » Nommer les informations utiles |
| Adhésion à vérifier | Droit inconnu ou service d'admissibilité indisponible | « Ta demande est enregistrée. Nous vérifions sa prise en charge. » Ne pas annoncer qu'elle est traitée |
| Attente d'adhésion | Dossier enregistré, droit requis non actif selon politique approuvée | « Ta demande est enregistrée en attente d'adhésion. » Expliquer comment la débloquer |
| Prête à chiffrer | Besoin, véhicule utile, secteur et droit de traitement suffisants | L'équipe prépare les options ; aucune promesse de prix ou de délai non validée |
| Proposition disponible | Une option documentée peut être présentée | Afficher prestation, conditions, prix et prochaine action selon l'offre réelle |
| Rendez-vous demandé | Préférence transmise, accord du garage non obtenu | « Créneau souhaité, en attente de confirmation. » |
| Rendez-vous confirmé | Prestataire, prestation, lieu, date et heure acceptés | « Rendez-vous confirmé. » Afficher les informations convenues |

Une notification échouée ne transforme pas un dossier enregistré en échec de
sauvegarde. Le suivi de livraison et la reprise relèvent de GZ-14/GZ-28.

## Traitement administratif proposé

Opérations suit séparément les dossiers à qualifier, ceux qui attendent une
adhésion et ceux qui sont prêts à chiffrer. Un responsable reprend le client
par le moyen choisi et ajoute les précisions au dossier d'origine.

| Situation | Action Opérations | Critère de reprise |
| --- | --- | --- |
| Véhicule inconnu | Demander marque/modèle/année, ou aider à identifier le véhicule ; demander le NIV seulement si utile | Précisions suffisantes pour la prestation demandée |
| Téléphone seul | Contacter par téléphone ; distinguer appel et SMS avant de choisir le canal d'envoi | Échange possible sans inventer de courriel |
| Courriel seul | Répondre par courriel | Ne pas bloquer la qualification faute de téléphone |
| Contact invalide ou sans réponse | Signaler le problème dans le dossier ; définir avec Opérations la cadence de relance et la durée de conservation | Coordonnée corrigée ou décision de clôture documentée |
| Service sur place | Vérifier la zone, puis recueillir le lieu exact utile à l'intervention | Adresse et disponibilités confirmées avant réservation |
| Adhésion requise | Expliquer l'état exact et la prochaine action ; éviter la préparation présentée comme acquise | Droit actif vérifié ou exception approuvée |
| Échec de notification | Retrouver le dossier dans la file et reprendre l'envoi | Absence de doublon de demande |

GZ-14 vérifiera ces traitements avec les modèles et le panneau administratif.
Les cases manquantes ne doivent pas être remplies par des coordonnées fictives.

## Répartition de la mise en œuvre

| Ticket | Application des décisions |
| --- | --- |
| GZ-05 | Modèle commun, états, origine et champs nécessaires |
| GZ-06 et GZ-27 | Admissibilité faisant autorité et droits d'adhésion |
| GZ-07 et GZ-08 | Formulaire court et entrées cohérentes |
| GZ-09 à GZ-12 | Inscription facultative après demande, profil et véhicule progressifs, rattachement prouvé |
| GZ-13 et GZ-36 | Confirmation exacte et suivi des états |
| GZ-14 et GZ-15 | Réception administrative et validation de bout en bout |
| GZ-32 et GZ-34 | Finalité des champs et complétion contextualisée du profil |

## Conditions de clôture de GZ-03

La règle commerciale commune, le véhicule facultatif à la réception et l'absence
de délai fixe sont approuvés. Statut proposé dans le suivi : **À vérifier**.
La clôture nécessite la validation Opérations des services sur place, des dossiers
incomplets et des modalités de décompte du droit gratuit listées ci-dessus.
Reporter les décisions retenues et cette référence dans le classeur d'équipe.
GZ-03 ne modifie pas lui-même les formulaires, les paiements ou les règles serveur.

Référence : [fiche GZ-03 du document consolidé](docs/GREAZ-SUIVI-CONSOLIDE-FR.md#gz-03).
