# GZ-29 — Installation, mode hors connexion et notifications

## Essai local sur ordinateur

1. Lance les émulateurs Auth et Firestore, puis le serveur Greaz avec l’option PWA sur un port réservé aux essais. Utilise Node 22 ou une version plus récente compatible avec le projet.

   ```sh
   node -e 'require("./scripts/dev-server.cjs").createServer({pwa:true}).listen(4189,"127.0.0.1")'
   ```

2. Ouvre [Greaz Test](http://127.0.0.1:4189/?pwa-test=1) dans Chrome. Attends **Cache PWA prêt**. Le manifeste utilise le nom **Greaz Test** et ouvre la version locale en mode autonome.
3. Dans le même onglet, ouvre [la simulation hors connexion](http://127.0.0.1:4189/?pwa-test=offline#notification/mon-espace). L’écran **Greaz est hors connexion** doit s’afficher. **Réessayer** rétablit la navigation de test et conserve le fragment de la notification.
4. Lance `node tests/silent-update.e2e.cjs` avec Chrome et Playwright. Le test simule deux versions sur un port local temporaire. Il vérifie que la mise à jour attend la fermeture des deux onglets, sans bouton ni rechargement du formulaire, puis que la nouvelle version est active à la réouverture.

## Notifications et confidentialité

Le service worker accepte les sections Messages, Rendez-vous, Historique et Demandes. La notification affiche un texte générique. L’ouverture de la section attend une session Firebase vérifiée et compare le compte au destinataire. Une notification dépourvue d’un destinataire, ou ouverte par un autre compte, mène au tableau de bord après connexion.

Le producteur du push doit transmettre `target` (par exemple `messages`, `appointments`, `history` ou `requests`) et `recipient_uid`, tirés de la destination vérifiée par le serveur. Les alias pris en charge sont dans le module de liens. La fonction Supabase de production n’est pas dans ce dépôt. Le contenu de ses push et la réception quand l’application est fermée restent à valider.

Le cache contient des ressources publiques et une page de secours statique. Une ouverture hors connexion indique que l’espace privé, la carte et les envois nécessitent le réseau. La présence d’un brouillon existant dépend du stockage du navigateur, de l’onglet et de sa durée de conservation.

## Vérifications

| Plateforme | Vérifié | À valider |
| --- | --- | --- |
| Chrome 158.0.8127.89 · macOS 26.6.2 | Bouton Installer, cache contrôlé, mise à jour appliquée, écran hors connexion et retour en ligne, demande de connexion depuis un lien de notification, brouillon de demande restauré après rechargement. | Installation effective et lancement depuis l’icône en fenêtre autonome. |
| Tests automatisés · Node 24 | Mise à jour après confirmation, brouillons et changement de compte, session expirée, routage borné des notifications, cache hors connexion et exclusion des API. | Réception d’un vrai push. |
| Chrome sur Android physique | Validation appareil en attente. | Installation, ouverture par l’icône, refus des permissions, ouverture hors connexion, mise à jour et notification après changement de compte. |
| Safari sur iPhone physique | Validation appareil en attente. | Ajout à l’écran d’accueil, ouverture comme app web, refus des permissions, mode avion, mise à jour et notification après changement de compte. |

Pour compléter la validation sur téléphone, utiliser un environnement HTTPS de test avec des comptes fictifs. Tester les fonctions principales avec les notifications et la géolocalisation refusées. Faire ensuite un essai séparé avec les notifications autorisées, l’application fermée, puis une session expirée et un deuxième compte. Noter le modèle, les versions et les résultats. [Installation dans Safari sur iPhone](https://support.apple.com/guide/iphone/iphea86e5236/ios) · [Installation dans Chrome sur ordinateur](https://support.google.com/chrome/answer/9658361?hl=fr)
