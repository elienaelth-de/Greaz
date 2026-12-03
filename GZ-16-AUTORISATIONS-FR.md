# GZ-16 — Autorisations et limites des intégrations

## Vérifications locales

Le test [GZ-16](tests/integration/gz16-authorization.test.cjs) utilise des
identités fictives sur les émulateurs Firebase. Exécution avec
`npm run test:integration`.

| Surface | Autorisation vérifiée |
| --- | --- |
| Répertoire public | Lecture par les visiteurs et les clients. |
| Profils, demandes historiques, rendez-vous, historique, dépenses et clavardage | Accès au propriétaire ou au personnel local selon la collection. Refus pour un visiteur et pour un autre client, y compris sur les listes et les requêtes vérifiées. |
| Dépôt historique d’une demande visiteur | Création sans propriétaire attribué. La lecture de la demande est refusée au visiteur. |
| Administration | Le jeton Firebase doit contenir le claim `greaz_local_admin` et le compte doit figurer dans `admins`. Chaque condition est testée séparément. Les documents de rôle sont provisionnés côté serveur. |
| Demandes `requests_v1` | Lecture et écriture via le service. Aucun accès client direct aux collections d’autorisation, de rattachement, de déduplication ou de notification. |
| Transfert de véhicule | Les documents du service GZ-26 sont privés. En local, le serveur identifie le vendeur et l’acheteur avant chaque action. Les règles du parcours antérieur restent limitées aux parties enregistrées et au personnel. |
| Téléversement | La simulation renvoie HTTP 501 pour les quatre rôles, sans stockage ni transmission. |

Les anciennes règles de l’émulateur laissaient lire des dossiers historiques
et des transferts sans authentification. Les règles locales réservent
désormais ces dossiers aux identités autorisées. Le suivi des rendez-vous
historiques utilise l’UID de compte en local. Les rendez-vous saisis sans compte
restent consultables côté administration.

### Champs contrôlés par le serveur

- **Demande simplifiée** — identité de rattachement et propriétaire, admissibilité
  et droit gratuit, référence, statut de traitement et de rendez-vous, attribution,
  crédits, notification, révision et dates de traitement. La session visiteur
  donne accès à sa propre demande. Le lien privé permet son rattachement à un
  compte authentifié. Le serveur valide les transitions et les entrées.
- **Émulateur Firestore** — un client peut modifier ses coordonnées. Les écritures
  directes de points, de `membre`, de `role` et de `is_admin` sont refusées aux
  navigateurs client et admin. Le service GZ-27 attribue les récompenses et
  enregistre les droits vérifiés dans `request_entitlements`.
- **Anciennes intégrations** — le navigateur transmet encore des champs métier
  à certaines collections historiques. Le service local de demandes exerce
  ses propres contrôles sur `requests_v1`.

## Vérifications du déploiement en attente

Le dépôt contient les règles d’émulation, le code client et les simulations.
Les versions déployées des règles Firestore, les index et les sources des Edge
Functions ne sont pas disponibles dans ce dépôt. Aucun accès de lecture aux
projets cloud concernés n’est configuré dans cet environnement. La vérification
du déploiement reste ouverte.

Le navigateur transmet un jeton Firebase, un usage et un UID cible au service
de téléversement. Les sélecteurs suggèrent des images ou des PDF selon l’écran.
Ces indications client et le refus systématique de l’émulateur ne permettent
pas d’établir les contrôles réels de jeton, de propriété, de type ou de taille.
Les simulations de courriel et de push permettent de vérifier les appels locaux.

Pour terminer, réunir la révision active des règles et la configuration des
index Firestore, les sources et la configuration non secrète des Edge Functions
déployées, ainsi que les points d’entrée des webhooks d’adhésion et du transfert.
Consigner l’identifiant de chaque révision et versionner les fichiers sans
secrets. Rejouer la matrice sur une cible isolée avec comptes fictifs, puis
vérifier la validation serveur des jetons, le contrôle de l’UID cible, les types
de fichiers, la taille maximale, le cloisonnement des notifications et les
transitions d’adhésion et de transfert.
