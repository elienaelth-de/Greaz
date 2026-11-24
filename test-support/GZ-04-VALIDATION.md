# GZ-04 — Validation des mesures locales

24 novembre 2026, America/Toronto. Branche `greaz/didi-open-tickets`.

| Contrôle | Résultat |
| --- | --- |
| `npm test` | 21 tests réussis : régressions, isolation, schéma des mesures, reprises et inscription partielle |
| `npm run test:integration` avec Java 25 | Réussi sur les ports de test 18080/19099 : refus Firestore sans événement de sauvegarde, puis un événement après reprise réussie, pour les trois parcours clients |
| Confidentialité des événements | Champs et valeurs hors liste rejetés ; snapshots testés sans coordonnées, UID, mot de passe, texte libre ni erreur brute |
| Exemple et rapport | JSON synthétique exécuté ; dossier en attente d'adhésion et Auth sans profil distingués des résultats opérationnels |
| Syntaxe et espaces | Scripts des deux pages et modules vérifiés ; `git diff --check` réussi |

Le premier essai sur les ports de développement a échoué car Auth n'était pas
disponible. La suite utilise maintenant des ports distincts et vérifie les
destinations loopback. Un ancien JDK 8 sélectionné dans le terminal a été remplacé
pour l'exécution par le JDK 25 déjà installé ; aucun JDK n'a été installé ni aucun
processus utilisateur arrêté.

Les nouveaux hooks métier n'ont pas fait l'objet d'une vérification navigateur
complète. La référence de production, le rattachement, les rendez-vous confirmés,
la joignabilité et la charge de suivi restent à recueillir. Aucune collecte de
production n'est activée et aucun gain de conversion n'est annoncé.

Statut Kellasi conservé : **En cours**. Le protocole, les définitions et les
conditions de clôture sont dans [MEASUREMENT.md](../MEASUREMENT.md).
