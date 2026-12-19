# Mon espace Greaz

## Développement local

Utilise Node 22 ou plus récent, Java 21 ou plus récent et Chrome. Depuis la racine du projet, lance `npm ci`, puis `npm run emulators`. Dans un autre terminal, choisis un mot de passe local de 12 caractères ou plus.

```sh
export GREAZ_DEMO_PASSWORD="$(openssl rand -hex 16)"
npm run seed:dashboard
npm run dev
```

Ouvre [Mon espace](http://127.0.0.1:4173/#mon-espace) et utilise la valeur de `GREAZ_DEMO_PASSWORD` du deuxième terminal. Le script refuse la production et utilise uniquement Auth et Firestore sur les émulateurs de bouclage du projet `demo-greaz`. Il réécrit les mêmes identifiants, les profils, les mots de passe et les documents de démonstration. Il ne purge pas les documents que tu as ajoutés. Les dates de référence sont celles de décembre 2026.

| Compte | Auto | Dépenses 2026 | Prochain repère | Points |
| --- | --- | --- | --- | --- |
| demo.gasoline@greaz.example | Toyota RAV4 2021 | 785 $ | 90 000 km | 20 |
| demo.electric@greaz.example | Ford Mustang Mach-E 2021 | 180 $ | 130 000 km | 20 |

La vue principale utilise la première auto active. Les autres fiches restent accessibles dans **Entretien et suivi**. Le champ de recherche retrouve les pages et services. Les badges de messages utilisent les réponses du clavardage. La cloche regroupe les réponses non lues, les rendez-vous confirmés à venir et les réglages de notifications. Sur mobile, l’onglet **Mon espace** ouvre une boîte de dialogue native avec les raccourcis du compte.

## Données et migration

Aucune réécriture des profils existants n’est requise en local. Les changements sont additifs. Conserve les identifiants des véhicules, les documents de dépenses, les historiques et les soldes existants.

- Le champ protégé `clients/{uid}.vehicle_plan` contient `name`, `limit` et une échéance Unix `expires_ms` en millisecondes. Sans droit supérieur valide, la limite est une auto. Pour tester un forfait supérieur, définis une limite de 3 et une échéance future dans une fixture Admin SDK locale. Aucun prix supplémentaire n’est défini.
- Lors d’une rétrogradation, le propriétaire peut consulter et modifier toutes ses autos. Il peut réduire son parc. Toute augmentation au-delà du droit courant est refusée. Retirer une auto archive sa fiche sous `clients/{uid}/archived_vehicles/{vehicle_id}` dans la même transaction. Le remplacement ouvre ensuite la création d’une nouvelle fiche. Les anciens dossiers gardent leur identifiant. Le service local vérifie le droit de l’acheteur à la confirmation. Dans le parcours historique, la réclamation vérifie le forfait et enregistre le code réclamé et le véhicule dans une même transaction Firestore. La confirmation du vendeur reste distincte.
- Les évaluations datées utilisent `vehicles[].valuations[]` avec `date`, `cents` et `source`. Les périodes sont relatives au dernier relevé. L’écart compare le premier et le dernier relevé disponibles dans la période. La courbe de comparables par kilométrage reste distincte.
- Les repères utilisent le calendrier correspondant au véhicule, les relevés de service et les prochaines échéances. Sans calendrier, l’intervalle de 10 000 km et le repère annuel sont indicatifs. Sans échéance ou kilométrage d’entretien enregistré, la barre affiche le prochain multiple de l’intervalle comme estimation selon le kilométrage actuel. Franchir un seuil ne valide aucun entretien. Les pneus saisonniers séparés utilisent `tires: "separate"`. Les autres types ne déclenchent pas de changement automatique. Un statut d’inspection provient de `service_history.inspections`. Aucune vérification mécanique n’est déduite du kilométrage.
- Les dépenses proviennent uniquement de `expenses`. Le tableau effectue les calculs en cents et déduplique les références de reçu, de soumission et de facture par commerçant et véhicule. Les rendez-vous et doubles d’historique ne sont jamais additionnés. Les pièces jointes locales sont privées, limitées à 8 Mio et stockées par blocs dans `clients/{uid}/demo_receipts`. Elles disparaissent avec les émulateurs. Le téléversement de production conserve la fonction Supabase existante.
- Les prix proviennent de `settings/market_prices` ou des données de démonstration locales. Les unités prises en charge sont L, kWh, min et h. La puissance reste en kW. Au-delà de 24 heures, l’interface signale un prix à vérifier. Un clic sur un prix ouvre Google Maps dans un nouvel onglet. Si la station dispose de coordonnées valides, le lien ouvre l’itinéraire. Sinon, il recherche la station par nom et adresse ou propose les stations-service ou bornes à proximité pour les tarifs de référence et les exemples fictifs. La recherche géolocalisée intégrée reste disponible dans la vue des stations, sur demande.
- Consulte [la politique de points](GZ-27-POINTS-ADHESION-FR.md). Les actions existantes de confirmation et d’annulation des demandes structurées mettent à jour le journal. Le service local ajoute `cancel_appointment` à `POST /__test/admin/operations` pour les anciens rendez-vous. Cette action requiert un gestionnaire et un identifiant de rendez-vous. Aucun nouvel endpoint public.

## Actualisation des demandes

Les vues locales consultent l’API authentifiée des demandes structurées toutes les 30 secondes, au retour sur un onglet visible et à la reconnexion. Chaque liste visible vérifie une page à tour de rôle. Les formulaires en cours et les sections ouvertes restent en place. Si une insertion décale les pages chargées, un avis propose de recharger la liste. Les données historiques continuent d’utiliser les abonnements Firestore.

## Vérification

Avec les comptes de démonstration et le mot de passe local, lance `node tests/structured-refresh.e2e.cjs` sur le port 8000. Le scénario simule les réponses de l’API pour tester la confirmation, l’annulation et le suivi détaillé sans modifier les rendez-vous.

`npm test` exécute les tests unitaires. `npm run test:integration` démarre ses propres émulateurs sur les ports 18080 et 19099. Pour le parcours navigateur, rends le module Playwright disponible dans Node et installe Chrome. Avec les serveurs locaux actifs et la même variable de mot de passe, lance `node tests/dashboard.e2e.cjs`. Si le serveur écoute sur le port 8000, utilise `GREAZ_PORT=8000 node tests/dashboard.e2e.cjs`. Les captures sont écrites dans `output/dashboard`. Le test modifie puis restaure le kilométrage et crée puis supprime une dépense d’essai. Utilise exclusivement les comptes de démonstration.

## Passage en production

Les règles de `test-support/firestore.local.rules` et les services Node de ce dépôt sont réservés aux émulateurs. Ne déploie pas le fichier de règles de test. Avant activation, porte dans l’environnement de production la protection du forfait, la limite sur création et mise à jour, l’archivage privé, la lecture du journal par propriétaire et les transactions de confirmation et d’annulation. Refuse les mutations directes du solde et vérifie les autres chemins d’écriture privilégiés. Sauvegarde les profils et rapproche les droits avec le service de facturation avant d’attribuer une limite supérieure. Aucun retrait rétroactif de points.

Il reste à fournir les historiques de valorisation et calendriers constructeur vérifiés, à alimenter les prix et disponibilités des stations et à valider les intégrations externes de téléversement, paiement et notifications dans l’environnement cible. Les données de démonstration ne servent jamais de repli en production.

## Scénarios réutilisables

Dans un test Node, importe `scenario` de `test-support/dashboard-scenarios.cjs`. Chaque appel retourne une copie en mémoire. Les clés sont `empty`, `no-invoices`, `no-service`, `stale`, `no-value`, `expired`, `multi`, `downgraded`, `plug-in`, `all-weather`, `all-season`, `no-energy` et `reversed`. Le scénario d’annulation référence le rendez-vous déjà crédité puis annulé par le script local.

## Rapport d’implémentation

Branche locale `codex/dashboard-vehicle-management`, créée depuis `develop` au commit `1228c8f`. Aucun déploiement et aucune modification de données de production.

| Partie | Fichiers concernés |
| --- | --- |
| Navigation, cartes, calculs, affichage et cache | `index.html`, `greaz-space.js`, `greaz-space.css`, `greaz-motors.jpg`, `greaz-dashboard.js`, `sw.js`, `scripts/dev-server.cjs` |
| Parc automobile et sécurité | `greaz-vehicles.js`, `greaz-local-vehicle.js`, `greaz-local-transfer.js`, `server/vehicle-transfer.cjs`, `test-support/firestore.local.rules` |
| Adhésion et journal | `server/local-membership.cjs`, `server/reward-ledger.cjs`, `server/request-service.cjs`, `server/admin-request-workflow.cjs`, `server/admin-assignments.cjs`, `server/local-operations-api.cjs` |
| Démonstration | `package.json`, `scripts/seed-dashboard.cjs`, `test-support/dashboard-scenarios.cjs` |
| Tests | `tests/dashboard.e2e.cjs`, `tests/{dashboard,environment,request-service,space}.test.cjs`, `tests/integration/{dashboard,gz15-journey,gz27-membership,gz31-operations,request-service}.test.cjs` |
| Documentation | `DEVELOPMENT.md`, `GZ-27-POINTS-ADHESION-FR.md`, `DASHBOARD.md` |

Les maquettes « Greaz Vehicle Care Dashboard » et « Greaz Vehicle Management App UI » guident les vues ordinateur, accueil mobile et menu du compte. Le logo du dépôt est accompagné d’icônes SVG. Les illustrations générées des deux véhicules sont réservées aux modèles correspondants des comptes de démonstration locaux. La photo enregistrée est prioritaire. Une silhouette apparaît en l’absence de photo ou d’illustration correspondante. Le carrousel utilise un fond de route généré. Les valeurs et les états dépendent des dossiers du compte. Sans inspection documentée, la carte indique « À vérifier ».

Les captures de référence du parcours électrique sont `output/dashboard/electric-1672.png`, `output/dashboard/electric-390.png` et `output/dashboard/electric-menu.png`.

Les deux parcours Chrome vérifient la connexion, les données du véhicule, les frais, la valorisation, les notifications, le menu mobile, la limite du forfait, la rotation et la pause, la réduction des animations, la mise à jour du kilométrage et le téléchargement du fichier d’essai après enregistrement. Les largeurs vérifiées sont 360, 390, 430, 768, 1024, 1280, 1440, 1672, 1920 et 2560 pixels. Les tests utilisent un navigateur de bureau redimensionné. Les gestes sur appareil physique et le rendu Safari restent à vérifier.

Résultats du 17 décembre 2026 — 141 tests unitaires et 19 tests d’intégration réussis. Les deux parcours Chrome ont réussi, sans débordement horizontal aux dix largeurs. Les fichiers PDF de test téléchargés étaient identiques aux octets envoyés. Le contrôle `git diff --check` est passé.
