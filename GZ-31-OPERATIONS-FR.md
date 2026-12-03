# GZ-31 — Accès administratifs et reprise opérationnelle

## Accès vérifiés sur les émulateurs

| Profil | Droits retenus |
| --- | --- |
| Visiteur et client | Parcours publics habituels. Un client accède à ses dossiers. Aucun accès aux opérations administratives. |
| Support | Soumissions, suivi client et messagerie. Peut traiter les demandes structurées. Les invitations, la revue d’adhésion, les livraisons et les assignations historiques exigent le rôle Gestionnaire ou Fondateur. |
| Gestionnaire | Accès Support et gestion des opérations. Peut inviter des professionnels, enregistrer une mission ou une confirmation, examiner les invitations et relancer les livraisons. |
| Fondateur | Accès Gestionnaire et gestion de l’équipe. Peut inviter un membre de l’équipe, modifier le rôle d’un autre membre ou révoquer son accès. |
| Accès révoqué ou incomplet | Une revendication Auth sans fiche active, ou une fiche sans revendication, ne donne aucun droit administratif. |

Les décisions s’appuient sur le rôle de la fiche administrative et la revendication Auth. Le retrait de la fiche active s’applique aussi à un jeton déjà émis. Les changements de rôle et les retraits sont journalisés. Le test couvre le refus de modifier son propre accès. Les libellés et règles ci-dessus concernent la version locale du panneau.

## Invitations et traitement des dossiers

- Le panneau demande le courriel, le nom et le rôle ou la fiche professionnelle. L’émulateur Auth fournit un lien à usage unique pour que le destinataire choisisse son mot de passe. Le panneau affiche l’état de l’invitation. Les courriels sont simulés.
- Le serveur réutilise la même invitation et le même compte lors d’une reprise. Il refuse de rattacher automatiquement un courriel appartenant déjà à un autre compte. Si une réponse du service de courriel est perdue après acceptation, une relance peut émettre un nouveau lien pour ce même compte. La remise d’un courriel réel reste à vérifier.
- Pour les anciennes demandes et réservations, la création d’une mission et le marquage du dossier source sont enregistrés ensemble. Une relance retrouve la même mission. Une mission historique unique du même professionnel peut être rattachée. Des liens contradictoires remontent dans **Soumissions locales → Reprise des opérations** pour examen.
- La confirmation d’une ancienne réservation et la mise en file de sa notification sont atomiques. La livraison se suit dans **Livraisons de notifications**. Le flux structuré conserve son rendez-vous dans la demande d’origine.
- Les parcours professionnels dans le panneau local provisionnent les comptes et les liens d’autorité. Les portails professionnels hébergés doivent être vérifiés avec leurs propres sources et règles.

## Exercice de sauvegarde et de restauration

Utiliser une instance isolée avec le projet fictif distinct `demo-greaz-restore`, Auth sur `19099` et Firestore sur `18080`. La suite d’intégration doit avoir libéré ces ports.

```sh
gz31_restore="$(mktemp -d /tmp/greaz-gz31.XXXXXX)"
npx firebase emulators:exec --project demo-greaz-restore --config firebase.test.json --only auth,firestore \
  --export-on-exit "$gz31_restore/export" 'node scripts/check-local-restore.cjs seed'
npx firebase emulators:exec --project demo-greaz-restore --config firebase.test.json --only auth,firestore \
  --import "$gz31_restore/export" 'node scripts/check-local-restore.cjs verify'
```

La vérification restaure le compte et sa revendication Auth, le rôle, le lien rendez-vous–mission et une notification en échec. Elle confirme aussi qu’un visiteur ne peut pas lire la mission. Cette preuve utilise des données fictives et des processus distincts. [Documentation Firebase sur l’import et l’export des émulateurs](https://firebase.google.com/docs/emulator-suite/install_and_configure)

### Résultat du 3 décembre 2026

L’export et l’import ont réussi sur `demo-greaz-restore` avec deux démarrages distincts. Les 103 tests unitaires et 15 tests d’intégration sont passés. Chrome a affiché le formulaire d’invitation et le panneau de reprise.

Un serveur HTTP temporaire a servi les deux pages, le service worker, le manifeste et les trois icônes depuis deux versions locales successives. Après rétablissement de la version précédente, les sept réponses étaient identiques octet pour octet à la référence. Cet exercice couvre les fichiers publics sélectionnés et le changement d’artefact en local.

## Incidents et retour arrière

1. **Responsabilité locale** — Le Fondateur Greaz supervise les accès et décide des retraits. Le Gestionnaire Greaz suit les relances, les assignations à vérifier et les quotas des fournisseurs. Le titulaire et son remplaçant doivent être nommés pour la production, avec leur canal d’alerte.
2. **Repérage** — Relever l’heure, la référence interne et l’état dans **Reprise des opérations** ou **Livraisons de notifications**. Vérifier les erreurs du fournisseur, les quotas et l’âge des livraisons en échec. Utiliser les identifiants internes dans les tickets.
3. **Confinement** — Pour un accès indu, révoquer l’accès administratif et vérifier les actions enregistrées. Pour une incohérence d’assignation, préserver le dossier et la mission avant toute correction. Pour une panne de livraison, relancer la même opération depuis le panneau une fois la cause corrigée.
4. **Retour arrière applicatif** — Consigner le SHA et garder l’artefact complet avant la mise en ligne. Si le retour est décidé, republier cet artefact complet par le canal de déploiement autorisé, puis vérifier l’entrée publique, la session et le service worker. Les modifications de données éventuelles demandent un exercice de restauration séparé vers une cible isolée, avec validation des droits et des liens entre dossiers avant bascule.
5. **Clôture en production** — Obtenir les sources du panneau externe, ses règles déployées, l’accès à une cible isolée et le canal de déploiement. Rejouer la matrice des refus, la remise d’invitations, l’export et l’import avec les paramètres de la cible, puis un retour arrière applicatif. Consigner la révision, le temps de récupération, l’ancienneté du point restauré et le responsable des alertes.

Le code du panneau hébergé, les règles et sauvegardes de production ainsi que le pipeline de déploiement ne sont pas fournis dans ce dépôt. L’exercice ne constitue pas un essai de restauration de production.

Prévoir une à deux journées pour la validation opérationnelle après réception des accès de test, si les exports et le mécanisme de retour arrière sont déjà disponibles. Le travail d’intégration des invitations et des notifications en production reste à estimer après examen du code hébergé.
