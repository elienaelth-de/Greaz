# Mesure des demandes et des inscriptions Greaz

GZ-04 — Protocole et instrumentation locale du 24 novembre 2026. La référence
commerciale reste [PRODUCT-RULES.md](PRODUCT-RULES.md). Les mesures séparent
l'intérêt pour un formulaire, sa soumission, son enregistrement et son résultat
opérationnel. Un dossier en attente d'adhésion est enregistré, mais ne prouve ni
une prise en charge ni un rendez-vous confirmé.

## Événements disponibles

| Événement | Déclenchement | Lecture |
| --- | --- | --- |
| `flow_started` | Premier focus dans un champ reconnu, ou première tentative ; ouverture de l'assistant pour l'inscription | Début de parcours engagé, pas une visite de page |
| `submit_attempted` | Appel à la fonction d'envoi, avant validation ; dernier envoi de l'assistant pour l'inscription | Tentative, pas un enregistrement |
| `validation_failed` | Validation bloquante de l'interface | Premier groupe de champs bloquant ; aucune valeur de champ |
| `record_saved` | Résolution réussie de l'écriture de demande ou rendez-vous | Accusé d'écriture ; ne signifie pas que la notification est livrée |
| `record_failed` | Échec avant l'accusé d'écriture | Échec de préparation ou d'enregistrement ; aucun texte d'erreur exporté |
| `record_queued` | Appel de mise en file du simulateur après échec | Tentative de conservation sur l'appareil ; ni réception serveur, ni preuve que le stockage local a réussi |
| `auth_created` | Auth confirme la création du compte | Compte Auth créé ; profil potentiellement incomplet |
| `signup_completed` | Auth créé et écriture du profil réussie | Inscription persistée ; distincte d'une connexion ou d'une complétion ultérieure |
| `signup_failed` | Échec avant persistance complète de l'inscription | Distinguer avec `auth_created` une initialisation de profil interrompue |
| `claim_confirmed` | Le serveur renvoie la demande rattachée après confirmation | Un rattachement confirmé dans ce parcours local |
| `claim_failed` | Refus ou confirmation indisponible après une tentative de rattachement | Échec ou résultat inconnu pour cette tentative |

Les tentatives d'un parcours restent dans le même groupe jusqu'à une réussite.
Un nouvel envoi après réussite ouvre un autre parcours. La déduplication porte
sur les parcours d'une même page, pas sur les personnes ni sur les dossiers
serveur ; recharger une page recommence la mesure. Une fermeture interrompt la
collecte et ne prouve pas un abandon définitif.

## Dimensions autorisées

| Champ | Valeurs ou usage |
| --- | --- |
| `entry` | `concierge`, `client_drawer`, `booking`, `maintenance_popup`, `maintenance_simulator`, `signup`, `request_home`, `request_account`, `request_price_checker`, `request_client_drawer`, `claim` |
| `contact` | `phone`, `email`, `both`, `unknown` ; préférence si disponible, sinon exigence actuelle du formulaire |
| `device` | `mobile` si largeur < 768, `tablet` de 768 à 1023, `desktop` à partir de 1024 pixels, au chargement |
| `group` | `problem`, `identity`, `contact`, `location`, `vehicle`, `availability`, `account`, `profile`, `multiple`, `unknown` |
| `status` | `nouveau`, `attente_abonnement`, `en_attente`, `unknown` ; état à la création uniquement |
| `flow` | Compteur temporaire de parcours, sans lien avec un compte ou une référence publique |
| `elapsed_ms` | Durée depuis le début du parcours, arrondie à 100 ms, plafonnée à une heure |

La collecte refuse les champs inconnus et les valeurs hors liste. Ni coordonnées,
nom, texte libre, URL, UID Firebase, mot de passe, NIV, plaque, adresse, document
ni référence de dossier ne sont acceptés. Aucune empreinte de navigateur, aucun
identifiant durable et aucune donnée saisie dans les champs ne sont lus par le
module de mesure. Les hooks métier lui transmettent uniquement les catégories
fixes définies ci-dessus.

Le champ `contact: both` expose la contrainte actuelle de certains formulaires ;
il ne représente pas le choix téléphone ou courriel approuvé pour la prochaine
version. `unknown` reste visible dans le rapport au lieu d'être supprimé.

## Couverture des points d'entrée

Les formulaires historiques, le simulateur et l’assistant d’inscription émettent
les événements disponibles dans leur contexte. Le formulaire court distingue
l’accueil, Mon espace, le vérificateur et le tiroir client par le point d’entrée
du brouillon. Il compte les nouvelles demandes et leurs reprises. Les éditions
d’une demande existante sont hors de ce décompte. Le point d’entrée provient
d’une liste fixe, sans collecte de l’URL ou des paramètres de campagne.

Le rattachement mesure les confirmations demandées depuis le compte. Une
nouvelle tentative avant confirmation reste dans le même parcours de page.
La preuve, la référence de demande et les valeurs du compte ne figurent jamais
dans les événements. Les rattachements de production exigent encore un agrégat
serveur distinct pour mesurer une cohorte entière.

Le simulateur signale le résultat de ses deux essais immédiats. Une reprise
automatique de la file lors d'une visite ultérieure n'est pas associée au parcours
initial et n'est pas comptée comme sa conversion. Un rendez-vous enregistré en
`en_attente` reste une demande de rendez-vous.

## Exécuter et examiner les mesures locales

Suivre [DEVELOPMENT.md](DEVELOPMENT.md) pour les émulateurs. Le module est actif
uniquement dans le mode local déjà défini pour les deux pages. Il conserve au
maximum 500 événements en mémoire, sans écrire dans Firestore, le stockage du
navigateur ou un service tiers. La fermeture ou le rechargement efface les mesures.
Un dépassement augmente `dropped_events` ; le rapport devient incomplet.

Dans la console de développement du navigateur, après des essais fictifs :

```js
JSON.stringify(GreazMetrics.snapshot(), null, 2)
```

Enregistrer cette sortie JSON comme fichier de test avant de recharger. Pour
recommencer une mesure sans recharger : `GreazMetrics.clear()`.

```sh
node scripts/metrics-report.cjs chemin/mesures-locales.json
```

Exemple reproductible entièrement synthétique, sans utilisateur réel :

```sh
node scripts/metrics-report.cjs test-support/metrics-example.json
```

L'exemple contient un parcours concierge, trois tentatives, une erreur de
contact, un échec d'écriture puis un dossier enregistré en attente d'adhésion.
Il contient aussi une inscription dont Auth est créé mais le profil échoue.
Ces nombres vérifient la lecture du rapport ; ils ne mesurent pas la production.

## Indicateurs et dénominateurs

| Indicateur | Calcul | Limite |
| --- | --- | --- |
| Enregistrement après début | Parcours de nouvelle demande ayant un accusé d’écriture / parcours de nouvelle demande commencés | Inclut les dossiers en attente d’adhésion, présentés séparément |
| Tentative après début | Parcours avec au moins une tentative / parcours commencés | Un clic invalide reste une tentative |
| Erreurs par groupe | Nombre de validations bloquantes par groupe et segment | Une personne peut provoquer plusieurs erreurs |
| Échecs d'enregistrement | Nombre d'événements `record_failed` | Compter séparément les parcours finalement enregistrés après reprise |
| Inscription persistée | Parcours `signup_completed` / parcours d'inscription commencés | Le passage Auth seul ne suffit pas |
| Mise en file locale | Nombre de tentatives de mise en file | Jamais assimilé à un dossier reçu |
| Rattachement réussi en local | Parcours de rattachement confirmés par le serveur / parcours avec au moins une tentative | Le rapport fournit aussi le nombre de tentatives et d’échecs. Le taux porte sur les parcours de page, sans dédoublonnage entre appareils. |
| Rendez-vous confirmé | Dossiers admissibles avec confirmation effective / dossiers admissibles de la cohorte | Non déduit de `record_saved` ; changement d'état serveur nécessaire |
| Client joignable | Dossiers avec échange réussi / dossiers ayant fait l'objet d'une tentative de contact | À renseigner dans le système opérationnel |
| Charge de suivi | Minutes de traitement et nombre de relances / dossiers traités | À agréger par Opérations sans exporter leur contenu |
| Première réponse | Temps entre réception et premier contact de l'équipe | À calculer côté serveur, distinct de la durée de saisie |

Le rapport fournit les comptes par entrée, contact et appareil, les erreurs et
les taux d’enregistrement, d’inscription et de rattachement. Un dénominateur absent donne `null`.
Les mesures non disponibles sont explicitement listées, sans être remplacées
par des zéros.

## Période de référence proposée

Produit/Opérations valident une fenêtre de **14 jours consécutifs et au moins
100 parcours engagés** avant la comparaison avec la version simplifiée. Si le
volume est inférieur, prolonger la fenêtre et publier les comptes observés sans
annoncer de gain. Ce seuil est un minimum de travail proposé, pas une garantie
de significativité statistique.

Fixer avant le début la révision applicative, les dates et le fuseau
America/Toronto, les entrées incluses, le traitement des tests, des robots et des
réouvertures. Conserver la même définition entre les périodes. Comparer les
segments avec leurs effectifs ; un segment de moins de 30 parcours est signalé
comme limité. Comparer également les statuts, la joignabilité et la charge de
suivi pour éviter de confondre hausse de saisies et hausse de dossiers traitables.

La cohorte opérationnelle doit avoir le même recul après réception, proposé à
7 jours, pour mesurer la joignabilité et les rendez-vous. Les dossiers trop
récents restent « résultat en attente ». Les définitions commerciales de GZ-03
doivent être arrêtées avant cette observation.

## Rapport de référence au 24 novembre 2026

| Mesure | État |
| --- | --- |
| Fenêtre de production observée | Non démarrée |
| Effectif de production | Non mesuré |
| Taux d'enregistrement, d'inscription et de rendez-vous | Non disponibles |
| Joignabilité et charge de suivi | Non disponibles |
| Exemple synthétique | Exécutable ; ne contribue pas à la référence |
| Collecte automatique en production | Désactivée |

GZ-04 reste **En cours** dans Kellasi. Le module local permet de vérifier le
dictionnaire et les déclenchements ; il ne fournit pas encore une référence de
production. Pour clôturer, il faut un collecteur approuvé et limité à ce schéma,
une durée de conservation définie, les agrégats opérationnels de rattachement et
de résultat, puis le rapport sur la fenêtre validée. Le schéma serveur, ses accès
et sa supervision restent à réaliser ; un changement de nom de domaine ne doit
pas suffire à activer la collecte.
