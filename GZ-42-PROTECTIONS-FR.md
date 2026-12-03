# GZ-42 — Dépendances et protections

Vérification du 3 décembre 2026. Les requêtes publiques étaient anonymes et en lecture seule.

## En-têtes publics observés

| URL testée | Résultat | HSTS | CSP, CSP Report-Only, X-Frame-Options, nosniff et Referrer-Policy |
| --- | --- | --- | --- |
| `http://greaz.ca/` | 301 vers HTTPS | — | — |
| `https://greaz.ca/` | 200, HTML | Absent | Absents |
| `https://greaz.ca/greaz-entretien.html` | 200, HTML | Absent | Absents |
| `https://greaz-dash.github.io/panel/gx7k2-panel.html` | 200, HTML | `max-age=31556952` | Absents |

Pour reproduire le relevé, lancer `curl -sS -D - -o /dev/null URL` pour chaque adresse. Les résultats couvrent ces réponses à la date du relevé.

## Dépendances

| Usage | Version fixée dans le dépôt |
| --- | --- |
| Firebase App, Firestore et Auth compat | 10.12.2 |
| SweetAlert2 | 11.26.26 |
| Leaflet et Leaflet MarkerCluster | 1.9.4 et 1.5.3 |
| EmailJS | 4.4.1 |
| Tesseract et son worker | 5.1.1 |
| jsPDF | 4.2.1 |
| Firebase Admin et Firebase CLI, développement | 14.5.1 et 15.36.0 |

Les scripts et feuilles de style CDN versionnés ci-dessus sont vérifiés par SHA-384 avant exécution ou application. Le worker OCR est versionné à part. Son moteur WASM et ses données linguistiques sont chargés par Tesseract. Les polices Google, tuiles Esri et images de fournisseurs sont des ressources distantes qui demandent leur propre contrôle de disponibilité et d’origine.

L’audit npm du fichier verrouillé est passé de 17 dépendances signalées (14 modérées, 2 élevées, 1 critique) à 15 (14 modérées, 1 élevée). Les versions verrouillées de `cross-spawn`, `websocket-driver` et `tar` ont été mises à jour. L’avis élevé restant concerne `tar@7.5.24` dans la chaîne de Firebase CLI. `tar@8.1.0` est publié. La migration majeure est à valider avec les commandes Firebase qui extraient des archives avant de forcer cette version. Utiliser les artefacts de confiance dans l’intervalle. `npm audit --omit=dev` n’a relevé aucun avis pour le graphe npm de production. L’audit npm de ce dépôt ne couvre pas les scripts servis directement par CDN ni le panneau hébergé séparément.

## Protections vérifiées localement

- Le serveur de développement sert la CSP et `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` et `Referrer-Policy: strict-origin-when-cross-origin`. La CSP interdit l’encadrement des pages et réserve les connexions aux émulateurs et à l’origine locale. Le service worker est autorisé sur cette origine avec `GREAZ_TEST_PWA=1`. Les scripts et styles inline restent autorisés pour les pages actuelles.
- L’API des demandes traite au plus 120 appels par minute par processus. Les nouvelles soumissions sont limitées à 5 par identité et 100 au total par minute dans le stockage. La taille maximale du JSON est de 16 Kio.
- Le proxy local limite l’annuaire à 120 appels et chacune des deux recherches carburant et recharge à 30 appels par minute. Les refus retournent `429` et `Retry-After`. Les recherches de stations transmettent des coordonnées arrondies et laissent les identifiants client sur l’origine locale.
- Les services simulés bornent les corps POST à 64 Kio, avec une enveloppe multipart de 10 Mio plus 64 Kio pour le téléversement. Les dépassements reçoivent `413`, y compris lorsque la taille n’est connue qu’en cours de réception. Le téléversement reste simulé et aucun fichier n’est conservé.
- Le journal local émet un signal au cinquième refus du même type et de la même surface sur une minute. Il contient la surface, le code HTTP, le compteur et la durée de la fenêtre. C’est un seuil de test. Aucune adresse, donnée de formulaire, URL de requête ou identité n’est incluse.

Vérification locale réussie avec 127 tests unitaires et 17 tests d’intégration sur les émulateurs Firebase. Dans le navigateur, la carte et ses groupes de marqueurs se sont affichés, le formulaire invité s’est ouvert et le cache PWA était prêt. Le module jsPDF a aussi produit un document fictif de deux pages après vérification de son empreinte.

## Validation côté hébergeurs

1. Récupérer la configuration qui sert le site public, le panneau et les fonctions externes. Sur une origine isolée, configurer HSTS après validation du certificat et des redirections HTTPS. Tester les en-têtes sur les pages, scripts, réponses d’erreur et points de terminaison d’API. Les politiques du serveur local ne sont pas utilisées par les hébergeurs publics.
2. Tester une CSP en mode rapport sur l’origine isolée. Vérifier la connexion et le retour Auth, les flux Firestore et Supabase, le géocodage Nominatim, les tuiles Esri, les formulaires d’invité et de membre, l’OCR, l’export PDF, les notifications et l’installation ainsi que la mise à jour PWA. Examiner les scripts et styles inline avant de réduire les exceptions. Appliquer la CSP après validation des parcours et revue des rapports.
3. Vérifier les limites au point d’entrée des fonctions et du stockage. Le service de téléversement doit contrôler le type réel, les tailles et les autorisations d’accès. Faire des essais de corps trop gros, de cadence répétée et de redélivrance sur un projet isolé avec des données fictives. Valider les quotas propres aux fournisseurs et la livraison d’une alerte de test au canal opérationnel retenu. N’envoyer que des compteurs et éviter la journalisation des coordonnées de contact, des secrets et des corps.
4. Évaluer Firebase App Check sur le projet isolé. Installer et observer les métriques de requêtes vérifiées avant chaque activation de l’application des règles. Vérifier les clients Web et PWA déjà installés, ainsi que la lecture REST des évaluations `ratingAggregate`, qui doit être compatible avec la transmission du jeton App Check. L’activation reste à valider avec l’équipe qui administre Firebase. [Métriques Firebase App Check](https://firebase.google.com/docs/app-check/monitor-metrics), [activation par service](https://firebase.google.com/docs/app-check/enable-enforcement)
5. Conserver la configuration précédente de l’hébergeur, de la CSP et d’App Check avant déploiement. En cas de régression, rétablir la configuration précédente, refaire les vérifications HTTP et les parcours et observer de nouveau les erreurs. Une politique HSTS déjà mémorisée dépend aussi de sa durée côté navigateur. Suivre le protocole de test isolé et de restauration documenté dans [GZ-31](GZ-31-OPERATIONS-FR.md).

La publication des en-têtes, les limites des fonctions distantes, la livraison d’alertes et l’activation d’App Check dépendent de l’accès aux hébergeurs et à un environnement isolé. Le dépôt contient le relevé public et les protections testables localement.
