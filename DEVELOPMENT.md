# Développement et validation locale — GZ-02

Voir aussi [l’accueil public et les tests d’installation](PUBLIC-HOMEPAGE.md) et [Mon espace, comptes de démonstration et migration](DASHBOARD.md).

## Démarrer

Prérequis : Node.js 22 ou supérieur (version 24 indiquée dans `.nvmrc`), npm et
Java 21 ou supérieur pour Firestore. Ne pas utiliser un simple serveur de fichiers
pour les tests d'intégration : `npm run dev` ajoute les restrictions réseau.

Vérifier `java -version` dans le terminal utilisé. Sur macOS, si plusieurs JDK
sont installés et qu'un ancien est sélectionné :

```sh
export JAVA_HOME="$(/usr/libexec/java_home -v 21+)"
export PATH="$JAVA_HOME/bin:$PATH"
```

```sh
npm ci
npm run emulators
```

Dans un deuxième terminal :

```sh
npm run seed
npm run dev
```

Ouvrir **http://127.0.0.1:4173** ; le simulateur est disponible à
**http://127.0.0.1:4173/greaz-entretien.html**. Le projet est toujours
`demo-greaz`, sans ressource Firebase réelle. Les
émulateurs écoutent uniquement sur 127.0.0.1 : Auth sur 9099 et Firestore sur 8080.
Les arrêter avec Ctrl+C ; les données sont éphémères. Relancer `npm run seed`
après un redémarrage. La commande de seed est réexécutable, mais réinitialise les
deux profils fictifs.

Comptes exclusivement locaux, mot de passe commun `Local-Test-123!` :

| Compte | Profil |
| --- | --- |
| client@example.test | Non-membre, sans véhicule |
| membre@example.test | Membre, sans véhicule |
| free-client@example.test | Non-membre, droit gratuit vérifié pour le formulaire court |
| paid-client@example.test | Membre de démonstration, admissibilité active pour le formulaire court et deux véhicules fictifs |

Pendant que les émulateurs tournent, exécuter `node scripts/seed-local-quote-client.cjs free`
ou `node scripts/seed-local-quote-client.cjs paid` pour créer le compte correspondant.
Relancer la commande conserve le décompte des demandes déjà envoyées.

Le compte membre créé par le script contient une Toyota Corolla et un Hyundai
Palisade, chacun avec une photo de démonstration générée. Dans l’admin local, le dossier client permet
aussi d’ajouter, de remplacer ou de retirer la photo du premier véhicule.
La vignette est enregistrée dans l’émulateur Firestore.

Ne saisir aucune donnée réelle dans ces comptes. Aucun compte de production
n'est nécessaire. Les stockages navigateur sont préfixés `demo-greaz:` pour éviter
de rejouer une ancienne file de prospects ou de réutiliser un compteur réel.

## Vérifier

Dans **Mon espace → Prix du carburant et de la recharge**, les prix de
référence viennent de `settings/market_prices` dans l’émulateur. Si le
document est absent, la section affiche des prix fictifs identifiés comme tels.
**Voir les prix près de moi** utilise les services publics de stations et de
bornes via le serveur web local. Autoriser la position et utiliser un véhicule
hybride dans le profil pour vérifier les deux résultats au même endroit.
Le serveur transmet les coordonnées arrondies à trois décimales. En cas
d’échec d’un fournisseur, une station ou borne de démonstration permet de
tester l’affichage en local.

```sh
npm test
```

## Parcours de demande et modules partagés (GZ-30)

| Point d’entrée | Moment de collecte | Destination |
| --- | --- | --- |
| Accueil, Mon espace, vérificateur de prix et services d’accompagnement en local | Besoin, puis prénom, moyen de contact et secteur au moment de soumettre. Le véhicule peut être choisi depuis le profil, saisi ou omis selon le service. Les coordonnées disponibles sont préremplies. Le comparatif de prix reste attaché à la demande quand il existe. | Formulaire court commun et API de demandes locale avec validation de `requests_v1`. |
| Formulaires historiques de soumission et de demande client | Coordonnées et lieu au moment de soumettre. Le profil connecté fournit les valeurs existantes. Une évaluation connectée utilise le secteur. | Collection historique `leads` via le SDK Firestore. |
| Demande de rendez-vous chez un professionnel | Date et plage horaire, véhicule et coordonnées. Adresse du rendez-vous pour un service mobile. | Collection `appointments` via le SDK Firestore pour le formulaire historique. Les rendez-vous liés à une demande structurée en local utilisent l’API de demandes locale. |
| Calculateur d’entretien et fenêtre de suivi sur l’accueil | Calcul avec les données de véhicule en premier. Lors du suivi, le calculateur demande le prénom et le courriel, ainsi que le secteur en local. Le téléphone est facultatif. | En local, le calculateur utilise le contrat `requests_v1`. La fenêtre d’accueil, le calculateur public et les envois historiques reprenables utilisent `leads`. Les reprises réutilisent leur identifiant. |

- `greaz-contact.js` appartient à l’équipe Interface et au responsable du
  contrat de demandes. Le navigateur et le contrat Node partagent les formats
  de contact. Chaque formulaire reste responsable des champs requis et du
  moment où il les présente.
- `greaz-requests.js` appartient à l’équipe Interface/Serveur. Il centralise
  les destinations, le jeton du client connecté, le signal d’annulation et la
  reprise des créations historiques. Le service serveur et le contrat restent
  responsables des permissions, des états et de l’idempotence de `requests_v1`.
- `greaz-session.js` et `greaz-vehicles.js` appartiennent à l’équipe Interface.
  Le premier invalide les opérations d’une session sortante. Le second partage
  la génération d’identifiants et la représentation des véhicules. La page
  conserve la responsabilité de vider les vues et de démonter les abonnements.
- `greaz-drafts.js` conserve les brouillons et les envois en attente. Garder les
  formats de brouillon compatibles lors d’une mise à jour. La suite de tests
  vérifie la reprise, la séparation par compte et le stockage dans l’émulateur.

### Publier les fichiers statiques

Le responsable technique coordonne la version du site. Publier les deux pages
HTML, leurs scripts, le manifeste et `sw.js` ensemble depuis la source GitHub
Pages configurée pour `greaz.ca`. Les arguments `?v=` changent pour chaque
script modifié déjà référencé. Mettre à jour les mêmes références et le nom du
cache dans `sw.js`, ainsi que la liste de fichiers servis localement pour
tout nouveau module navigateur.

Avant publication, exécuter `npm test` et `npm run test:integration`, puis
ouvrir les deux pages dans un navigateur avec les émulateurs. Vérifier une
demande fictive, une reprise et un changement de compte. Après publication,
vérifier le chargement des fichiers statiques et l’ouverture des pages. En cas
de retour arrière, republier ensemble les pages et les scripts de la dernière
version validée, avec un nouveau nom de cache pour signaler la mise à jour.

## Tests d’intégration et scénarios locaux

Pour lancer un cycle d'intégration avec démarrage et arrêt automatiques des
émulateurs sur les ports distincts 18080 et 19099, sans arrêter une session de
développement sur 8080/9099 :

```sh
npm run test:integration
```

Les tests d'intégration créent les comptes, vérifient la connexion Auth, exécutent
`ccSubmit` avec un adaptateur REST vers le vrai émulateur Firestore, relisent les
demandes enregistrées et provoquent un refus par règle puis une nouvelle tentative
pour les trois parcours : première demande gratuite, membre et non-membre ayant
déjà fait une demande. Les tests rapides couvrent l'isolation et le double clic.
Ils ne remplacent pas un test navigateur du SDK Firebase.

La mesure des parcours GZ-04 est décrite dans [MEASUREMENT.md](MEASUREMENT.md) :
événements locaux en mémoire, exemple JSON synthétique et commande de rapport.
Elle est désactivée en production.

L'opération transactionnelle GZ-06 est accessible uniquement via les routes
`/__test/request-session` et `/__test/requests` du serveur local. Voir
[REQUEST-SERVICE.md](REQUEST-SERVICE.md) pour les essais, la politique de
démonstration, les protections et les conditions du raccordement futur.

Pour essayer GZ-07, ouvrir **Décris ton problème** sur l’accueil local. Le
formulaire court accepte un téléphone ou un courriel, ainsi qu’une catégorie ou
une description. La soumission sans compte renvoie une référence serveur. Une
deuxième demande dans la même session visiteur passe en attente d’adhésion selon
la politique de démonstration. Les reprises gardent le même identifiant tant que
la page reste ouverte.

Pour essayer GZ-08, ouvrir le formulaire depuis l’accueil, depuis **Demander une
soumission** dans la navigation, ou depuis le résultat de **Vérifier un prix**.
Le comparatif transmet les valeurs connues et modifiables. Fermer le formulaire
puis repartir de l’accueil réinitialise le contexte du comparatif. Les
réservations auprès d’un garage et les demandes d’accompagnement du simulateur
gardent leurs propres écrans et leur intention dans les données locales.

Pour essayer GZ-21, générer le **Plan d’entretien** avec la marque, l’année
et le kilométrage. Les dépenses se trouvent ensuite dans **Estimer le coût
de possession**. Un montant vide reste inconnu, et un zéro saisi est pris en
compte. En local, demander un accompagnement pour envoyer le véhicule et le
secteur avec le contrat commun. Pour tester la reprise, couper le réseau
avant l’envoi, puis le rétablir et réessayer. La référence apparaît après
confirmation de l’API. Le lien de rattachement est disponible après réception.

Pour essayer GZ-09, choisir **Mon espace → En créer un**. Le formulaire local
demande le prénom, le courriel et le mot de passe, avec le nom de famille
facultatif. Si le compte Auth existe mais
que son profil manque, la connexion permet de terminer l’inscription. Le prénom
en attente est effacé après enregistrement et le mot de passe n’est pas stocké
dans le brouillon.

GZ-10 propose l’ajout d’un véhicule après l’inscription. Passer ou fermer le
panneau permet d’utiliser Mon espace immédiatement. Dans le calendrier, une
invitation à noter le dernier entretien peut être masquée pour ce véhicule dans
ce navigateur. Les renseignements restent modifiables depuis sa fiche. En
local, le NIV peut être enregistré et la saisie manuelle du véhicule reste
disponible. Le calendrier attend un kilométrage et un carburant confirmés.

Pour GZ-11, envoie une demande en tant que visiteur, puis utilise **Créer un compte
ou me connecter** sur le reçu. Tu peux aussi copier le lien privé et l’ouvrir
dans un autre navigateur relié au même serveur local. Une fois connecté, confirme
le compte destinataire. Le lien expire après 24 heures. Une preuve utilisée ne
peut pas transférer la demande à un autre compte. La décision originale de la
demande est conservée et une première demande gratuite déjà utilisée compte
aussi pour le compte qui la récupère selon la politique de démonstration.

Pour GZ-12, connecte-toi et ouvre **Demander une soumission**. Les coordonnées
connues sont préremplies. Le secteur doit être indiqué s’il ne vient pas déjà
du vérificateur de prix. Choisis explicitement un véhicule enregistré, saisis
un autre véhicule ou continue sans véhicule. Les corrections dans la demande
sont propres à celle-ci et ne modifient pas le profil.

Pour GZ-13, utilise **Actualiser le statut** sur le reçu ou dans **Mon espace**.
Le reçu visiteur reste consultable dans sa session de soumission jusqu’au
rattachement au compte. Le statut du dossier et celui du rendez-vous sont
affichés séparément. Les changements d’état opérationnels relèvent du traitement
administratif.

Le reçu et **Mon espace** permettent de modifier ou supprimer une demande
du formulaire court tant que son traitement n’a pas commencé. Une modification
conserve la référence, l’admissibilité et les crédits. La suppression retire
la demande des listes et annule la notification administrative encore en
attente. Elle conserve une trace technique et le droit gratuit déjà utilisé.

### Brouillons et mises à jour (GZ-17)

- Le formulaire court, la conciergerie historique, l’inscription et le calculateur
  conservent les champs autorisés dans l’onglet pendant 24 heures après la
  dernière sauvegarde. La conciergerie et le formulaire court isolent les
  brouillons par compte et effacent le brouillon courant au changement de session.
  L’inscription reprend à la première étape après rechargement pour redemander
  le mot de passe. Les mots de passe, jetons, liens privés, dates de naissance et
  NIV sont exclus des brouillons. L’envoi confirmé retire les coordonnées du
  brouillon lié.
- Le calculateur conserve chaque envoi en attente dans le navigateur pendant
  24 heures. Si une réponse manque, l’onglet affiche **En attente de confirmation**.
  Reprendre l’envoi dans le calculateur réutilise l’identifiant d’origine et ne
  réécrit pas le dossier déjà créé. La reprise est possible dans un nouvel onglet.
  Les entrées de l’ancienne file sans identifiant stable restent à vérifier avant
  tout renvoi.
- Le formulaire court conserve la tentative dans le même onglet. La reprise
  d’un envoi visiteur requiert sa session initiale. En l’absence de réseau ou du
  SDK Firebase, la page indique la limite et conserve le brouillon disponible.
- Greaz télécharge les mises à jour en arrière-plan. Le navigateur active
  la nouvelle version après la fermeture de tous les onglets et fenêtres
  Greaz, y compris l’application installée. Une page ouverte ne se recharge
  jamais automatiquement. Le cache conserve uniquement les ressources publiques.
  Les tests couvrent le cycle du service worker sans le servir dans
  l’environnement local standard. Les autorisations de production restent à
  valider avec GZ-16.

### Fin de session sur un appareil partagé (GZ-18)

- Dès la déconnexion ou le changement de compte, les champs préremplis, reçus,
  coordonnées, véhicules, dépenses, messages, recherches et actions en cours
  quittent l’interface. Les abonnements Firestore et minuteries propres au
  compte s’arrêtent. Les réponses tardives appartiennent à l’ancienne session
  et ne peuvent plus changer l’écran ni déclencher une nouvelle étape.
- Le brouillon d’un compte est effacé au départ de ce compte. Un brouillon de
  demande saisi et laissé en mode visiteur peut être rouvert comme visiteur
  pendant sa période de conservation. Il n’est pas repris dans un compte.
  Une tentative visiteur en cours est abandonnée localement à la connexion
  pour éviter une reprise sous une autre identité. Le rattachement volontaire
  d’une demande déjà reçue reste accessible avec son lien privé.
- Au retour d’une page conservée dans l’historique, les éléments du compte restent
  masqués tant que Firebase n’a pas validé la session. Un refus explicite
  d’authentification déclenche le même nettoyage que la déconnexion. En cas de
  panne réseau sur ce retour, la vérification reprend à la reconnexion.
- Les changements déjà confirmés côté serveur et les fichiers que le client a
  téléchargés restent disponibles en dehors de la session. Le nettoyage ne
  concerne que l’interface et le stockage contrôlés par Greaz dans le navigateur.

### Navigation et accessibilité (GZ-19)

- Dans le navigateur à 390 × 844 px, ouvrir la soumission au clavier, choisir
  une catégorie avec les flèches, laisser les coordonnées vides et envoyer. Le
  focus va au téléphone. L’arbre d’accessibilité expose le message comme une
  alerte et le relie au champ. Avec un courriel mal formé, le focus passe au
  courriel. Après correction et envoi à l’émulateur, le titre du reçu prend
  le focus. La page tient dans la largeur du navigateur.
- Au clavier, **Mon espace** et **Conditions d’utilisation** placent le focus
  sur leur titre à l’ouverture. La touche Échap rend le focus au bouton
  d’origine. À 390 px, le calculateur d’entretien signale la marque manquante
  près du champ et place le focus sur le résultat après un calcul réussi.
- Les tests automatisés couvrent la suspension de la fenêtre de collecte
  pendant la saisie et quand un brouillon visiteur existe. Ils couvrent aussi
  le calcul de l’espace pris par le clavier virtuel. L’annonce vocale dans
  VoiceOver ou TalkBack et le clavier virtuel sur téléphone restent à
  vérifier sur appareil.

### Panneau administratif local

Enregistrer la [page HTML du panneau Greaz](https://greaz-dash.github.io/panel/gx7k2-panel.html)
dans `tmp/greaz-admin-source.html`, puis exécuter `node scripts/seed-local-admin.cjs`
pendant que les émulateurs tournent. Ouvrir `/admin/` sur le serveur de
développement et utiliser `admin@example.test` avec le mot de passe de test
indiqué ci-dessus. Le serveur adapte la copie HTML à la demande et redirige
Firebase vers les émulateurs. Les courriels et les notifications sont simulés.

Dans **Soumissions locales**, ouvrir **Traiter la demande** et choisir
**M’affecter le dossier**. Un seul moyen de contact suffit. Une ville ou un code
postal suffit pour le secteur et l’adresse complète est facultative.

Pour GZ-20, partir d’une demande admissible dans **Mes demandes**, choisir un
prestataire, une date et une plage souhaitées. Le service sur place réutilise
l’adresse du dossier ou du profil. L’administration voit les préférences dans
ce même dossier. Après la préparation, **Confirmer le rendez-vous** publie la
date et l’heure retenues dans **Mes rendez-vous**. Les rendez-vous directs
restent dans l’onglet **Réservations** du panneau. Le répertoire local consulte
le répertoire public en lecture seule.

- Si la coordonnée est invalide, demander des précisions dans le suivi de la
  demande. Corriger la coordonnée choisie une fois sa valeur vérifiée, puis
  passer le dossier en traitement.
- Si le véhicule est incomplet, compléter les renseignements connus ou
  demander les précisions nécessaires à la réparation. Le dossier peut passer
  en traitement avec un véhicule incomplet.
- Publier les options ou préparer un rendez-vous, puis le confirmer après
  validation avec le garage. Ces actions mettent à jour la demande d’origine
  et sa référence. Le client voit les messages et le rendez-vous dans son suivi.
- Les demandes en attente d’adhésion ou de vérification restent dans
  **Demandes bloquées**. Un responsable peut y corriger les renseignements.
  L’admissibilité doit être résolue pour poursuivre le traitement.

L’onglet présente les demandes récentes et l’état de leur notification
administrative. Les messages de traitement sont enregistrés dans le suivi
local. L’onglet **Clients** affiche les dossiers existants de l’émulateur.

Pour un contrôle manuel : envoyer une demande avec un compte fictif, vérifier la
confirmation puis la liste dans Mon espace via le panneau de demandes existant.
Pour tester le refus, arrêter
l'émulateur : le SDK peut conserver une écriture en attente jusqu'à reconnexion ;
ce scénario n'est pas équivalent à un refus explicite. Le refus déterministe est
couvert par le test d'intégration (`test_deny: true`), qui attend HTTP 403.

## Frontières de l'environnement

- `greaz-environment.js` connecte Auth et Firestore aux émulateurs avant toute
  utilisation. Une erreur ne déclenche aucun repli vers la configuration réelle.
- Courriels et notifications : `/__test/services/email`, `send-push` et
  `save-push-subscription` répondent localement avec `simulated: true`. Rien n'est
  envoyé ni conservé par le serveur de test.
- Paiement : page locale `/__test/payment`, sans transaction ni activation membre.
- Uploads et autres fonctions : réponse locale HTTP 501, jamais un faux succès.
  Les sources des fonctions Supabase et leurs règles d'authentification ne sont
  pas présentes dans ce dépôt.
- Le serveur lit les champs publics du répertoire `mechanics_public` et des
  commerces `partners` dans le projet de production. Les deux routes locales
  sont en lecture seule et mettent les résultats en cache pendant une minute.
  La recherche locale accepte les villes connues et les adresses exactes des
  garages du répertoire déjà géolocalisés.
- Le serveur ajoute une CSP limitant `connect-src` à lui-même et aux deux
  émulateurs. Le géocodage externe, le décodage VIN et les données carburant
  restent indisponibles. Les bibliothèques, polices et images publiques restent
  chargées depuis leurs CDN ; le premier chargement nécessite Internet.
- Les service workers sont désactivés en local et `sw.js` n'est pas servi.
  Utiliser un profil navigateur neuf si ce port était précédemment contrôlé par
  une ancienne version de l'application.
- Les règles `test-support/firestore.local.rules` servent uniquement aux
  émulateurs. Les dossiers privés sont réservés au propriétaire ou au
  personnel local autorisé. Les demandes `requests_v1` et leurs collections
  techniques passent par le service local. **Ne pas déployer ces règles de
  test.** Voir [la vérification GZ-16](GZ-16-AUTORISATIONS-FR.md).

Le panneau administratif, les fonctions serveur, leurs secrets et les règles
Firestore de production ne sont pas versionnés ici. La réception administrative,
les droits d'accès réels et les webhooks de paiement restent à valider lorsque
leurs sources et une cible isolée seront disponibles. GZ-02 reste partiellement
réalisé tant que ces contrôles administratifs ne peuvent pas être exécutés.

Références : [Auth Emulator](https://firebase.google.com/docs/emulator-suite/connect_auth),
[Firestore Emulator](https://firebase.google.com/docs/emulator-suite/connect_firestore).

## Schémas actuels des demandes

Les champs suivants décrivent le code existant ; ils ne sont pas un contrat
serveur validé. GZ-05 doit les harmoniser.

| Entrée | Collection / statut initial | Champs particuliers |
| --- | --- | --- |
| `ccSubmit` | `leads`, `nouveau` ou `attente_abonnement` | `type`, `source: conciergerie`, `client_name`, `client_phone`, `client_email`, `address`, `vehicle_make`, `vehicle_year`, `vehicle_km`, `problem`, `description`, `booking_code`, `is_member`, `is_first_free`, `referral_code`, `client_uid`, `created_at` |
| `submitClient` | `leads`, `nouveau` | Coordonnées, adresse, assurance/naissance, type/marque/modèle/année et financement véhicule, problème, description, urgence, préférence de contact, référence partenaire, code, UID, date |
| `submitBooking` | `appointments`, `en_attente` | Professionnel ID/nom/type, coordonnées et profil assistance, véhicule, date, créneau, problème, description, référence, code, UID, date de création |
| Simulateur entretien | En local, `requests_v1` avec `entry.point: maintenance_simulator`. En production, `leads`, `source: simulateur`. | Le suivi local transmet le contact, le secteur, le véhicule, le besoin et le contexte d’achat éventuellement renseigné. Le format historique conserve ses champs d’estimation. |

Les devis ne deviennent pas payés à la création d'une demande. Les champs
d'assurance et de naissance ainsi que les montants simulés doivent faire l'objet
des décisions produit et de minimisation prévues dans les autres tickets.

## Livraison réversible

1. Exécuter les deux suites et les contrôles navigateur sur les deux pages.
   Consigner la révision testée et les limites ; ne pas assimiler ces règles
   locales aux règles déployées.
2. Avant une livraison autorisée, identifier la plateforme d'hébergement et garder
   le SHA de la version actuellement publiée. Préparer un artefact depuis une
   révision Git propre ; exclure `node_modules`, les règles de test, les scripts,
   comptes et documents de travail. Inclure `greaz-environment.js` avec les deux
   HTML, `sw.js`, le manifeste et les icônes.
3. Avant une validation distante, configurer une cible isolée avec ses propres
   destinations de test. Cette configuration distante reste à fournir : **le
   mode local reconnaît uniquement les noms loopback ; un domaine de staging
   utiliserait actuellement les destinations réelles.** Ne pas déployer cette
   version sur un domaine de staging pour tester les écritures.
4. Après livraison autorisée, contrôler le chargement de la configuration et des
   deux pages. Pour revenir en arrière, republier l'artefact complet de la
   révision précédente via la plateforme, y compris son service worker ; vérifier
   le rechargement d'un navigateur et d'une app installée. Aucune migration de
   données n'est introduite par GZ-01/GZ-02.
5. La commande précise de publication/restauration reste à documenter après
   identification de la plateforme et de son pipeline. Aucun déploiement n'est
   effectué par les commandes locales ci-dessus.
