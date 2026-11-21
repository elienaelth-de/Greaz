# GZ-02 — Résultat de validation locale

Date : 16 novembre 2026 (America/Toronto). Branche : `greaz/didi-open-tickets`.
Changements locaux non publiés. Suivi opérationnel à reporter dans le classeur de
l'équipe ; cette note conserve les preuves techniques.

| Contrôle | Résultat |
| --- | --- |
| `npm test` | 13 tests réussis |
| `npm run test:integration` | Réussi : comptes Auth, lecture du profil, 3 parcours avec refus Firestore HTTP 403 puis nouvelle tentative, relecture des documents et vérification des statuts |
| Navigateur, première demande gratuite | Confirmation `GZ-22681`, puis document relu dans `demo-greaz` avec `source: conciergerie`, `status: nouveau`, `is_first_free: true` |
| Navigateur, connexion | Connexion de `client@example.test`, profil Camille et Mon espace affichés depuis les émulateurs |
| Navigateur, simulateur entretien | Page chargée avec bandeau TEST LOCAL ; génération et soumission complète du simulateur non testées |
| JavaScript | Analyse syntaxique réussie pour les scripts des deux HTML et le module de configuration |
| `git diff --check` | Réussi |

L'intégration automatisée utilise le code réel de `ccSubmit` avec un DOM simulé
et un adaptateur REST. Le contrôle navigateur complète la vérification avec le
SDK compat chargé par l'application. Aucun courriel, notification externe ou
paiement n'est envoyé ; les réponses de simulation ne prouvent pas une réception
administrative.

Statut proposé : **GZ-02 partiellement réalisé, validation administrative en
attente**. Les sources du panneau administratif, des fonctions Supabase, des
règles de production et du pipeline de déploiement manquent dans ce dépôt. Les
conditions d'accès réelles, la réception administrative et une procédure de
restauration propre à l'hébergeur restent à vérifier avant clôture. Voir
[DEVELOPMENT.md](../DEVELOPMENT.md) pour les commandes, frontières et schémas.
