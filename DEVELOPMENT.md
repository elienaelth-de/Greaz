# Développement et validation locale — GZ-02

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
**http://127.0.0.1:4173/greaz-entretien.html**. Le bandeau jaune identifie le mode
local. Le projet est toujours `demo-greaz`, sans ressource Firebase réelle. Les
émulateurs écoutent uniquement sur 127.0.0.1 : Auth sur 9099 et Firestore sur 8080.
Les arrêter avec Ctrl+C ; les données sont éphémères. Relancer `npm run seed`
après un redémarrage. La commande de seed est réexécutable, mais réinitialise les
deux profils fictifs.

Comptes exclusivement locaux, mot de passe commun `Local-Test-123!` :

| Compte | Profil |
| --- | --- |
| client@example.test | Non-membre, sans véhicule |
| membre@example.test | Membre, sans véhicule |

Ne saisir aucune donnée réelle dans ces comptes. Aucun compte de production
n'est nécessaire. Les stockages navigateur sont préfixés `demo-greaz:` pour éviter
de rejouer une ancienne file de prospects ou de réutiliser un compteur réel.

## Vérifier

```sh
npm test
```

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

Pour un contrôle manuel : envoyer une demande avec un compte fictif, vérifier la
confirmation puis la liste dans Mon espace. Pour tester le refus, arrêter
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
- Le serveur ajoute une CSP limitant `connect-src` à lui-même et aux deux
  émulateurs. Géocodage, décodage VIN et données carburant externes sont donc
  indisponibles. Les bibliothèques, polices et images publiques restent chargées
  depuis leurs CDN ; le premier chargement nécessite Internet.
- Les service workers sont désactivés en local et `sw.js` n'est pas servi.
  Utiliser un profil navigateur neuf si ce port était précédemment contrôlé par
  une ancienne version de l'application.
- Les règles `test-support/firestore.local.rules` servent uniquement au banc de
  test et autorisent les opérations hors refus explicite. **Elles ne constituent
  pas une politique de sécurité et ne doivent jamais être déployées.** Aucun
  `firebase.json` de déploiement ni alias vers un projet réel n'est fourni.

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
| Simulateur entretien | `leads`, `nouveau`, `source: simulateur` | Profil acheteur/propriétaire, coordonnées, véhicule/kilométrage, problème, description, estimations de coûts et valeur, mode de paiement, budget et calendrier achat, date |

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
