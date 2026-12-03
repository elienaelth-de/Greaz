# GZ-26 — Transférer un véhicule

## Tester avec deux comptes en local

1. Dans [Mon espace → Véhicules](http://localhost:8000/#mes-vehicules), ouvre le bouton **Transférer à un nouveau propriétaire** sur la fiche du vendeur. Génère le code et communique-le au compte acheteur.
2. Dans l’autre compte, ouvre **Entrer un code de transfert** et saisis ce code. Le véhicule reste chez le vendeur en attendant sa confirmation.
3. Dans le compte vendeur, clique sur **Actualiser** dans **Transferts de véhicule**, ouvre le transfert et choisis **Vérifier avant de confirmer**. Vérifie l’identité affichée de l’acheteur, la fiche du véhicule et les entretiens, puis confirme.
4. Dans le compte acheteur, actualise le statut et ouvre **Retour aux véhicules** pour recharger la fiche. Vérifie aussi **Historique**.
5. Si la connexion s’interrompt après la confirmation, rouvre le transfert et sélectionne **Reprendre le transfert de l’historique**. Le vendeur ou l’acheteur peut relancer cette étape.

Le code est généré par le serveur, utilisable par un seul autre compte et valide 24 heures. Le vendeur dispose de 24 heures supplémentaires pour confirmer après la réclamation. Les codes de l’ancien parcours sont à remplacer par un code généré depuis la fiche.

## Données transmises

Le transfert conserve l’identifiant stable, la marque, le modèle, l’année, le kilométrage, le carburant, la couleur et le NIV lorsqu’ils sont renseignés et valides. L’acheteur reçoit une copie limitée aux dates et types des entretiens passés associés au véhicule. Les titres sont standardisés. Le vendeur garde les originaux. Les factures et leurs pièces jointes, montants, coordonnées, notes, plaques, photos et renseignements financiers du vendeur restent dans son dossier.

Le déplacement du véhicule entre les deux profils est atomique. Chaque lot d’historique est publié dans la même transaction que son curseur de reprise. Le transfert suivant du même véhicule attend la fin de cette étape. Les collections de transfert sont réservées au serveur local et les appels exigent l’authentification Firebase.

Le service est branché sur les émulateurs. Le branchement et les règles du service de production doivent être validés séparément avant une mise en ligne.
