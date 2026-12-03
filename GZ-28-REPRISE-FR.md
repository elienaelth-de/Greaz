# GZ-28 — Reprise des envois

## Tester sur Greaz local

1. Dans **Mon espace → Messages**, écris un message. Passe le navigateur hors ligne, clique sur **Envoyer**, puis rétablis la connexion. Le texte reste dans l’onglet. **Réessayer** conserve le même identifiant, y compris après un rechargement.
2. Dans **Mon espace**, ajoute une facture ou une dépense avec une photo ou un PDF fictif. Le service local simule l’indisponibilité du téléversement. Le formulaire affiche **Réessayer le téléversement** et **Continuer sans fichier**. Cette deuxième action permet d’enregistrer les champs déjà remplis. La facture ou la dépense est alors enregistrée sans lien de pièce jointe.
3. Dans **Admin → Soumissions locales → Livraisons de notifications**, consulte les livraisons encore en attente ou en échec. La liste indique le type, la référence de demande quand elle existe, l’état et le nombre de tentatives. **Relancer** réutilise la même livraison. Le test d’intégration déclenche un échec de notification et vérifie la relance.

## Comportement et limites

- La soumission ou le message et sa tâche de notification sont enregistrés ensemble. L’état de la livraison évolue séparément.
- La relance est réservée aux comptes administrateurs locaux et l’écran expose uniquement les renseignements opérationnels. Une tentative interrompue peut être reprise après 30 secondes.
- Le brouillon du chat est conservé dans le stockage de session de l’onglet pendant 24 heures, par compte et, côté admin, par conversation. Le fichier à téléverser reste dans le formulaire ouvert.
- Les livraisons locales utilisent des reçus simulés. Le formulaire renvoie le même identifiant de téléversement lors d’une relance. Le traitement de cet identifiant par le stockage de production et l’intégration du fournisseur de notifications réelles restent à valider avec leurs services.
