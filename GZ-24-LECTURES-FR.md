# GZ-24 — Pagination, agrégations et index Firestore

## Lectures et résultats vérifiés

Mesures sur jeux fictifs reproductibles, avec les tests Node et les émulateurs Firebase du projet `demo-greaz`. Les quantités indiquent des documents transmis par requête de liste ou un résultat d’agrégation. Elles ne représentent pas des lectures facturées en production.

| Parcours | Jeu de données | Résultat vérifié |
| --- | --- | --- |
| Historique d’entretien | 240 dossiers, avec plusieurs dossiers le même jour | 20 entrées affichées et un résultat de contrôle pour savoir s’il existe une autre page. 40 dossiers distincts sur les deux premières pages. Le calcul complet retrouve 720 $ d’économies. |
| Dépenses | 180 entrées sur deux mois et deux véhicules | 20 lignes à la fois. Les filtres sélectionnent 40 dépenses de carburant. Le total d’août pour ce véhicule, toutes catégories confondues, reste à 600 $ pour 60 dépenses. |
| Demandes structurées | 58 dossiers du même client, tous à la même date, dont 12 supprimés; un dossier d’un autre client | 46 dossiers visibles et uniques sur trois pages, avec 21 documents lus au maximum par requête de page. Le curseur d’un autre client est rejeté. |
| Répertoire | 185 garages répartis entre deux villes | Premier lot de 60, quatre lots au total. Le filtre Laval retrouve 92 garages sur l’ensemble des lots. Un lien par identifiant retrouve un garage situé hors du premier lot. |
| Avis | 60 notes réparties uniformément sur cinq étoiles | Une agrégation réutilisée par deux consommateurs donne 60 avis et une note de 3 sur 5. La répartition retrouve 12 notes de cinq étoiles. Le texte des avis est paginé séparément, 10 lignes à la fois. |
| Abonnements | Changement de compte et rappel tardif simulés | L’historique observe les 20 dossiers créés le plus récemment. Les rendez-vous observent jusqu’à 40 rendez-vous à venir. Le premier événement sert de référence. Les abonnements sont arrêtés à la déconnexion, et un événement de l’ancien compte est ignoré. |

L’historique sépare les entretiens à venir et passés, avec un curseur par section et deux lectures d’au plus une entrée pour les échéances inscrites au dossier. L’export ainsi que le calcul complet des factures et économies restent explicites. Ce calcul inclut les dossiers sans date et conserve les montants historiques convertibles en nombre. Les dépenses filtrent d’abord par période et véhicule, puis par catégorie pour la liste. Le bouton de calcul et le rapport utilisent la période et le véhicule sur toutes les catégories. Les compteurs de demandes et rendez-vous affichent une borne inférieure tant que des pages restent à consulter.

Le répertoire indique quand la recherche porte sur un sous-ensemble chargé. Les listes sont paginées par identifiant et conservent les filtres quand on charge la suite. La carte ignore les coordonnées manquantes ou incohérentes. Le navigateur public n’enregistre plus de coordonnées dans Firestore. La correction des coordonnées appartient au dossier admin ou au processus d’import. Les liens de garage par identifiant font une lecture directe. Les liens historiques par nom et la sélection complète d’un prestataire pour une réservation parcourent des lots bornés lorsqu’ils sont ouverts.

Le résumé des notes est partagé entre carte, liste et fiche pour deux minutes, puis invalidé après la publication d’un avis. L’agrégation conserve les commentaires hors de la réponse de résumé. Firestore facture les agrégations selon les entrées d’index parcourues en production. [Agrégations Firestore](https://firebase.google.com/docs/firestore/query-data/aggregation-queries)

## Déploiement des index

1. Ajouter les entrées de [firestore.indexes.json](firestore.indexes.json) au manifeste d’index du projet cible et conserver ses entrées existantes. Les fichiers `firebase.local.json` et `firebase.test.json` décrivent les émulateurs et leurs règles de test.
2. Depuis la configuration Firebase du projet cible, lancer `firebase deploy --only firestore:indexes --project <projet>`. Annuler si le CLI propose la suppression d’un index existant. Attendre que les nouveaux index soient prêts dans la console Firebase avant de publier le client. [Gérer les index Firestore](https://firebase.google.com/docs/firestore/query-data/indexing)
3. Vérifier sur un jeu autorisé un compte avec plus de 20 dossiers, une période avec plusieurs pages d’achats, un garage avec plus de 10 avis et deux comptes différents. Tester aussi les liens directs, l’ajout d’un enregistrement, l’export et la déconnexion. L’émulateur vérifie les requêtes et les autorisations de test. Il ne prouve pas que les index composites ont été construits en production.

Le tri Firestore exclut les documents où le champ de tri est absent. Les écritures actuelles fournissent `created_at` pour les demandes et les avis et `date` pour les dépenses et les rendez-vous. Avant publication, recenser les documents anciens sans ces champs et récupérer les dates de source lorsqu’elles existent. Les dossiers d’entretien sans date restent dans le calcul complet et l’export. [Ordre et limites des requêtes](https://firebase.google.com/docs/firestore/query-data/order-limit-data)

## Décision sur le clavardage

Le volume des conversations de production n’a pas été mesuré. Le stockage actuel dans `chats/{uid}.messages` et le décompte des réponses restent en service. Pour décider d’une migration, relever les percentiles 50, 95 et 99 du nombre de messages et de la taille sérialisée par fil, la taille maximale et le trafic de l’abonnement au badge. Conserver seulement ces agrégats dans le rapport. Si le volume justifie le changement, isoler le compteur du badge dans les métadonnées, utiliser des documents de message paginés, puis valider conjointement la reprise de l’historique et la compatibilité du panneau admin. Firestore limite chaque document à 1 Mio. [Limites Firestore](https://firebase.google.com/docs/firestore/quotas#limits)
