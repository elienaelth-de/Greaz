# GZ-27 — Points et adhésion

## Points et soldes existants

Le serveur local conserve le montant historique de 10 points. Seule la confirmation d’un rendez-vous admissible déclenche le crédit. Une demande, une soumission, une préférence de rendez-vous et un profil complété ne donnent aucun point. Pour une demande structurée, l’admissibilité repose sur la décision membre vérifiée du dossier. Pour un rendez-vous historique, elle repose sur les droits vérifiés au moment de la confirmation.

La transaction écrit le solde et l’entrée de journal ensemble. Les demandes conservent leur identifiant historique pour éviter un second crédit. Les rendez-vous historiques utilisent le préfixe `appointment:`. L’annulation inscrit une seule écriture inverse du montant d’origine. Les anciens soldes et crédits restent en place. Sans preuve d’un crédit, aucune annulation ne débite le compte. Les droits de lecture du journal sont limités à son propriétaire.

## Tester l’adhésion dans les émulateurs

1. Connecte-toi à un [compte client local](http://localhost:8000/#mon-espace) et ouvre **S’abonner**. L’ouverture affiche **Paiement ouvert**. Les droits membre restent inactifs.
2. Simule un paiement en attente. Tu peux vérifier le statut, abandonner, puis rouvrir le paiement. L’abandon n’active aucun droit.
3. Dans [l’admin local](http://localhost:8000/admin/), ouvre **Membres**, sélectionne le compte et saisis une référence de paiement fictive unique et une date de fin. Le serveur vérifie le rôle de l’opérateur avant d’enregistrer sa décision. Le client peut actualiser pour voir **Adhésion active**.
4. Pour l’annulation, désactive le membre avec une référence d’annulation distincte. Les droits sont retirés. Rejouer une référence de paiement déjà traitée restitue l’état courant sans réactiver l’adhésion.

Le serveur lit les mêmes droits pour l’admissibilité des nouvelles demandes et pour l’affichage client et admin. Le champ historique `clients.membre` ne suffit plus à autoriser une demande ni à afficher une adhésion active en local. Les décisions des dossiers existants restent consultables dans leur historique.

## Intégration de production

Le parcours de paiement existant redirige vers un lien Stripe. Le panneau historique décrit une vérification manuelle dans Stripe avant activation. Le dépôt ne contient ni endpoint de webhook Stripe déployé ni règles Firestore de production. Le service GZ-27 est branché sur les émulateurs et ne débite aucune carte.

Pour porter le parcours manuel en production, l’opérateur autorisé doit vérifier dans Stripe le paiement réussi, le bon compte client, le produit, le montant et la période avant de saisir la référence et l’échéance. L’activation ou l’annulation doit passer par le service serveur et son journal. Les décisions historiques doivent être rapprochées de Stripe avant d’être importées comme droits vérifiés. Une automatisation ultérieure doit valider la signature du webhook côté serveur et dédupliquer les événements Stripe.
