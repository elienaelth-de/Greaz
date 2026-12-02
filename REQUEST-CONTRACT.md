# Contrat commun des demandes Greaz

GZ-05 — Version 1 à vérifier, 24 novembre 2026. Le contrat s'appuie sur les choix
approuvés de [PRODUCT-RULES.md](PRODUCT-RULES.md) : téléphone ou courriel au choix,
véhicule facultatif à la réception et première demande gratuite puis adhésion.
Les modalités du décompte gratuit restent à confirmer avant le contrôle serveur.

Le module [requests-v1.cjs](contracts/requests-v1.cjs) valide une soumission,
assemble un dossier depuis un contexte serveur et fournit des projections pour
les consommateurs. Il ne crée aucun endpoint, n'écrit pas dans Firestore et ne
remplace pas les parcours actuels. Le raccordement et les contrôles serveur
relèvent de GZ-06 ; les consommateurs administratifs et modèles relèvent de GZ-14.

## Soumission du client

`validateSubmission(body)` retourne un nouvel objet normalisé ou une
`ContractError` avec un code et un chemin de champ fixe, sans sa valeur.
`schema_version` vaut exactement `1` ; les champs inconnus sont refusés à chaque
niveau. Les champs facultatifs omis deviennent `null`. Une chaîne vide ne
remplace jamais une valeur requise ; pour une valeur facultative, utiliser
`null` ou omettre le champ au lieu d'envoyer `""`.

| Champ | Type et contrainte | Finalité |
| --- | --- | --- |
| `submission_id` | UUID v4 créé une seule fois pour l'envoi logique | Réutilisé lors d'un nouvel essai ; distinct de la référence affichée |
| `kind` | `quotation`, `appointment`, `maintenance_support`, `purchase_support` | Nature de la demande ; aucune location ou facture implicite |
| `entry.point` | `home`, `price_checker`, `client_drawer`, `account`, `garage`, `maintenance_popup`, `maintenance_simulator` | Contexte explicite, sans URL libre |
| `entry.professional_id` | Identifiant de professionnel facultatif | Conserver le garage choisi ; sa validité sera contrôlée côté serveur |
| `entry.referral_code` | Code partenaire facultatif, 32 caractères ASCII alphanumériques, tirets ou soulignements | Attribut de la demande, normalisé en majuscules. Ne prouve ni admissibilité ni récompense. |
| `entry.price_check` | Facultatif, réservé à une demande `quotation` issue du `price_checker` | Réparation et libellé du comparatif, prix saisi, fourchette indicative, source `real` ou `estimate`, et tranche kilométrique si connue. |
| `customer.first_name` | Texte non vide, maximum 80 caractères | Prénom, sans imposer le nom complet |
| `customer.last_name` | Texte facultatif, maximum 80 caractères | Nom de famille, conservé séparément du prénom |
| `customer.contact.channel` | `phone` ou `email`, jamais `both` | Moyen choisi |
| `customer.contact.value` | Valeur non vide et syntaxiquement valide | Seule cette coordonnée est obligatoire |
| `customer.secondary_contact` | Autre canal facultatif, même structure | Ne doit pas répéter le canal principal |
| `need.category` | `engine`, `battery`, `brakes`, `tires`, `climate`, `other`, `unknown` ou `null` | « Je ne sais pas » correspond à `unknown` |
| `need.description` | Texte facultatif, maximum 2 000 caractères | Catégorie ou description requise ; les deux ne sont pas imposées |
| `location.sector` | `{kind: city ou postal_code, value: texte}` | Secteur obligatoire ; ville au maximum 120 caractères ou code postal canadien normalisé |
| `location.service_address` | Texte facultatif, maximum 500 caractères | Lieu exact du service, distinct du secteur et du profil par défaut |
| `vehicle` | Objet facultatif ou `null` | Ne bloque pas la réception |
| `appointment_preference` | Facultatif, uniquement avec `kind: appointment` | Professionnel, date civile `YYYY-MM-DD` et créneau souhaité `morning`, `afternoon` ou `evening` |

Le téléphone est normalisé en `+1` suivi de 10 chiffres nord-américains ; une
validation de format ne prouve pas qu'il est joignable. Le domaine du courriel
est mis en minuscules, en conservant la partie locale. Un courriel fourni ne
prouve ni la possession d'un compte ni la propriété d'une demande.

Le véhicule contient `vehicle_id`, `make`, `model`, `year` et `odometer_km`, tous
facultatifs. L'année est un entier entre 1900 et 2100 ; le kilométrage est un
entier entre 0 et 2 000 000. Un objet entièrement vide devient `null`. L'identifiant
d'un véhicule enregistré doit être vérifié par le serveur avant de lire sa fiche ;
une valeur envoyée par le client n'autorise aucun accès. La copie des détails
sur la demande conserve le véhicule concerné même si son profil change ensuite.

Le contrat n'accepte ni assureur, ancienneté, financement, date de naissance,
mot de passe, montant payé ni texte de conditions commerciales dans ce besoin
ordinaire. Les résultats détaillés du simulateur de coûts restent dans son parcours propre
jusqu'à la définition d'une extension versionnée et utile à la prise en charge.

## Dossier assemblé côté serveur

`createRecord(body, serverContext)` attend exclusivement un contexte issu des
services de confiance. Ce second argument ne doit jamais être alimenté depuis
le corps envoyé par le navigateur. Le module assemble les données ; il ne
vérifie pas lui-même un jeton Firebase ni un paiement.

| Champ du dossier | Origine et sens |
| --- | --- |
| `schema_version` | `1` |
| `request_id` | Identifiant interne produit par le serveur, stable pour le dossier |
| `public_reference` | Référence d'affichage `GZ-` suivie de 8 à 24 caractères majuscules ou chiffres ; collision à gérer côté serveur |
| `submission_id` | UUID de l'envoi logique, conservé pour la reprise |
| `kind`, `entry`, `customer`, `need`, `location`, `vehicle`, `appointment_preference` | Copie normalisée de la soumission |
| `ownership.client_uid` | UID issu de l'authentification vérifiée, ou `null` |
| `ownership.link_state` | `authenticated` si soumis dans un contexte authentifié, sinon `unclaimed` |
| `eligibility` | Décision serveur, fondement, version de politique et date de vérification |
| `workflow` | Étape métier, renseignements manquants et date de revue |
| `appointment` | État distinct du dossier et identifiant du rendez-vous lorsqu'il existe |
| `notifications.admin` | Initialement `pending` ; enregistrement et livraison restent distincts |
| `created_at`, `updated_at` | Dates serveur ISO 8601 UTC ; aucun instant client faisant autorité |

Les décisions d'admissibilité autorisées sont :

| Décision | Fondement | Conséquence |
| --- | --- | --- |
| `allowed` | `first_free` ou `member` | Peut être qualifiée et traitée selon la prestation |
| `requires_membership` | `none` | Dossier enregistré en attente d'adhésion |
| `unverified` | `unknown` | Vérification nécessaire ; `checked_at: null` et aucun droit gratuit inventé |

L'assembleur refuse les combinaisons contradictoires. Il initialise toujours
`workflow.stage: received`, avec `missing: [vehicle]` si le véhicule est absent,
et `reviewed_at: null`. Une réception réussie ne vaut pas validation de la
complétude. Opérations précisera les données utiles avant de déclarer le dossier
prêt à chiffrer.

Les étapes du dossier sont `received`, `needs_information`, `ready_for_quote`,
`processing`, `proposal_available`, `failed` et `closed`. Pour l’affichage,
une fermeture ou un échec explicite est prioritaire, puis vient la décision
d’admissibilité, puis l’étape du dossier. Un état inconnu s’affiche « État à vérifier ».

Un `kind: appointment` initialise `appointment.state: requested`, sans identifiant
de rendez-vous confirmé. Les autres demandes initialisent `none`. Les états
ultérieurs `pending`, `confirmed`, `completed`, `failed` et `cancelled` seront alimentés par les
opérations autorisées de GZ-36 ; une préférence de créneau ne les produit jamais.

## Identité et reprise

Trois valeurs ont des usages différents :

| Valeur | Usage | Accès |
| --- | --- | --- |
| `public_reference` | Communication et affichage au client | N'autorise ni lecture, ni modification, ni rattachement |
| `submission_id` | Rejouer le même envoi logique | N'est pas une preuve d'identité ; GZ-06 doit le lier à un contexte serveur et vérifier le contenu |
| Preuve de rattachement ou d'accès | Prouver l'appartenance à la demande dans GZ-11 | Secret séparé, expirant et à usage contrôlé ; jamais dans les références publiques, les modèles administratifs ou les événements de mesure |

GZ-06 doit retourner le même dossier après double clic ou perte de l'accusé,
refuser la réutilisation d'un identifiant avec un autre contenu, et isoler les
contextes de deux clients. Aucun rattachement sur correspondance de courriel,
téléphone ou référence publique. Les champs `client_uid`, `role`, `is_member`,
`is_first_free`, `status`, `ownership`, `eligibility` et les jetons sont refusés
dans la soumission. Aucune autorisation n'est mise en œuvre par ces adaptateurs.

## Compatibilité des prospects Firestore

La projection `toLegacyLead(record, capabilities)` prépare la structure plate
des `leads`, avec `request_id` et `schema_version` pour identifier la nouvelle
version. Elle ne doit pas être envoyée aux anciens lecteurs sans adaptation.

| Dossier commun | Projection plate |
| --- | --- |
| Contact principal et secondaire | `client_phone` et `client_email`, avec `null` pour la coordonnée absente ; `contact_pref: phone ou email` |
| `customer.first_name` et `customer.last_name` | `client_name`, avec le nom de famille lorsqu’il est fourni |
| `location.sector` et `service_address` | `sector` et `address`, jamais une ville présentée comme adresse complète |
| Véhicule | `vehicle_id`, `vehicle_make`, `vehicle_model`, `vehicle_year`, `vehicle_km`, chacun nullable |
| Contexte | `entry_point`, `request_kind`, `source` compatible avec les familles existantes |
| Catégorie et description | `problem` en libellé français et `description` facultative |
| Référence et identité | `booking_code` public et `client_uid` serveur, nullable |
| Dates | `created_at` ISO ; lecteur adapté ou encodeur Timestamp à prévoir lors du raccordement Firestore |

`source` reste `conciergerie` pour accueil, vérificateur et Mon espace,
`popup-auto` pour la pop-up et `simulateur` pour l'entretien. Les nouveaux
libellés `formulaire` et `reservation_directe` distinguent les autres entrées.

| État affiché commun | Statut de projection |
| --- | --- |
| Reçue | `nouveau` |
| Informations à préciser | `attente_informations` |
| Prête à chiffrer | `en_traitement` |
| Proposition disponible | `traite` |
| Traitement interrompu | `echec` |
| Fermée | `ferme` |
| Attente d'adhésion | `attente_abonnement` |
| Admissibilité à vérifier | `admissibilite_a_verifier` |

Les capacités `single_contact`, `incomplete_vehicle`, `explicit_states` et
`iso_timestamps` déclarent ce qui a été vérifié dans le lecteur cible. Sans la
capacité nécessaire, la projection échoue avec `UNSUPPORTED_CONSUMER` ; elle ne
remplit jamais une coordonnée avec une chaîne fictive. Ces drapeaux sont une
barrière d'intégration, pas une détection automatique du code administratif.

Le suivi de Mon espace reconnaît les statuts historiques et les préférences
comme `sms`. GZ-14/GZ-36 portent sur les opérations et l’intégration de la
projection. Aucun nouvel écrit de rendez-vous ne doit être ajouté dans
`appointments` uniquement parce qu'une demande existe dans `leads`.

## Administration et modèles de notification

`toNotificationModel(record)` prépare un objet de texte structuré : référence,
état exact, prénom, libellé et valeur du contact choisi, secteur, adresse de
service nullable, véhicule ou « À préciser », besoin et action suivante. Il ne
contient ni UID, ni identifiant d'envoi, ni preuve de rattachement. Il n'envoie
aucun courriel et ne promet aucun délai de réponse.

Le modèle EmailJS actuel utilise `telephone`, `courriel`, `adresse`, `vehicule`,
`probleme` et `code_reservation`. Son adaptation doit afficher le contact choisi,
omettre l'autre coordonnée et distinguer secteur et lieu exact. Tester téléphone
seul et courriel seul dans le modèle réel ; ne pas mettre un libellé « Non fourni »
dans une destination d'envoi ou un lien `mailto:`. Le nouveau modèle structuré ne
doit pas être passé directement à l'ancien gabarit sans cette adaptation.

GZ-14 doit vérifier les files reçue/à compléter/attente d'adhésion, les relances,
la réception réelle et la reprise sans doublon. Toutes les chaînes restent du
texte non fiable à rendre par un mécanisme sûr ; ce contrat ne corrige pas les
insertions HTML existantes de GZ-41.

## Lecture des anciens dossiers

`readLegacyLead(id, data)` produit une vue explicitement marquée `legacy`, sans
modifier le document. Le code public à cinq chiffres reste lisible. Un champ
absent reste `null`, accompagné d'une anomalie utile au traitement.

- Un seul contact valide peut être proposé. S'il existe deux coordonnées sans
  préférence explicite, conserver les deux et signaler `contact_choice_unknown`.
  Aucun choix historique n'est inventé.
- Si le canal choisi manque ou est invalide, signaler
  `contact_preference_unavailable` et conserver les coordonnées disponibles pour
  revue ; ne pas basculer silencieusement vers l'autre canal.
- `attente_abonnement` conserve son sens. Un statut absent ou inconnu devient
  `unknown`, jamais automatiquement « Reçue ».
- L'ancien `client_uid` est conservé comme indication `legacy_unverified` ; les
  anciens booléens d'adhésion n'accordent aucun droit dans le nouveau contrat.
- Le véhicule peut être partiel. L'adresse historique n'est pas découpée
  arbitrairement pour produire une ville ou un code postal ; le secteur reste
  `null` et `sector_unverified` signale le besoin de confirmation.

Cette vue ne remplace pas les règles d'accès des anciens dossiers. Le serveur
doit autoriser leur lecture avant d'appeler le normaliseur.

## Exemples et validation

[request-examples.json](test-support/request-examples.json) contient cinq exemples
entièrement fictifs : courriel seul, téléphone seul, véhicule manquant, membre
qui revient et demande en attente d'adhésion. Chaque cas contient la soumission,
le contexte serveur d'exemple, le dossier et le résumé client attendu.

```sh
node --test tests/request-contract.test.cjs
npm test
```

Les tests vérifient les exemples, la normalisation, les champs interdits et
vides, les dates impossibles, l'admissibilité inconnue, les capacités des anciens
lecteurs, l'absence de secrets dans le résumé client et la lecture historique.
Ils ne remplacent pas la validation du panneau administratif, des modèles et des
règles déployées, dont les sources ne sont pas dans ce dépôt.

Validation locale du 24 novembre 2026 : **30 tests réussis** via `npm test`, dont
9 tests du contrat ; vérification syntaxique et `git diff --check` réussis.
Aucune écriture réelle, migration ou notification n'a été exécutée pour GZ-05.

Statut GZ-05 : **En cours, contrat prêt pour revue technique**. Le contrat peut
être utilisé pour préparer GZ-06/GZ-07 ; l'activation des écritures attend la
validation des consommateurs et des modalités commerciales encore ouvertes.
