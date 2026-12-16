# GZ-27 — Points et adhésion

## Points et soldes existants

Le serveur attribue 10 points à une demande structurée admissible pour un membre et 10 points à la première complétion du profil admissible. Le programme de complétion vérifie l’adresse, la naissance, l’assureur, l’ancienneté de l’assurance et le financement déclaré d’au moins un véhicule. Le navigateur affiche le crédit confirmé par le serveur.

Le document privé `reward_opening_balances/{uid}` enregistre le solde d’ouverture au premier accès au service ou à la première attribution. Il n’écrase aucun solde existant. Un profil déjà complet à cette première lecture est considéré comme historique. Les demandes déjà créditées gardent leur crédit. Les dossiers historiques insuffisamment documentés ne sont pas reconstruits en écritures de récompense. Chaque nouvelle écriture `reward_entries` enregistre son événement et augmente le solde dans la même transaction. Le rejeu renvoie la confirmation existante et les demandes validées en parallèle cumulent leurs crédits.

L’ancien navigateur ne crédite plus directement les points, y compris sur les parcours historiques et à la création du compte. La remise en service de récompenses historiques pour les rendez-vous et les anciennes soumissions dépend d’une preuve d’action côté serveur.

## Tester l’adhésion dans les émulateurs

1. Connecte-toi à un [compte client local](http://localhost:8000/#mon-espace) et ouvre **S’abonner**. L’ouverture affiche **Paiement ouvert**. Les droits membre restent inactifs.
2. Simule un paiement en attente. Tu peux vérifier le statut, abandonner, puis rouvrir le paiement. L’abandon n’active aucun droit.
3. Dans [l’admin local](http://localhost:8000/admin/), ouvre **Membres**, sélectionne le compte et saisis une référence de paiement fictive unique et une date de fin. Le serveur vérifie le rôle de l’opérateur avant d’enregistrer sa décision. Le client peut actualiser pour voir **Adhésion active**.
4. Pour l’annulation, désactive le membre avec une référence d’annulation distincte. Les droits sont retirés. Rejouer une référence de paiement déjà traitée restitue l’état courant sans réactiver l’adhésion.

Le serveur lit les mêmes droits pour l’admissibilité des nouvelles demandes et pour l’affichage client et admin. Le champ historique `clients.membre` ne suffit plus à autoriser une demande ni à afficher une adhésion active en local. Les décisions des dossiers existants restent consultables dans leur historique.

## Intégration de production

Le parcours de paiement existant redirige vers un lien Stripe. Le panneau historique décrit une vérification manuelle dans Stripe avant activation. Le dépôt ne contient ni endpoint de webhook Stripe déployé ni règles Firestore de production. Le service GZ-27 est branché sur les émulateurs et ne débite aucune carte.

Pour porter le parcours manuel en production, l’opérateur autorisé doit vérifier dans Stripe le paiement réussi, le bon compte client, le produit, le montant et la période avant de saisir la référence et l’échéance. L’activation ou l’annulation doit passer par le service serveur et son journal. Les décisions historiques doivent être rapprochées de Stripe avant d’être importées comme droits vérifiés. Une automatisation ultérieure doit valider la signature du webhook côté serveur et dédupliquer les événements Stripe.
