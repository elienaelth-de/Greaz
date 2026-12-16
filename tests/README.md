# Tests de régression

Depuis la racine du dépôt, avec Node.js 18 ou supérieur :

```sh
node --test tests/cc-submit.test.cjs
```

## GZ-01 — Enregistrement des demandes

Les tests exécutent les fonctions du fichier `index.html` dans un contexte isolé,
avec un formulaire simulé et des substituts pour Firestore, les notifications et
le stockage local. Aucun SDK Firebase n'est chargé et aucun appel réseau n'est
effectué.

Scénarios vérifiés :

- Refus d'enregistrement, conservation des champs et nouvelle tentative pour une
  première demande gratuite, un membre et une demande suivante d'un non-membre.
- Absence de confirmation, d'offre d'abonnement, de notification, de points et
  d'incrément du compteur local après un refus d'enregistrement.
- Confirmation après enregistrement, statut `nouveau` ou `attente_abonnement`,
  courriel transmis à l'écran d'abonnement et message d'attente explicite.
- Blocage des envois simultanés et restauration du bouton après une erreur de
  préparation.
- Confirmation conservée après un échec synchrone ou asynchrone de notification.

Le contrôle navigateur de la première demande gratuite et de la connexion locale
a été effectué dans l'environnement décrit dans [DEVELOPMENT.md](../DEVELOPMENT.md).
Les autres parcours navigateur restent à compléter. `npm run test:integration`
vérifie également les refus et nouvelles tentatives contre Firestore Emulator.
Ces tests ne valident ni les règles
Firestore déployées, ni la réception administrative, ni les paiements. GZ-01 est
implémenté localement ; la validation complète des parcours et de la réception
administrative reste nécessaire avant clôture.

## GZ-05 — Contrat commun des demandes

```sh
node --test tests/request-contract.test.cjs
```

Neuf tests couvrent les cinq exemples demandés, la validation des champs, la
séparation des données client et serveur, l'admissibilité inconnue et les
adaptateurs de lecture des anciens dossiers. Le contrat et les exigences des
consommateurs sont dans [REQUEST-CONTRACT.md](../REQUEST-CONTRACT.md).
Ces fonctions pures ne sont pas encore raccordées aux écritures de l'application.

## GZ-06 — Opération serveur locale

`npm test` vérifie l'opération avec un stockage transactionnel isolé et un serveur
HTTP loopback. `npm run test:integration` vérifie également les transactions et
l'identité avec les émulateurs réels, ainsi que les refus des accès directs aux
collections privées et les protections du solde de fidélité. Les crédits de
test sont attribués dans l’émulateur. Voir [REQUEST-SERVICE.md](../REQUEST-SERVICE.md).

## GZ-15 — Parcours de bout en bout

`npm test` et `npm run test:integration` rejouent les scénarios automatisés.
Le [rapport GZ-15](../docs/GZ-15-VALIDATION-FR.md) consigne les preuves,
le contrôle navigateur et les conditions de retour arrière.
